/**
 * 左栏「搜索」面板的**纯状态机 + 展示模型**(不依赖 React / DOM / 网络)。
 *
 * 组件只负责定时器、AbortController 与渲染;什么该丢弃、什么该显示全在这里,
 * 所以 `test/search-panel.test.mjs` 能在 Node 里直接验证过期响应、清空与片段拼装。
 *
 * 关键约定:
 *   - 每次输入/回车/清空都会拿到一个**单调递增的 requestId**;旧请求的响应即使晚到
 *     (取消失败/竞态),reducer 也会因为 id 不匹配而原样忽略 —— 绝不覆盖新查询。
 *   - 输入一变就把旧结果清掉(进入 `waiting`),不会出现"新查询配旧结果"的错位。
 *   - 查询按字面传给后端;`needle` 只是 `trim()` 后的非空判定/空态文案用。
 */

import type { SearchMatch, SearchResult } from './api.ts'

/** 输入停顿多久后自动发请求(毫秒)。回车会跳过这个等待立即搜索。 */
export const SEARCH_DEBOUNCE_MS = 280

/** 面板阶段。`waiting` = 等 debounce;`loading` = 请求已发出。 */
export type SearchPhase = 'idle' | 'waiting' | 'loading' | 'ready' | 'error'

/** 搜索面板状态。 */
export interface SearchPanelState {
  /** 输入框里的原始文本(含尚未提交的尾随空白/输入法候选)。 */
  query: string
  /** 当前请求对应的去首尾空白查询;空 = 没有可搜索内容。 */
  needle: string
  phase: SearchPhase
  /** 当前这一代请求的序号;响应只有带着它才可能被接受。 */
  requestId: number
  result: SearchResult | null
  error: string | null
}

/** 状态机事件。 */
export type SearchPanelAction =
  | { type: 'input'; query: string; requestId: number }
  | { type: 'clear'; requestId: number }
  | { type: 'start'; requestId: number }
  | { type: 'success'; requestId: number; result: SearchResult }
  | { type: 'failure'; requestId: number; message: string }

/** 初始状态:没有查询、没有结果、不加载。 */
export function initialSearchState(): SearchPanelState {
  return { query: '', needle: '', phase: 'idle', requestId: 0, result: null, error: null }
}

/**
 * 纯 reducer。未知/过期事件原样返回当前 state(引用不变 → React 不会白渲染)。
 * @param state - 当前状态。
 * @param action - 事件。
 * @returns 新状态(或原 state)。
 */
export function reduceSearchPanel(state: SearchPanelState, action: SearchPanelAction): SearchPanelState {
  switch (action.type) {
    case 'input': {
      const query = String(action.query ?? '')
      const needle = query.trim()
      if (needle === '') {
        return { query, needle: '', phase: 'idle', requestId: action.requestId, result: null, error: null }
      }
      return { query, needle, phase: 'waiting', requestId: action.requestId, result: null, error: null }
    }
    case 'clear':
      return { query: '', needle: '', phase: 'idle', requestId: action.requestId, result: null, error: null }
    case 'start':
      if (action.requestId !== state.requestId || state.needle === '') return state
      return { ...state, phase: 'loading', result: null, error: null }
    case 'success':
      if (action.requestId !== state.requestId) return state
      return { ...state, phase: 'ready', result: action.result, error: null }
    case 'failure':
      if (action.requestId !== state.requestId) return state
      return { ...state, phase: 'error', result: null, error: String(action.message ?? '') }
    default:
      return state
  }
}

/** 是不是正在等 debounce / 等响应(两种情况 UI 都显示加载态)。 */
export function searchBusy(state: SearchPanelState): boolean {
  return state.phase === 'waiting' || state.phase === 'loading'
}

/** 按笔记分组后的搜索结果。 */
export interface SearchGroup {
  noteId: string
  title: string
  relPath: string
  matches: SearchMatch[]
}

/**
 * 把后端的扁平命中原样按 `noteId` 分组(保持首次出现顺序与组内顺序;
 * 后端已经是 relPath → line → column)。空/坏输入返回 `[]`。
 * @param matches - 原始命中数组。
 * @returns 分组数组。
 */
export function groupSearchMatches(matches: readonly SearchMatch[] | null | undefined): SearchGroup[] {
  if (!Array.isArray(matches) || matches.length === 0) return []
  const byNote = new Map<string, SearchGroup>()
  for (const hit of matches) {
    if (hit === null || typeof hit !== 'object') continue
    const noteId = String(hit.noteId ?? '')
    let group = byNote.get(noteId)
    if (group === undefined) {
      group = {
        noteId,
        title: String(hit.title ?? ''),
        relPath: String(hit.relPath ?? ''),
        matches: [],
      }
      byNote.set(noteId, group)
    }
    group.matches.push(hit)
  }
  return [...byNote.values()]
}

/** 一处命中渲染所需的片段(省略号是否出现由 truncated 标志决定)。 */
export interface SnippetParts {
  leadingEllipsis: boolean
  prefix: string
  match: string
  suffix: string
  trailingEllipsis: boolean
}

/**
 * 把命中片段拆成可独立渲染的几段。`prefixTruncated/suffixTruncated` 为 true 时
 * 才补省略号;片段本身保持原文(不 trim、不加点、不转义 —— React 渲染文本会转义)。
 * @param hit - 命中里与上下文有关的字段。
 * @returns 片段。
 */
export function snippetParts(
  hit: Pick<SearchMatch, 'prefix' | 'match' | 'suffix' | 'prefixTruncated' | 'suffixTruncated'>,
): SnippetParts {
  return {
    leadingEllipsis: hit.prefixTruncated === true,
    prefix: String(hit.prefix ?? ''),
    match: String(hit.match ?? ''),
    suffix: String(hit.suffix ?? ''),
    trailingEllipsis: hit.suffixTruncated === true,
  }
}

/**
 * 片段拼成一行纯文本(给 aria-label / title 用;可见内容另用高亮元素渲染)。
 * @param parts - {@link snippetParts} 的结果。
 * @returns 纯文本。
 */
export function snippetText(parts: SnippetParts): string {
  return `${parts.leadingEllipsis ? '…' : ''}${parts.prefix}${parts.match}${parts.suffix}${parts.trailingEllipsis ? '…' : ''}`
}
