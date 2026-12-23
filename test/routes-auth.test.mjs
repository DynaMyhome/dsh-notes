import { test } from 'node:test'
import assert from 'node:assert/strict'

import { installRoutes, routeAuthMode, ROUTE_PREFIX } from '../lib/routes.js'

/**
 * DSH 0.3.0-rc.4 的路由鉴权回归。
 *
 * 根因(2026-12-23 实测):`dsh-host-authentication-desktop` / `dsh-client-connection`
 * 0.3.0-rc.4 的 `ctx.connection` 已没有 `requestRejection`(0.2.2-rc.2 的
 * `connection-page-peer` 迁移移除),旧 handler 里的 `connection.requestRejection(...)`
 * 抛 TypeError,被 `catch { rejection = 403 }` 吞成 403 `未授权`。
 * 新契约是 `webServer.register({ auth: 'required' })`:WebServer 在调用 handler 前完成
 * Host/Origin/凭据准入,通过后把 owner Peer 作为第三个参数传入。
 *
 * 下面的 `serveOfficial` 是当前安装版契约的最小镜像(取自 Runtime Inspect 与已安装源码
 * `dsh-host-webserver/src/index.ts`、`dsh-client-connection/src/api-request-trust.ts`、
 * `rpc-host.ts`),不依赖本机 DSH 安装路径,任何机器都能独立复现。
 */

const PORT = 4681
const HOST_LOOPBACK = `127.0.0.1:${PORT}`
const ORIGIN_SAME = `http://127.0.0.1:${PORT}`
/** 测试用假凭据 —— 不是任何真实会话的 token。 */
const DESKTOP_COOKIE = 'dsh-desktop-session=unit-test-desktop-credential'
const BROWSER_COOKIE = 'dsh-token=unit-test-browser-credential'

function fakeReq(method, url, { headers = {}, body } = {}) {
  const chunks = body === undefined ? [] : [Buffer.from(body, 'utf8')]
  return {
    method,
    url,
    headers,
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) yield chunk
    },
  }
}

function fakeRes() {
  return {
    status: 0,
    headers: {},
    body: '',
    writableEnded: false,
    headersSent: false,
    writeHead(status, headers) {
      this.status = status
      this.headers = headers ?? {}
      this.headersSent = true
    },
    end(value) {
      const text = value ?? ''
      this.body = Buffer.isBuffer(text) ? text.toString('utf8') : String(text)
      this.writableEnded = true
    },
  }
}

/** 0.3.0-rc.4 的 connection 形状:有 `admit`,没有 `requestRejection`。 */
function officialCtx() {
  const routes = new Map()
  const ctx = {
    logger: () => ({ info: () => {}, warn: () => {}, debug: () => {} }),
    inject: (deps, callback) => {
      callback({
        webServer: {
          register: (route) => {
            if (routes.has(route.path)) throw new Error(`duplicate route ${route.path}`)
            routes.set(route.path, route)
            return () => {}
          },
        },
        connection: {
          admit() {
            throw new Error('插件的 WebServer handler 不应自己直调 connection.admit:准入已由 route.auth 完成')
          },
        },
      })
      return () => {}
    },
  }
  return { ctx, routes }
}

function serviceSpy(seen) {
  return {
    tree: async (payload) => {
      seen.push({ route: 'tree', payload })
      return {
        workspace: { key: 'k_test', root: '/ws', name: 'Analog IC', notesRoot: 'notes', notesDir: 'notes' },
        collections: [],
        notes: [{ id: 'n_1', title: '回归笔记', path: '/ws/notes/回归笔记.md', relPath: 'notes/回归笔记.md', collectionId: null, pinned: false }],
        refs: [],
        unfiled: [],
        pinned: [],
        recent: [],
        stats: { notes: 1, collections: 0, refs: 0, unfiled: 0 },
      }
    },
    save: async (payload) => {
      seen.push({ route: 'save', payload })
      return { version: 'v2', path: payload.path }
    },
  }
}

// ---------- 当前安装版(0.3.0-rc.4)契约的最小镜像 ----------

function parseAuthority(authority, scheme = 'http:') {
  try {
    return new URL(`${scheme}//${authority}`)
  } catch {
    return undefined
  }
}

function isLoopbackHostname(hostname) {
  if (hostname === 'localhost' || hostname === '[::1]') return true
  const parts = hostname.split('.')
  return parts.length === 4 && parts[0] === '127' && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)
}

/** `dsh-client-connection/src/api-request-trust.ts` 的 isTrustedApiRequest(本机 trustedHosts=[]、bindHost=127.0.0.1)。 */
function isTrustedSource(headers) {
  const host = headers.host
  if (typeof host !== 'string') return false
  const hostUrl = parseAuthority(host, 'http:')
  if (hostUrl === undefined || !isLoopbackHostname(hostUrl.hostname)) return false
  if (headers['sec-fetch-site'] === 'cross-site') return false
  const origin = headers.origin
  if (origin === undefined) return true
  let originUrl
  try {
    originUrl = new URL(origin)
  } catch {
    return false
  }
  if (originUrl.protocol !== 'http:' && originUrl.protocol !== 'https:') return false
  const hostUrlForOrigin = parseAuthority(host, originUrl.protocol === 'https:' ? 'https:' : 'http:')
  return hostUrlForOrigin !== undefined && originUrl.host === hostUrlForOrigin.host
}

/** Desktop Provider 或 Token Provider 之一接受了凭据(两个 provider 用同一套 cookie 解析入口)。 */
function authenticate(headers) {
  const cookie = headers.cookie
  if (typeof cookie !== 'string') return undefined
  const parts = cookie.split(';').map((part) => part.trim())
  return parts.includes(DESKTOP_COOKIE) || parts.includes(BROWSER_COOKIE)
    ? { id: 'peer_owner', principal: { kind: 'owner' } }
    : undefined
}

/**
 * 模拟 WebServer.handle + authorize + Connection 监听器对一条注册路由的处理。
 * - route.auth 缺省按 required(DSH 0.3+ 默认值);required 时先查来源再验凭据;
 * - 拒绝发生在调用 handler 之前;
 * - 通过时把 Peer 作为 handler 第三个参数。
 */
async function serveOfficial(route, req, res) {
  const policy = typeof route.auth === 'function' ? route.auth({ headers: req.headers, method: req.method }) : (route.auth ?? 'required')
  if (policy === 'deny') {
    res.writeHead(403, { 'cache-control': 'no-store' })
    res.end('forbidden')
    return
  }
  if (!isTrustedSource(req.headers)) {
    res.writeHead(403, { 'cache-control': 'no-store' })
    res.end('forbidden')
    return
  }
  if (policy === 'anonymous') {
    await route.handler(req, res)
    return
  }
  const peer = authenticate(req.headers)
  if (peer === undefined) {
    res.writeHead(401, { 'cache-control': 'no-store' })
    res.end('unauthorized')
    return
  }
  await route.handler(req, res, peer)
}

test('routeAuthMode:识别旧版 requestRejection / 0.3+ admit / 两者都无', () => {
  assert.equal(routeAuthMode({ requestRejection: () => undefined }), 'legacy')
  assert.equal(routeAuthMode({ admit: () => ({ rejection: 401 }) }), 'official')
  assert.equal(routeAuthMode({}), 'unsupported')
  assert.equal(routeAuthMode(undefined), 'unsupported')
})

test('0.3+ 路由必须显式声明 auth: required,绝不能是匿名路由', () => {
  const seen = []
  const { ctx, routes } = officialCtx()
  installRoutes(ctx, serviceSpy(seen))
  assert.equal(routes.size > 30, true, '应该注册了全部 /dsh-notes 路由')
  for (const [path, route] of routes) {
    assert.equal(route.kind, 'exact', `${path} 应为 exact 路由`)
    assert.equal(route.auth, 'required', `${path} 必须要求官方准入,不能匿名`)
    assert.equal(typeof route.handler, 'function')
  }
  assert.equal(routes.get(`${ROUTE_PREFIX}/tree`).auth, 'required')
})

test('0.3+ 回归:真实 Desktop 经 Electron 代理的已认证请求(loopback Host、无 Origin、Desktop 凭据)返回 200,不再因缺 requestRejection 被吞成 403', async () => {
  const seen = []
  const { ctx, routes } = officialCtx()
  installRoutes(ctx, serviceSpy(seen))
  const route = routes.get(`${ROUTE_PREFIX}/tree`)

  // Electron main 的 forwardWebRequest:删掉 renderer 的 host/origin/cookie/sec-fetch-site,
  // 由 Node fetch 带上 loopback Host,并把私有 dsh-desktop-session cookie 写进请求。
  const req = fakeReq('GET', `${ROUTE_PREFIX}/tree?sessionId=s-desktop&workspaceKey=k_analog`, {
    headers: { host: HOST_LOOPBACK, cookie: DESKTOP_COOKIE, accept: '*/*' },
  })
  const res = fakeRes()
  await serveOfficial(route, req, res)

  assert.equal(res.status, 200, `真实请求形状应被准入并进入 handler:${res.body}`)
  const body = JSON.parse(res.body)
  assert.equal(body.ok, true)
  assert.equal(body.value.notes[0].title, '回归笔记')
  assert.deepEqual(seen.map((item) => item.route), ['tree'])
  assert.equal(seen[0].payload.sessionId, 's-desktop')
  assert.equal(seen[0].payload.workspaceKey, 'k_analog')
})

test('0.3+ 回归:正常 Web 登录态同源请求(Host 与 Origin 同 authority、cookie)对 POST 路由也放行,body 照常合并', async () => {
  const seen = []
  const { ctx, routes } = officialCtx()
  installRoutes(ctx, serviceSpy(seen))
  const req = fakeReq('POST', `${ROUTE_PREFIX}/save`, {
    headers: {
      host: HOST_LOOPBACK,
      origin: ORIGIN_SAME,
      'sec-fetch-site': 'same-origin',
      cookie: BROWSER_COOKIE,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ sessionId: 's-web', path: '/ws/notes/回归笔记.md', text: '正文', expectedVersion: 'v1' }),
  })
  const res = fakeRes()
  await serveOfficial(routes.get(`${ROUTE_PREFIX}/save`), req, res)
  assert.equal(res.status, 200, res.body)
  assert.deepEqual(seen.map((item) => item.route), ['save'])
  assert.equal(seen[0].payload.sessionId, 's-web')
  assert.equal(seen[0].payload.text, '正文')
  assert.equal(JSON.parse(res.body).value.version, 'v2')
})

test('0.3+ 安全边界:未信任 Host / 跨站 Origin / opaque Origin / cross-site Fetch Metadata 都在进入 handler 前被 403 拒绝', async () => {
  const denied = [
    ['未信任 Host(即使带着合法凭据)', { host: 'notes.attacker.example:4681', cookie: DESKTOP_COOKIE }],
    ['跨站 Origin(即使 Host 是 loopback、凭据合法)', { host: HOST_LOOPBACK, origin: 'https://attacker.example', cookie: DESKTOP_COOKIE }],
    ['opaque Origin(null)', { host: HOST_LOOPBACK, origin: 'null', cookie: DESKTOP_COOKIE }],
    ['非 http(s) Origin', { host: HOST_LOOPBACK, origin: 'file://', cookie: DESKTOP_COOKIE }],
    ['cross-site Fetch Metadata(即使没有 Origin、凭据合法)', { host: HOST_LOOPBACK, 'sec-fetch-site': 'cross-site', cookie: DESKTOP_COOKIE }],
    ['Origin 端口不同(不是本监听 authority)', { host: HOST_LOOPBACK, origin: 'http://127.0.0.1:9999', cookie: BROWSER_COOKIE }],
  ]
  for (const [name, headers] of denied) {
    const seen = []
    const { ctx, routes } = officialCtx()
    installRoutes(ctx, serviceSpy(seen))
    const res = fakeRes()
    await serveOfficial(routes.get(`${ROUTE_PREFIX}/tree`), fakeReq('GET', `${ROUTE_PREFIX}/tree?sessionId=s-1`, { headers }), res)
    assert.equal(res.status, 403, `${name}:应 403`)
    assert.equal(res.body, 'forbidden')
    assert.equal(res.headers['cache-control'], 'no-store')
    assert.equal(seen.length, 0, `${name}:拒绝的请求绝不能进入 service`)
  }
})

test('0.3+ 安全边界:无凭据 / 错误凭据的同源请求被 401 拒绝,不进入 handler', async () => {
  const cases = [
    ['缺 Cookie', { host: HOST_LOOPBACK }],
    ['错误 Desktop 凭据', { host: HOST_LOOPBACK, cookie: 'dsh-desktop-session=wrong-value' }],
    ['同源 Origin 但缺 Cookie', { host: HOST_LOOPBACK, origin: ORIGIN_SAME, 'sec-fetch-site': 'same-origin' }],
    ['错误 Token 凭据', { host: HOST_LOOPBACK, origin: ORIGIN_SAME, cookie: 'dsh-token=wrong-value' }],
  ]
  for (const [name, headers] of cases) {
    const seen = []
    const { ctx, routes } = officialCtx()
    installRoutes(ctx, serviceSpy(seen))
    const res = fakeRes()
    await serveOfficial(routes.get(`${ROUTE_PREFIX}/create`), fakeReq('POST', `${ROUTE_PREFIX}/create`, { headers, body: '{}' }), res)
    assert.equal(res.status, 401, `${name}:应 401`)
    assert.equal(res.body, 'unauthorized')
    assert.equal(seen.length, 0, `${name}:未认证请求绝不能进入 service`)
  }
})

test('0.3+ 纵深防御:即使有调用方绕过 WebServer 准入直接调用 handler,没有 Peer 也一律 403,不执行 service', async () => {
  const seen = []
  const { ctx, routes } = officialCtx()
  installRoutes(ctx, serviceSpy(seen))
  const res = fakeRes()
  await routes.get(`${ROUTE_PREFIX}/tree`).handler(fakeReq('GET', `${ROUTE_PREFIX}/tree?sessionId=s-1`), res, undefined)
  assert.equal(res.status, 403)
  assert.deepEqual(JSON.parse(res.body), { ok: false, error: '未授权', code: 'UNAUTHORIZED' })
  assert.equal(seen.length, 0)
})

test('未知鉴权契约(既无 requestRejection 也无 admit)失败关闭:503,绝不默认放行', async () => {
  const seen = []
  const routes = new Map()
  const ctx = {
    logger: () => ({ info: () => {}, warn: () => {}, debug: () => {} }),
    inject: (deps, callback) => {
      callback({
        webServer: {
          register: (route) => {
            routes.set(route.path, route)
            return () => {}
          },
        },
        connection: {},
      })
      return () => {}
    },
  }
  installRoutes(ctx, serviceSpy(seen))
  const res = fakeRes()
  await routes.get(`${ROUTE_PREFIX}/tree`).handler(fakeReq('GET', `${ROUTE_PREFIX}/tree?sessionId=s-1`), res)
  assert.equal(res.status, 503)
  assert.deepEqual(JSON.parse(res.body), { ok: false, error: '未授权', code: 'UNAUTHORIZED' })
  assert.equal(seen.length, 0)
})
