/**
 * 左栏「链接」面板的**纯状态机 + 解析结果判定**(不依赖 React / DOM / 网络)。
 *
 * 最重要的安全语义从这里出:重名(`ambiguous`)时绝不把第一篇候选当成解析结果 ——
 * `outgoingAction()` 只交出候选列表,由用户明确选择。`test/link-panel.test.mjs` 覆盖了
 * "恶意/损坏的响应即使给 ambiguous 填了 noteId 也不能被当成 resolved"。
 */

import type { LinkContextResult, LinkOccurrence, NoteRef, OutgoingGroup } from './api.ts'

/** 面板阶段。`refreshing` 单独放,刷新时保留上一份结果不闪空。 */
export type LinkPhase = 'idle' | 'loading' | 'ready' | 'error'

/** 链接面板状态。 */
export interface LinkPanelState {
  phase: LinkPhase
  /** 当前这一代请求的序号;过期响应原样丢弃。 */
  requestId: number
  result: LinkContextResult | null
  error: string | null
  refreshing: boolean
}

/** 状态机事件。 */
export type LinkPanelAction =
  | { type: 'begin'; noteId: string; requestId: number }
  | { type: 'success'; requestId: number; result: LinkContextResult }
  | { type: 'failure'; requestId: number; message: string }

/** 初始状态。 */
export function initialLinkState(): LinkPanelState {
  return { phase: 'idle', requestId: 0, result: null, error: null, refreshing: false }
}

/**
 * 开始一次请求。同一篇笔记已有结果 → 保留旧结果并标 `refreshing`(避免每 4s
 * 刷新时整块闪成"加载中");换笔记(理论上组件已按 key 重挂载,这里再兜一层)→ 清空旧结果。
 */
export function beginLinkRequest(state: LinkPanelState, noteId: string, requestId: number): LinkPanelState {
  const sameNote = state.result !== null && state.result.note?.noteId === noteId
  if (!sameNote) {
    return { phase: 'loading', requestId, result: null, error: null, refreshing: false }
  }
  return { ...state, phase: 'ready', requestId, error: null, refreshing: true }
}

/** 成功:只有属于当前请求序号的结果才替换。 */
export function finishLinkSuccess(state: LinkPanelState, requestId: number, result: LinkContextResult): LinkPanelState {
  if (requestId !== state.requestId) return state
  return { phase: 'ready', requestId, result, error: null, refreshing: false }
}

/**
 * 失败:过期请求忽略。已有上一份结果时保留它并挂一条刷新错误(不把面板清空成白屏);
 * 首次加载就失败则进入 `error` 让 UI 给出整块错误 + 重试。
 */
export function finishLinkFailure(state: LinkPanelState, requestId: number, message: string): LinkPanelState {
  if (requestId !== state.requestId) return state
  return {
    phase: state.result === null ? 'error' : 'ready',
    requestId,
    result: state.result,
    error: String(message ?? ''),
    refreshing: false,
  }
}

/**
 * 纯 reducer(组件用)。过期的 success/failure 原样忽略;`begin` 永远换成新的 requestId。
 * @param state - 当前状态。
 * @param action - 事件。
 * @returns 新状态(或原 state)。
 */
export function reduceLinkPanel(state: LinkPanelState, action: LinkPanelAction): LinkPanelState {
  switch (action.type) {
    case 'begin':
      return beginLinkRequest(state, action.noteId, action.requestId)
    case 'success':
      return finishLinkSuccess(state, action.requestId, action.result)
    case 'failure':
      return finishLinkFailure(state, action.requestId, action.message)
    default:
      return state
  }
}

/** 一处链接出现位置的上下文片段。 */
export interface LinkSnippetParts {
  leadingEllipsis: boolean
  prefix: string
  raw: string
  suffix: string
  trailingEllipsis: boolean
}

/**
 * 链接上下文:`prefix + raw([[target|alias]]) + suffix`,按 truncated 标志补省略号。
 * @param occurrence - 反链条目或出链的出现位置。
 * @returns 可独立渲染的片段。
 */
export function linkSnippet(
  occurrence: Pick<LinkOccurrence, 'prefix' | 'raw' | 'suffix' | 'prefixTruncated' | 'suffixTruncated'>,
): LinkSnippetParts {
  return {
    leadingEllipsis: occurrence.prefixTruncated === true,
    prefix: String(occurrence.prefix ?? ''),
    raw: String(occurrence.raw ?? ''),
    suffix: String(occurrence.suffix ?? ''),
    trailingEllipsis: occurrence.suffixTruncated === true,
  }
}

/** 上下文拼成纯文本(aria-label / title 用)。 */
export function linkSnippetText(parts: LinkSnippetParts): string {
  return `${parts.leadingEllipsis ? '…' : ''}${parts.prefix}${parts.raw}${parts.suffix}${parts.trailingEllipsis ? '…' : ''}`
}

/** 一个出链组对 UI 意味着什么:唯一解析 → 打开;重名 → 只给候选;未解析 → 不可点。 */
export type OutgoingAction =
  | { kind: 'open'; note: NoteRef }
  | { kind: 'choose'; candidates: NoteRef[] }
  | { kind: 'none' }

/** 只接受字段齐全的候选,避免渲染出 undefined 的"假候选"。 */
function validRef(value: unknown): NoteRef | null {
  if (value === null || typeof value !== 'object') return null
  const item = value as Record<string, unknown>
  const noteId = typeof item.noteId === 'string' ? item.noteId : ''
  const title = typeof item.title === 'string' ? item.title : ''
  const path = typeof item.path === 'string' ? item.path : ''
  const relPath = typeof item.relPath === 'string' ? item.relPath : ''
  if (noteId === '' || title === '' || path === '' || relPath === '') return null
  return { noteId, title, path, relPath }
}

/**
 * 出链组 → 可执行动作。
 *
 * - `ambiguous`:无论注释字段怎么写,只返回 `choose` + 全部有效候选(绝不自动挑第一个);
 * - `resolved`:必须 `status === 'resolved'`、`resolved === true` 且顶层解析字段齐全 → `open`;
 * - 其它(`unresolved` / 损坏响应)→ `none`(不可点)。
 * @param group - 后端的一份出链组。
 * @returns 动作。
 */
export function outgoingAction(group: OutgoingGroup): OutgoingAction {
  if (group === null || typeof group !== 'object') return { kind: 'none' }
  if (group.status === 'ambiguous') {
    const candidates = Array.isArray(group.candidates)
      ? group.candidates.map((item) => validRef(item)).filter((item): item is NoteRef => item !== null)
      : []
    return { kind: 'choose', candidates }
  }
  if (group.status === 'resolved' && group.resolved === true) {
    const note = validRef({ noteId: group.noteId, title: group.title, path: group.path, relPath: group.relPath })
    if (note !== null) return { kind: 'open', note }
  }
  return { kind: 'none' }
}

/**
 * 用户明确选了第 `index` 个候选时才返回它;重名组以外 / 越界 / 非整数一律 `null`。
 * @param group - 出链组。
 * @param index - 候选下标(用户点的那个)。
 * @returns 选中的候选或 null。
 */
export function pickOutgoingCandidate(group: OutgoingGroup, index: number): NoteRef | null {
  const action = outgoingAction(group)
  if (action.kind !== 'choose') return null
  if (!Number.isInteger(index) || index < 0 || index >= action.candidates.length) return null
  return action.candidates[index]
}

/** 链接上下文计数(被引用按出现位置;引用到同时给出目标组数与出现位置总数)。 */
export interface LinkCounts {
  backlinks: number
  outgoingTargets: number
  outgoingOccurrences: number
}

/** 统计当前结果;坏/空结果全为 0。 */
export function linkCounts(result: LinkContextResult | null | undefined): LinkCounts {
  const backlinks = Array.isArray(result?.backlinks) ? result.backlinks.length : 0
  const groups = Array.isArray(result?.outgoing) ? result.outgoing : []
  let outgoingOccurrences = 0
  for (const group of groups) {
    const occurrences = Array.isArray(group?.occurrences) ? group.occurrences.length : 0
    outgoingOccurrences += occurrences
  }
  return { backlinks, outgoingTargets: groups.length, outgoingOccurrences }
}

/**
 * 树里与链接上下文有关的部分(结构类型:Tree 天然满足;测试可只给这两项)。
 *
 * 链接扫描只依赖**当前工作区已登记笔记的 id / 标题 / 路径**:
 * 新增/移除/改名/移动任意一篇 → 反链或出链解析可能变化;置顶、同级顺序、
 * 未归类候选、跨工作区映射(refs)都不影响。所以签名刻意忽略这些字段。
 */
export interface LinkTreeSnapshot {
  workspace: { key: string }
  notes: ReadonlyArray<{ id: string; title: string; path: string; relPath: string }>
}

/**
 * 计算一棵树对「链接」面板有意义的稳定签名。
 *
 * 4s 树轮询每次都会拿到新对象(`notes` 数组顺序也可能因置顶/排序而变),
 * 但内容没变时签名必须相同 —— `NotesPane.refresh` 只有签名真的变了才 bump
 * `linkRevision`,从而避免面板可见时每 4s 无变化就重扫全库(500 篇约 0.28s)。
 *
 * @param tree - 取树结果(可为 null:还没有树)。
 * @returns 规范化字符串;null/坏输入给空串。
 */
export function linkTreeSignature(tree: LinkTreeSnapshot | null | undefined): string {
  if (tree === null || tree === undefined) return ''
  const notes = Array.isArray(tree.notes) ? tree.notes : []
  const entries = notes
    .map((note) => [String(note.id ?? ''), String(note.title ?? ''), String(note.path ?? ''), String(note.relPath ?? '')])
    .map((entry) => entry.join('\u0000'))
    .sort()
  return JSON.stringify([String(tree.workspace?.key ?? ''), entries])
}
