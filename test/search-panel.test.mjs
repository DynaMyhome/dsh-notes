import { test } from 'node:test'
import assert from 'node:assert/strict'

/**
 * 左栏「搜索」面板的纯逻辑(状态机 / 分组 / 片段拼装)。
 * 模型是 `.ts`,依赖 Node 的类型剥离;没有该能力就跳过（`npm test` 已带参数）。
 */
let model = null
try {
  model = await import('../src/client/search-panel.ts')
} catch {
  model = null
}
const maybe = model === null ? test.skip : test

const hit = (over = {}) => ({
  noteId: 'a',
  title: 'A',
  path: '/ws/notes/a.md',
  relPath: 'notes/a.md',
  line: 1,
  column: 0,
  start: 0,
  end: 3,
  prefix: '',
  match: 'foo',
  suffix: '',
  prefixTruncated: false,
  suffixTruncated: false,
  ...over,
})

const result = (over = {}) => ({
  query: 'foo',
  scanned: 1,
  skipped: 0,
  truncated: false,
  limit: 100,
  matches: [hit()],
  errors: [],
  ...over,
})

maybe('初始状态:空查询、idle、无结果、不加载', () => {
  const state = model.initialSearchState()
  assert.deepEqual(state, { query: '', needle: '', phase: 'idle', requestId: 0, result: null, error: null })
  assert.equal(model.searchBusy(state), false)
})

maybe('输入非空 → waiting;原始 query 保留,needle 去首尾空白;旧结果立刻清掉', () => {
  let state = model.initialSearchState()
  state = model.reduceSearchPanel(state, { type: 'input', query: 'old', requestId: 1 })
  state = model.reduceSearchPanel(state, { type: 'start', requestId: 1 })
  state = model.reduceSearchPanel(state, { type: 'success', requestId: 1, result: result({ query: 'old' }) })
  assert.equal(state.phase, 'ready')
  state = model.reduceSearchPanel(state, { type: 'input', query: '  Hello 世界  ', requestId: 2 })
  assert.equal(state.phase, 'waiting')
  assert.equal(state.query, '  Hello 世界  ', '输入框原文保留')
  assert.equal(state.needle, 'Hello 世界', '只有非空判定用 trim 后文本')
  assert.equal(state.result, null, '新查询不能配旧结果')
  assert.equal(state.error, null)
  assert.equal(state.requestId, 2)
  assert.equal(model.searchBusy(state), true)
})

maybe('空/纯空白输入 → idle,结果清空,不加载', () => {
  let state = model.initialSearchState()
  state = model.reduceSearchPanel(state, { type: 'input', query: 'foo', requestId: 1 })
  state = model.reduceSearchPanel(state, { type: 'start', requestId: 1 })
  assert.equal(state.phase, 'loading')
  state = model.reduceSearchPanel(state, { type: 'input', query: '   ', requestId: 2 })
  assert.equal(state.phase, 'idle')
  assert.equal(state.needle, '')
  assert.equal(state.result, null)
  assert.equal(model.searchBusy(state), false)
})

maybe('start 只认当前 requestId;loading 清掉旧结果和旧错误', () => {
  let state = model.initialSearchState()
  state = model.reduceSearchPanel(state, { type: 'input', query: 'foo', requestId: 1 })
  assert.equal(model.reduceSearchPanel(state, { type: 'start', requestId: 0 }), state, '过期 start 原样返回')
  state = model.reduceSearchPanel(state, { type: 'start', requestId: 1 })
  assert.equal(state.phase, 'loading')
  assert.equal(model.searchBusy(state), true)
  assert.deepEqual(model.reduceSearchPanel(state, { type: 'start', requestId: 9 }), state)
})

maybe('过期响应丢弃:旧查询的 success / failure 不能覆盖新查询', () => {
  let state = model.initialSearchState()
  state = model.reduceSearchPanel(state, { type: 'input', query: 'old', requestId: 1 })
  state = model.reduceSearchPanel(state, { type: 'start', requestId: 1 })
  // 用户继续输入 → 新一代查询
  state = model.reduceSearchPanel(state, { type: 'input', query: 'new', requestId: 2 })
  state = model.reduceSearchPanel(state, { type: 'start', requestId: 2 })
  const before = state
  // 旧请求晚到的成功 → 忽略
  assert.equal(
    model.reduceSearchPanel(state, {
      type: 'success',
      requestId: 1,
      result: result({ query: 'old', matches: [hit({ match: 'old', title: 'OLD' })] }),
    }),
    before,
    '旧 success 必须原样返回同一引用',
  )
  // 旧请求晚到的失败 → 也忽略
  assert.equal(model.reduceSearchPanel(state, { type: 'failure', requestId: 1, message: 'boom' }), before)
  // 当前请求成功 → 接受
  state = model.reduceSearchPanel(state, {
    type: 'success',
    requestId: 2,
    result: result({ query: 'new', matches: [hit({ match: 'new', suffix: 'x' })] }),
  })
  assert.equal(state.phase, 'ready')
  assert.equal(state.result.query, 'new')
  assert.equal(state.needle, 'new')
  assert.equal(state.error, null)
  assert.equal(state.requestId, 2)
  assert.equal(model.searchBusy(state), false)
})

maybe('当前请求失败进入 error;过期失败不影响已就绪结果', () => {
  let state = model.initialSearchState()
  state = model.reduceSearchPanel(state, { type: 'input', query: 'foo', requestId: 1 })
  state = model.reduceSearchPanel(state, { type: 'start', requestId: 1 })
  state = model.reduceSearchPanel(state, { type: 'failure', requestId: 1, message: 'offline' })
  assert.equal(state.phase, 'error')
  assert.equal(state.error, 'offline')
  assert.equal(state.result, null)
  // 过期失败不能把 ready 打回 error
  state = model.reduceSearchPanel(state, { type: 'success', requestId: 1, result: result() })
  const ready = state
  assert.equal(state.phase, 'ready')
  assert.equal(model.reduceSearchPanel(ready, { type: 'failure', requestId: 0, message: 'stale' }), ready)
})

maybe('clear:清空输入/结果/错误并换新序号,清空后旧 success 仍被丢弃', () => {
  let state = model.initialSearchState()
  state = model.reduceSearchPanel(state, { type: 'input', query: 'foo', requestId: 1 })
  state = model.reduceSearchPanel(state, { type: 'start', requestId: 1 })
  state = model.reduceSearchPanel(state, { type: 'clear', requestId: 2 })
  assert.deepEqual(state, { query: '', needle: '', phase: 'idle', requestId: 2, result: null, error: null })
  const before = state
  assert.equal(model.reduceSearchPanel(state, { type: 'success', requestId: 1, result: result() }), before)
  assert.equal(model.reduceSearchPanel(state, { type: 'failure', requestId: 1, message: 'x' }), before)
})

maybe('groupSearchMatches:按 noteId 分组,保持首次出现与组内顺序,空/坏输入返回空数组', () => {
  const a1 = hit({ noteId: 'a', title: 'Alpha', relPath: 'notes/a.md', line: 2, column: 0 })
  const b1 = hit({ noteId: 'b', title: 'Beta', relPath: 'notes/b.md', line: 1, column: 0 })
  const a2 = hit({ noteId: 'a', title: 'Alpha', relPath: 'notes/a.md', line: 5, column: 3 })
  const groups = model.groupSearchMatches([a1, b1, a2])
  assert.deepEqual(
    groups.map((group) => ({ noteId: group.noteId, title: group.title, relPath: group.relPath, lines: group.matches.map((m) => m.line) })),
    [
      { noteId: 'a', title: 'Alpha', relPath: 'notes/a.md', lines: [2, 5] },
      { noteId: 'b', title: 'Beta', relPath: 'notes/b.md', lines: [1] },
    ],
  )
  // 同组引用的 hit 对象原样保留(不丢 column/start/end 等跳转用字段)
  assert.equal(groups[0].matches[0], a1)
  assert.equal(groups[0].matches[1], a2)
  assert.deepEqual(model.groupSearchMatches([]), [])
  assert.deepEqual(model.groupSearchMatches(null), [])
  assert.deepEqual(model.groupSearchMatches(undefined), [])
})

maybe('snippetParts:省略号只由 truncated 标志决定;片段不加点不转义', () => {
  const plain = model.snippetParts({ prefix: '  a < b & ', match: 'Foo', suffix: ' c ', prefixTruncated: false, suffixTruncated: false })
  assert.deepEqual(plain, {
    leadingEllipsis: false,
    prefix: '  a < b & ',
    match: 'Foo',
    suffix: ' c ',
    trailingEllipsis: false,
  })
  assert.equal(model.snippetText(plain), '  a < b & Foo c ')
  const both = model.snippetParts({ prefix: 'left', match: 'M', suffix: 'right', prefixTruncated: true, suffixTruncated: true })
  assert.equal(both.leadingEllipsis, true)
  assert.equal(both.trailingEllipsis, true)
  assert.equal(model.snippetText(both), '…leftMright…')
  // 截断标志为 true 但那一侧片段为空:仍要显示省略号(表示那边还有内容)
  const edge = model.snippetParts({ prefix: '', match: 'M', suffix: '', prefixTruncated: true, suffixTruncated: false })
  assert.equal(edge.leadingEllipsis, true)
  assert.equal(edge.trailingEllipsis, false)
  assert.equal(model.snippetText(edge), '…M')
  // 坏/缺失片段归一成空串,不出现 undefined/null
  const missing = model.snippetParts({ prefix: undefined, match: undefined, suffix: null, prefixTruncated: false, suffixTruncated: false })
  assert.deepEqual(missing, { leadingEllipsis: false, prefix: '', match: '', suffix: '', trailingEllipsis: false })
})
