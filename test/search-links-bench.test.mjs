import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve as resolveNative } from 'node:path'
import { performance } from 'node:perf_hooks'

import { NoteService } from '../lib/service.js'

/**
 * 现状观察(不是性能门禁):合成 100 / 500 篇已登记笔记规模下,全库检索与链接上下文
 * 各一次调用的耗时。数据全部写在临时目录里、测试结束删除;不落任何持久索引/基准文件。
 * 结果只打印 `t.diagnostic`,**不设耗时断言** —— 机器/磁盘不同,数字只代表当下实测。
 */

const pad = (value) => String(value).padStart(3, '0')

function fastContext(root) {
  const session = { header: { cwd: root } }
  return {
    sessions: { get: (id) => (String(id) === 'session-1' ? session : undefined) },
    sandboxPolicy: { resolve: () => undefined },
    fs: {
      resolve: async (path, options) => ({ path: resolveNative(options?.cwd ?? root, String(path)) }),
      processPath: (target) => String(target?.path ?? target),
      stat: async (target) => {
        try {
          const value = await stat(target.path)
          return value.isDirectory()
            ? { type: 'directory', version: 'dir', size: 0 }
            : { type: 'file', version: 'v', size: value.size }
        } catch {
          return undefined
        }
      },
      readText: async (target) => readFile(target.path, 'utf8'),
      listDir: async () => [],
      watch: async () => async () => {},
    },
    logger: undefined,
    inject: () => () => {},
  }
}

function noteText(index, count) {
  const id = `n_${pad(index)}`
  const next = (index + 1) % count
  const lines = [
    `# Note-${pad(index)}`,
    `合成第 ${index} 篇笔记:讨论跨阻放大器 TIA 的带宽、噪声与稳定性。`,
    `相关术语:tia、Tia、TIA 大小写都要能搜到;公式 a.b + c 按字面。`,
    `引用 [[Note-${pad(next)}]] 以及 [[缺失目标-${pad(index)}]]`,
  ]
  if (index === 0) {
    // 总览笔记:多条出链去重/解析/上下文,让 linkContext 的 outgoing 工作更接近真实
    for (let k = 1; k <= 12; k += 1) {
      lines.push(`出链 [[Note-${pad((k * 7) % count)}]] 和别名 [[Note-${pad((k * 11) % count)}|别名 ${k}]]`)
    }
  } else {
    lines.push('回到总览 [[Note-000]]')
  }
  lines.push('```js', 'const ignored = "[[Note-002]]"', '```')
  lines.push('行内码 `[[Note-003]]` 不算')
  for (let row = 0; row < 24; row += 1) {
    lines.push(`第 ${row} 行合成正文:中等长度笔记的内容填充,包含术语 TIA 与噪声分析,以及一些连贯的中文说明用于模拟真实阅读材料。`)
  }
  return `---\ndsh-note-id: ${id}\n---\n${lines.join('\n')}\n`
}

async function build(t, count) {
  const base = await mkdtemp(join(tmpdir(), `dsh-notes-bench-${count}-`))
  const root = join(base, 'ws')
  const notesRoot = join(root, 'notes')
  await mkdir(notesRoot, { recursive: true })
  const service = new NoteService(fastContext(root), {
    notesDir: 'notes',
    assetsDir: '.dsh-assets',
    storeDir: join(base, 'store'),
    scanTtlMs: 8000,
    unfiledMax: 200,
    autosaveMs: 800,
    pasteImage: 'copy',
    watch: false,
    history: false,
  })
  t.after(async () => {
    service.dispose()
    await rm(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  })
  const workspace = await service.workspaceOf('session-1')
  const registry = await service.registryFor(workspace.key, { root: workspace.root, name: workspace.name })
  for (let index = 0; index < count; index += 1) {
    const file = join(notesRoot, `Note-${pad(index)}.md`)
    await writeFile(file, noteText(index, count), 'utf8')
    registry.addNote({
      id: `n_${pad(index)}`,
      path: file.replace(/\\/g, '/'),
      workspaceKey: workspace.key,
      title: `Note-${pad(index)}`,
      collectionId: null,
    })
  }
  await service.persist(workspace.key)
  return service
}

function median(samples) {
  const sorted = samples.slice().sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

test('现状基准:合成 100 / 500 篇笔记的全库检索与链接上下文耗时(仅记录,不设阈值)', async (t) => {
  for (const count of [100, 500]) {
    const service = await build(t, count)
    // 只命中第 0 篇一次的查询:一次调用会把全部已登记笔记读完(未被 limit 提前截断)
    const searchCall = () => service.searchNotes({ sessionId: 'session-1', query: '合成第 0 篇' })
    const linksCall = () => service.linkContext({ sessionId: 'session-1', noteId: 'n_000' })
    // 预热一次(装载 registry/工作区解析等既有的一次性开销),再各测 3 次取中位数
    const warmSearch = await searchCall()
    assert.equal(warmSearch.scanned, count)
    assert.equal(warmSearch.matches.length, 1)
    assert.equal(warmSearch.truncated, false)
    const warmLinks = await linksCall()
    assert.equal(warmLinks.scanned, count)
    assert.equal(warmLinks.ambiguous, false)
    assert.ok(warmLinks.outgoing.length >= 12, '总览笔记的出链分组应被解析')
    assert.ok(warmLinks.outgoing.some((group) => group.status === 'resolved'))
    assert.ok(warmLinks.outgoing.some((group) => group.status === 'unresolved'))
    assert.ok(warmLinks.backlinks.length >= count - 1, '每篇非总览笔记都有一条回链')

    const searchSamples = []
    const linksSamples = []
    for (let round = 0; round < 3; round += 1) {
      let started = performance.now()
      const searchResult = await searchCall()
      searchSamples.push(performance.now() - started)
      assert.equal(searchResult.scanned, count)
      started = performance.now()
      const linksResult = await linksCall()
      linksSamples.push(performance.now() - started)
      assert.equal(linksResult.scanned, count)
    }
    const searchMs = median(searchSamples)
    const linksMs = median(linksSamples)
    // 热词 TIA:命中多,默认 limit=100 / 每篇 50 条会提前截断 —— 只作对照观察
    const startedHot = performance.now()
    const hot = await service.searchNotes({ sessionId: 'session-1', query: 'TIA' })
    const hotMs = performance.now() - startedHot
    t.diagnostic(
      `[bench] notes=${count} searchNotes(全库扫完, query=合成第 0 篇)=${searchMs.toFixed(1)}ms (3次中位数; matches=${warmSearch.matches.length}, truncated=${warmSearch.truncated})`,
    )
    t.diagnostic(
      `[bench] notes=${count} searchNotes(热词 TIA,默认 limit=100)=${hotMs.toFixed(1)}ms (单次; scanned=${hot.scanned}, matches=${hot.matches.length}, truncated=${hot.truncated})`,
    )
    t.diagnostic(
      `[bench] notes=${count} linkContext(noteId=n_000)=${linksMs.toFixed(1)}ms (3次中位数; backlinks=${warmLinks.backlinks.length}, outgoing=${warmLinks.outgoing.length})`,
    )
  }
})
