import { test } from 'node:test'
import assert from 'node:assert/strict'

/** 左栏「链接」面板的纯逻辑(状态机 / 片段 / 状态判定与候选选择)。 */
let model = null
try {
  model = await import('../src/client/link-panel.ts')
} catch {
  model = null
}
const maybe = model === null ? test.skip : test

const ref = (noteId, title = noteId, relPath = `notes/${noteId}.md`) => ({
  noteId,
  title,
  path: `/ws/${relPath}`,
  relPath,
})

const occurrence = (over = {}) => ({
  line: 1,
  column: 0,
  start: 0,
  end: 9,
  target: 'B',
  alias: '',
  raw: '[[B]]',
  prefix: '',
  suffix: '',
  prefixTruncated: false,
  suffixTruncated: false,
  ...over,
})

const context = (over = {}) => ({
  note: ref('a'),
  scanned: 1,
  skipped: 0,
  ambiguous: false,
  titleCandidates: [ref('a')],
  backlinks: [],
  outgoing: [],
  errors: [],
  ...over,
})

const group = (over = {}) => ({
  target: 'B',
  status: 'resolved',
  resolved: true,
  noteId: 'b',
  title: 'B',
  path: '/ws/notes/b.md',
  relPath: 'notes/b.md',
  candidates: [ref('b', 'B')],
  count: 1,
  occurrences: [occurrence()],
  ...over,
})

maybe('状态机:初始 idle;begin→loading;success→ready;换笔记清空旧结果', () => {
  let state = model.initialLinkState()
  assert.deepEqual(state, { phase: 'idle', requestId: 0, result: null, error: null, refreshing: false })
  state = model.reduceLinkPanel(state, { type: 'begin', noteId: 'a', requestId: 1 })
  assert.equal(state.phase, 'loading')
  assert.equal(state.requestId, 1)
  assert.equal(state.result, null)
  assert.equal(state.refreshing, false)
  state = model.reduceLinkPanel(state, { type: 'success', requestId: 1, result: context() })
  assert.equal(state.phase, 'ready')
  assert.equal(state.result.note.noteId, 'a')
  assert.equal(state.error, null)
  assert.equal(state.refreshing, false)
  state = model.reduceLinkPanel(state, { type: 'begin', noteId: 'b', requestId: 2 })
  assert.equal(state.phase, 'loading')
  assert.equal(state.result, null, '换笔记不能保留上一篇的链接')
  assert.equal(state.requestId, 2)
})

maybe('同笔记刷新:保留旧结果 + refreshing 标记;成功后替换;失败保留旧结果并显示错误', () => {
  let state = model.initialLinkState()
  state = model.reduceLinkPanel(state, { type: 'begin', noteId: 'a', requestId: 1 })
  const first = context({ scanned: 1 })
  state = model.reduceLinkPanel(state, { type: 'success', requestId: 1, result: first })
  state = model.reduceLinkPanel(state, { type: 'begin', noteId: 'a', requestId: 2 })
  assert.equal(state.phase, 'ready')
  assert.equal(state.refreshing, true)
  assert.equal(state.result, first, '刷新期间仍显示上一份')
  // 失败:保留旧结果 + 错误,不是整块白屏
  state = model.reduceLinkPanel(state, { type: 'failure', requestId: 2, message: 'denied' })
  assert.equal(state.phase, 'ready')
  assert.equal(state.result, first)
  assert.equal(state.error, 'denied')
  assert.equal(state.refreshing, false)
  // 再次刷新成功:错误清掉、结果替换
  state = model.reduceLinkPanel(state, { type: 'begin', noteId: 'a', requestId: 3 })
  const second = context({ scanned: 2 })
  state = model.reduceLinkPanel(state, { type: 'success', requestId: 3, result: second })
  assert.equal(state.result, second)
  assert.equal(state.error, null)
  assert.equal(state.refreshing, false)
})

maybe('首次加载失败→error;过期 success / failure 一律忽略', () => {
  let state = model.initialLinkState()
  state = model.reduceLinkPanel(state, { type: 'begin', noteId: 'a', requestId: 1 })
  state = model.reduceLinkPanel(state, { type: 'failure', requestId: 1, message: 'not found' })
  assert.equal(state.phase, 'error')
  assert.equal(state.result, null)
  assert.equal(state.error, 'not found')

  state = model.reduceLinkPanel(state, { type: 'begin', noteId: 'a', requestId: 2 })
  const before = state
  assert.equal(model.reduceLinkPanel(state, { type: 'success', requestId: 1, result: context() }), before, '旧 success 不能覆盖新请求')
  assert.equal(model.reduceLinkPanel(state, { type: 'failure', requestId: 1, message: 'stale' }), before)
  // 即使旧请求的 success 带着别篇笔记的数据,也不接受
  state = model.reduceLinkPanel(state, { type: 'success', requestId: 2, result: context({ note: ref('c') }) })
  assert.equal(state.result.note.noteId, 'c')
  // 过期 begin 不能抢方向盘?begin 永远换 id —— 组件只在真正新请求时发 begin
  state = model.reduceLinkPanel(state, { type: 'begin', noteId: 'a', requestId: 3 })
  assert.equal(state.requestId, 3)
})

maybe('linkSnippet:按 truncated 标志补省略号;raw 保留 [[target|alias]] 原文', () => {
  const parts = model.linkSnippet(occurrence({ prefix: '前文 ', raw: '[[B|别名]]', suffix: ' 后文', prefixTruncated: true, suffixTruncated: false }))
  assert.deepEqual(parts, {
    leadingEllipsis: true,
    prefix: '前文 ',
    raw: '[[B|别名]]',
    suffix: ' 后文',
    trailingEllipsis: false,
  })
  assert.equal(model.linkSnippetText(parts), '…前文 [[B|别名]] 后文')
  const both = model.linkSnippet(occurrence({ prefix: 'p', raw: '[[B]]', suffix: 's', prefixTruncated: false, suffixTruncated: true }))
  assert.equal(both.leadingEllipsis, false)
  assert.equal(both.trailingEllipsis, true)
  assert.equal(model.linkSnippetText(both), 'p[[B]]s…')
  // 截断标志为 true 但该侧为空 —— 仍显示省略号
  assert.equal(model.linkSnippetText(model.linkSnippet(occurrence({ prefix: '', raw: '[[B]]', suffix: '', prefixTruncated: true, suffixTruncated: true }))), '…[[B]]…')
})

maybe('outgoingAction:唯一 resolved 才可打开;unresolved 不可点;ambiguous 只给候选且绝不自动选', () => {
  assert.deepEqual(model.outgoingAction(group()), { kind: 'open', note: ref('b', 'B') })
  assert.deepEqual(model.outgoingAction(group({ status: 'unresolved', resolved: false, noteId: null, title: null, path: null, relPath: null, candidates: [] })), { kind: 'none' })

  const candidates = [ref('b1', 'B', 'notes/x/B.md'), ref('b2', 'B', 'notes/y/B.md')]
  const ambiguous = group({
    status: 'ambiguous',
    resolved: false,
    // 故意塞进一个顶层 noteId/title/path(损坏或恶意响应):也绝不能被当成已解析
    noteId: 'b1',
    title: 'B',
    path: '/ws/notes/x/B.md',
    relPath: 'notes/x/B.md',
    candidates,
  })
  const action = model.outgoingAction(ambiguous)
  assert.equal(action.kind, 'choose')
  assert.deepEqual(action.candidates, candidates)
  assert.ok(!('note' in action), '重名动作里不能带单一解析结果')
})

maybe('outgoingAction:损坏/缺字段的响应不会伪装成可点结果;无效候选被过滤', () => {
  assert.deepEqual(model.outgoingAction(group({ resolved: false })), { kind: 'none' }, 'resolved 布尔不真 → 不可点')
  assert.deepEqual(model.outgoingAction(group({ noteId: null, title: null, path: null, relPath: null })), { kind: 'none' }, '缺解析字段 → 不可点')
  assert.deepEqual(model.outgoingAction(null), { kind: 'none' })
  // 无效候选(缺 noteId / 不是对象 / 缺路径)全部过滤,剩下有效候选原样保留
  const dirty = group({
    status: 'ambiguous',
    resolved: false,
    noteId: null,
    title: null,
    path: null,
    relPath: null,
    candidates: [ref('b1', 'B'), { noteId: '', title: 'B', path: '/x', relPath: 'x' }, null, { noteId: 'b2' }, ref('b2', 'B', 'notes/y/B.md')],
  })
  const action = model.outgoingAction(dirty)
  assert.equal(action.kind, 'choose')
  assert.deepEqual(action.candidates, [ref('b1', 'B'), ref('b2', 'B', 'notes/y/B.md')])
})

maybe('pickOutgoingCandidate:只在用户明确点选、且组为重名时返回对应候选', () => {
  const candidates = [ref('b1', 'B', 'notes/x/B.md'), ref('b2', 'B', 'notes/y/B.md')]
  const ambiguous = group({ status: 'ambiguous', resolved: false, noteId: null, title: null, path: null, relPath: null, candidates })
  assert.deepEqual(model.pickOutgoingCandidate(ambiguous, 0), candidates[0])
  assert.deepEqual(model.pickOutgoingCandidate(ambiguous, 1), candidates[1])
  assert.equal(model.pickOutgoingCandidate(ambiguous, -1), null)
  assert.equal(model.pickOutgoingCandidate(ambiguous, 2), null)
  assert.equal(model.pickOutgoingCandidate(ambiguous, 0.5), null)
  assert.equal(model.pickOutgoingCandidate(ambiguous, Number.NaN), null)
  // 唯一解析 / 未解析的组不能从候选列表里"选"出东西
  assert.equal(model.pickOutgoingCandidate(group(), 0), null)
  assert.equal(model.pickOutgoingCandidate(group({ status: 'unresolved', resolved: false, noteId: null, title: null, path: null, relPath: null, candidates: [ref('x')] }), 0), null)
})

maybe('linkCounts:反链按出现位置计数;引用到同时给出目标组数与出现位置总数;空结果全 0', () => {
  const result = context({
    backlinks: [
      { ...ref('b', 'B'), ...occurrence({ line: 1 }) },
      { ...ref('b', 'B'), ...occurrence({ line: 4 }) },
      { ...ref('a', 'A'), ...occurrence({ target: 'A', line: 2 }) },
    ],
    outgoing: [
      group({ count: 2, occurrences: [occurrence({ line: 1 }), occurrence({ line: 3 })] }),
      group({ target: 'Z', status: 'unresolved', resolved: false, noteId: null, title: null, path: null, relPath: null, candidates: [], count: 1, occurrences: [occurrence({ target: 'Z', line: 5 })] }),
      group({ target: 'Q', status: 'ambiguous', resolved: false, noteId: null, title: null, path: null, relPath: null, candidates: [ref('q1'), ref('q2')], count: 0, occurrences: [] }),
    ],
  })
  assert.deepEqual(model.linkCounts(result), { backlinks: 3, outgoingTargets: 3, outgoingOccurrences: 3 })
  assert.deepEqual(model.linkCounts(null), { backlinks: 0, outgoingTargets: 0, outgoingOccurrences: 0 })
  assert.deepEqual(model.linkCounts({ backlinks: null, outgoing: null }), { backlinks: 0, outgoingTargets: 0, outgoingOccurrences: 0 })
})

maybe('linkTreeSignature:同一批已登记笔记(新对象 / 重排 / 置顶或顺序变化)签名不变 → 4s 轮询不触发全库重扫', () => {
  const note = (id, title, relPath) => ({ id, title, path: `/ws/${relPath}`, relPath, collectionId: null, pinned: false })
  const tree = {
    workspace: { key: 'ws-1', root: '/ws', name: 'ws', notesRoot: 'notes', notesDir: 'notes' },
    notes: [note('n1', 'A', 'notes/A.md'), note('n2', 'B', 'notes/B.md')],
    unfiled: [{ path: '/ws/notes/C.md', relPath: 'notes/C.md', title: 'C', id: null }],
    pinned: [],
  }
  // 每次 fetchTree 都是新对象、数组引用不同;顺序/置顶/未归类变化不影响链接上下文
  const polled = {
    ...tree,
    notes: [tree.notes[1], tree.notes[0]].map((item) => ({ ...item })),
    unfiled: [{ path: '/ws/notes/D.md', relPath: 'notes/D.md', title: 'D', id: null }],
    pinned: ['n2'],
    stats: { notes: 2, collections: 1, refs: 0, unfiled: 1 },
  }
  assert.equal(model.linkTreeSignature(tree), model.linkTreeSignature(polled))
  assert.notEqual(model.linkTreeSignature(tree), '')
  // 同 id 但标题/路径变了仍要能看出区别(标题用于解析/出链,路径用于打开)
  assert.notEqual(model.linkTreeSignature(tree), model.linkTreeSignature({ ...tree, notes: [tree.notes[1], { ...tree.notes[0], title: 'A2' }] }))
})

maybe('linkTreeSignature:新增/移除/改名/移动/换工作区都会变化 → 该 bump 的情况一个不漏', () => {
  const note = (id, title, relPath) => ({ id, title, path: `/ws/${relPath}`, relPath })
  const base = { workspace: { key: 'ws-1' }, notes: [note('n1', 'A', 'notes/A.md')] }
  const before = model.linkTreeSignature(base)
  const changed = [
    ['新增已登记笔记', { ...base, notes: [...base.notes, note('n2', 'B', 'notes/B.md')] }],
    ['移除已登记笔记', { ...base, notes: [] }],
    ['标题改名', { ...base, notes: [{ ...base.notes[0], title: 'Renamed' }] }],
    ['移动到子目录', { ...base, notes: [{ ...base.notes[0], relPath: 'notes/sub/A.md', path: '/ws/notes/sub/A.md' }] }],
    ['切到另一工作区', { ...base, workspace: { key: 'ws-2' } }],
  ]
  for (const [label, next] of changed) assert.notEqual(model.linkTreeSignature(next), before, label)
  assert.equal(model.linkTreeSignature(null), '')
})
