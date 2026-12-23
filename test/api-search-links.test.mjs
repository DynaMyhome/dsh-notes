import { test } from 'node:test'
import assert from 'node:assert/strict'

/**
 * `src/client/api.ts` 的两条只读 GET 包装:
 *   - 参数走 URLSearchParams(字面查询不转小写/不改写,空格与特殊字符正确编码);
 *   - `workspaceKey` 可显式传(null = 会话自己的工作区),默认沿用模块级活跃工作区;
 *   - 失败信封抛既有 `RouteError`(由调用方现有错误展示处理),不自己吞掉。
 * 用假 `fetch` 驱动,不需要真实 DSH 登录或用户笔记。
 */
let api = null
try {
  api = await import('../src/client/api.ts')
} catch {
  api = null
}
const maybe = api === null ? test.skip : test

/** 装一个记录调用的假 fetch,结束后恢复。 */
async function withFetch(responder, run) {
  const original = globalThis.fetch
  const calls = []
  globalThis.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? new URL(input, 'http://127.0.0.1') : input
    calls.push({ url, init })
    return responder(url, init)
  }
  try {
    await run(calls)
  } finally {
    globalThis.fetch = original
    api.setActiveWorkspace(null)
  }
}

function jsonResponse(envelope, status = 200) {
  return new Response(JSON.stringify(envelope), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

maybe('searchNotes:GET /dsh-notes/search,查询按字面编码,带 sessionId/workspaceKey/limit/AbortSignal', async () => {
  const value = { query: 'C++ & [[x]] ?', scanned: 2, skipped: 0, truncated: false, limit: 20, matches: [], errors: [] }
  await withFetch(
    () => jsonResponse({ ok: true, value }),
    async (calls) => {
      api.setActiveWorkspace('ws a&b')
      const controller = new AbortController()
      const rawQuery = '  C++ & [[x]] ?  '
      const result = await api.searchNotes('sess 1', rawQuery, { limit: 20, signal: controller.signal })
      assert.deepEqual(result, value, '展开信封后原样返回 value')
      assert.equal(calls.length, 1)
      const { url, init } = calls[0]
      assert.equal(url.pathname, '/dsh-notes/search')
      assert.equal(init.method, 'GET')
      assert.equal(init.credentials, 'same-origin')
      assert.equal(init.signal, controller.signal)
      assert.equal(init.body, undefined, '只读 GET,没有请求体')
      assert.equal(url.searchParams.get('sessionId'), 'sess 1')
      assert.equal(url.searchParams.get('workspaceKey'), 'ws a&b')
      assert.equal(url.searchParams.get('query'), rawQuery, '原样字面交给后端(不去空白/不改大小写/不转正则)')
      assert.equal(url.searchParams.get('limit'), '20')
      // 原始 URL 里确实做了 URL 编码,而不是把 & / ? 直接拼进查询串
      assert.ok(url.search.includes('query=++C%2B%2B+%26+%5B%5Bx%5D%5D+%3F++'), `query 未正确编码: ${url.search}`)
    },
  )
})

maybe('searchNotes:默认不带 limit;workspaceKey 显式 null 覆盖模块级活跃工作区', async () => {
  await withFetch(
    () => jsonResponse({ ok: true, value: { query: 'q', scanned: 0, skipped: 0, truncated: false, limit: 100, matches: [], errors: [] } }),
    async (calls) => {
      api.setActiveWorkspace('stale-ws')
      await api.searchNotes('s1', 'q', { workspaceKey: null })
      assert.equal(calls[0].url.searchParams.has('workspaceKey'), false, '显式 null = 会话自己的工作区,不发 workspaceKey')
      assert.equal(calls[0].url.searchParams.has('limit'), false, '不传 limit 时交给后端默认值')
      await api.searchNotes('s1', 'q', { workspaceKey: 'explicit ws' })
      assert.equal(calls[1].url.searchParams.get('workspaceKey'), 'explicit ws')
    },
  )
})

maybe('linkContext:GET /dsh-notes/links,noteId 与 workspaceKey 正确编码', async () => {
  const value = {
    note: { noteId: 'n/1', title: 'A', path: '/ws/n/1.md', relPath: 'n/1.md' },
    scanned: 1,
    skipped: 0,
    ambiguous: false,
    titleCandidates: [],
    backlinks: [],
    outgoing: [],
    errors: [],
  }
  await withFetch(
    () => jsonResponse({ ok: true, value }),
    async (calls) => {
      const controller = new AbortController()
      const result = await api.linkContext('sess & 1', 'n/1 a?b#c', { workspaceKey: 'ws?x=1', signal: controller.signal })
      assert.deepEqual(result, value)
      const { url, init } = calls[0]
      assert.equal(url.pathname, '/dsh-notes/links')
      assert.equal(init.method, 'GET')
      assert.equal(init.credentials, 'same-origin')
      assert.equal(init.signal, controller.signal)
      assert.equal(init.body, undefined)
      assert.equal(url.searchParams.get('sessionId'), 'sess & 1')
      assert.equal(url.searchParams.get('noteId'), 'n/1 a?b#c')
      assert.equal(url.searchParams.get('workspaceKey'), 'ws?x=1')
    },
  )
})

maybe('linkContext:不传 workspaceKey 选项时沿用活跃工作区;显式 null 时不发', async () => {
  await withFetch(
    () => jsonResponse({ ok: true, value: {} }),
    async (calls) => {
      api.setActiveWorkspace('ws-active')
      await api.linkContext('s', 'n')
      assert.equal(calls[0].url.searchParams.get('workspaceKey'), 'ws-active')
      api.setActiveWorkspace('ws-active')
      await api.linkContext('s', 'n', { workspaceKey: null })
      assert.equal(calls[1].url.searchParams.has('workspaceKey'), false)
    },
  )
})

maybe('错误信封交给既有 RouteError(带 code 与 message),不吞错', async () => {
  await withFetch(
    () => jsonResponse({ ok: false, error: '笔记不存在', code: 'NOT_FOUND' }),
    async () => {
      await assert.rejects(
        () => api.linkContext('s', 'missing', { workspaceKey: null }),
        (error) => error instanceof api.RouteError && error.code === 'NOT_FOUND' && error.message === '笔记不存在',
      )
      await assert.rejects(
        () => api.searchNotes('s', 'q', { workspaceKey: null }),
        (error) => error instanceof api.RouteError && error.code === 'NOT_FOUND' && error.message === '笔记不存在',
      )
    },
  )
})
