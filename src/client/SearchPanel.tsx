/**
 * 左栏「搜索」标签页:跨已登记笔记的全文检索(只读)。
 *
 * 状态机/分组/片段在 `search-panel.ts`(纯逻辑,有单测);这里只管输入框、debounce、
 * AbortController 与渲染。过期响应靠 **requestId + AbortSignal 双保险**:即使取消失败,
 * reducer 也会丢掉旧 requestId 的响应。
 *
 * 组件按 `sessionId + workspaceKey` 做 key(见 NotesPane):切工作区 / 切走标签 / 收起左栏
 * 都会卸载旧实例 → 清理定时器、中止请求、丢掉旧查询与旧工作区结果。
 */

import React, { useCallback, useEffect, useRef, useState } from 'react'

import { searchNotes, type SearchMatch } from './api'
import { fillMessage } from './panel-format'
import {
  SEARCH_DEBOUNCE_MS,
  groupSearchMatches,
  initialSearchState,
  reduceSearchPanel,
  searchBusy,
  snippetParts,
  snippetText,
  type SearchPanelAction,
  type SearchPanelState,
} from './search-panel'

/** props。 */
export interface SearchPanelProps {
  /** 宿主注入的翻译函数。 */
  t: (key: string) => string
  /** 会话 id;空串 = 没有会话,输入禁用并提示。 */
  sessionId: string
  /** 当前工作区(`null` = 会话自己的工作区);按它做请求与组件 key。 */
  workspaceKey: string | null
  /** 点击命中:由外壳打开对应笔记并在当前活动栏跳到 `hit.line`。 */
  onOpenHit: (hit: SearchMatch) => void
}

/**
 * 搜索面板。
 * @param props - 见 {@link SearchPanelProps}。
 */
export function SearchPanel(props: SearchPanelProps): React.ReactElement {
  const { t, sessionId, workspaceKey, onOpenHit } = props
  const [state, setState] = useState<SearchPanelState>(() => initialSearchState())
  /** 与 state 同步的镜像:定时器/异步回调里读最新值,避免闭包旧 state。 */
  const stateRef = useRef<SearchPanelState>(state)
  /** 单调递增的请求序号(清空也会消耗一个,所以清空后旧响应必被丢弃)。 */
  const seqRef = useRef(0)
  const timerRef = useRef<number | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  /** 输入法合成中:先别按半截拼音发请求;Enter 也不提交。 */
  const composingRef = useRef(false)
  const aliveRef = useRef(true)

  const apply = useCallback((action: SearchPanelAction): SearchPanelState => {
    const previous = stateRef.current
    const next = reduceSearchPanel(previous, action)
    if (next === previous) return previous
    stateRef.current = next
    if (aliveRef.current) setState(next)
    return next
  }, [])

  const cancelTimer = useCallback((): void => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const abortInFlight = useCallback((): void => {
    const controller = abortRef.current
    abortRef.current = null
    controller?.abort()
  }, [])

  /** 发一次真实请求;`raw` 原样作为字面查询交给后端。 */
  const runRequest = useCallback(
    (raw: string, requestId: number): void => {
      if (sessionId === '' || raw.trim() === '') return
      if (requestId !== stateRef.current.requestId) return
      cancelTimer()
      abortInFlight()
      const controller = new AbortController()
      abortRef.current = controller
      apply({ type: 'start', requestId })
      void searchNotes(sessionId, raw, { workspaceKey, signal: controller.signal })
        .then((result) => {
          if (abortRef.current === controller) abortRef.current = null
          if (!aliveRef.current) return
          apply({ type: 'success', requestId, result })
        })
        .catch((caught: unknown) => {
          if (abortRef.current === controller) abortRef.current = null
          if (controller.signal.aborted || !aliveRef.current) return
          apply({
            type: 'failure',
            requestId,
            message: caught instanceof Error ? caught.message : String(caught),
          })
        })
    },
    [abortInFlight, apply, cancelTimer, sessionId, workspaceKey],
  )

  /** 输入变化:清旧结果、起新序号、按 debounce 排请求。 */
  const scheduleInput = useCallback(
    (raw: string): void => {
      cancelTimer()
      abortInFlight()
      if (sessionId === '') return
      const requestId = ++seqRef.current
      const next = apply({ type: 'input', query: raw, requestId })
      if (next.needle === '' || composingRef.current) return
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null
        runRequest(raw, requestId)
      }, SEARCH_DEBOUNCE_MS)
    },
    [abortInFlight, apply, cancelTimer, runRequest, sessionId],
  )

  /** 回车 / 重试:跳过 debounce,立即用当前输入发请求。 */
  const submitNow = useCallback(
    (raw: string): void => {
      if (sessionId === '' || raw.trim() === '') return
      cancelTimer()
      abortInFlight()
      const requestId = ++seqRef.current
      apply({ type: 'input', query: raw, requestId })
      runRequest(raw, requestId)
    },
    [abortInFlight, apply, cancelTimer, runRequest, sessionId],
  )

  /** 清空:中止飞行中的请求并消耗新序号,旧响应再也进不来。 */
  const clearAll = useCallback(
    (focusInput = false): void => {
      cancelTimer()
      abortInFlight()
      const requestId = ++seqRef.current
      apply({ type: 'clear', requestId })
      if (focusInput) inputRef.current?.focus()
    },
    [abortInFlight, apply, cancelTimer],
  )

  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
      cancelTimer()
      abortInFlight()
    }
  }, [abortInFlight, cancelTimer])

  const busy = searchBusy(state)
  const result = state.phase === 'ready' ? state.result : null
  const groups = result === null ? [] : groupSearchMatches(result.matches)

  return (
    <div
      className="dsh-notes-search-panel"
      role="region"
      aria-label={t('panel.search')}
      aria-busy={busy}
    >
      <div className="dsh-notes-search-bar">
        <input
          ref={inputRef}
          type="search"
          className="dsh-notes-input dsh-notes-search-input"
          value={state.query}
          placeholder={t('search.placeholder')}
          aria-label={t('search.label')}
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="search"
          disabled={sessionId === ''}
          onChange={(event) => scheduleInput(event.target.value)}
          onCompositionStart={() => {
            composingRef.current = true
            cancelTimer()
          }}
          onCompositionEnd={(event) => {
            composingRef.current = false
            scheduleInput(event.currentTarget.value)
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || composingRef.current) return
            if (event.key === 'Enter') {
              event.preventDefault()
              submitNow(stateRef.current.query)
            } else if (event.key === 'Escape' && stateRef.current.query !== '') {
              event.preventDefault()
              clearAll(true)
            }
          }}
        />
        {state.query !== '' ? (
          <button
            type="button"
            className="dsh-notes-btn dsh-notes-search-clear"
            title={t('search.clear')}
            aria-label={t('search.clear')}
            onClick={() => clearAll(true)}
          >
            ×
          </button>
        ) : null}
      </div>
      <div className="dsh-notes-search-body">
        {sessionId === '' ? (
          <div className="dsh-notes-search-state" role="status">
            {t('status.noSession')}
          </div>
        ) : null}
        {sessionId !== '' && state.phase === 'idle' ? (
          <div className="dsh-notes-search-state">{t('search.hint')}</div>
        ) : null}
        {sessionId !== '' && busy ? (
          <div className="dsh-notes-search-state" role="status" aria-live="polite">
            {t('search.loading')}
          </div>
        ) : null}
        {sessionId !== '' && state.phase === 'error' ? (
          <div className="dsh-notes-search-error" role="alert">
            <span className="dsh-notes-search-error-text">
              {t('search.error').replace('{message}', state.error ?? '')}
            </span>
            <button type="button" className="dsh-notes-btn" onClick={() => submitNow(stateRef.current.query)}>
              {t('search.retry')}
            </button>
          </div>
        ) : null}
        {sessionId !== '' && result !== null ? (
          <>
            {result.truncated ? (
              <div className="dsh-notes-xnotice dsh-notes-xnotice-warn" role="status">
                {fillMessage(t('search.truncated'), { n: result.matches.length })}
              </div>
            ) : null}
            {result.skipped > 0 ? (
              <div className="dsh-notes-xnotice" role="status">
                {fillMessage(t('search.partial'), { n: result.skipped })}
              </div>
            ) : null}
            {result.matches.length === 0 ? (
              <div className="dsh-notes-search-state" role="status">
                {result.skipped > 0
                  ? fillMessage(t('search.emptyPartial'), { q: state.needle, n: result.skipped })
                  : fillMessage(t('search.empty'), { q: state.needle })}
              </div>
            ) : (
              <>
                <div className="dsh-notes-search-summary" role="status">
                  {fillMessage(t('search.summary'), {
                    n: result.matches.length,
                    s: result.scanned,
                  })}
                </div>
                <div role="list" aria-label={t('search.results')}>
                  {groups.map((group) => (
                    <div
                      key={group.noteId}
                      className="dsh-notes-search-group"
                      role="listitem"
                      aria-label={`${group.title} · ${group.relPath}`}
                    >
                      <div className="dsh-notes-search-group-head">
                        <span className="dsh-notes-search-group-title" title={group.title}>
                          {group.title}
                        </span>
                        <span className="dsh-notes-search-group-rel" title={group.relPath}>
                          {group.relPath}
                        </span>
                        <span className="dsh-notes-count">{group.matches.length}</span>
                      </div>
                      {group.matches.map((hit, index) => {
                        const parts = snippetParts(hit)
                        const context = snippetText(parts)
                        const label = fillMessage(t('search.hitLabel'), {
                          title: group.title,
                          rel: group.relPath,
                          line: hit.line,
                          snippet: context,
                        })
                        const tooltip = fillMessage(t('search.openHit'), {
                          title: group.title,
                          line: hit.line,
                        })
                        return (
                          <button
                            key={`${hit.line}:${hit.column}:${index}`}
                            type="button"
                            className="dsh-notes-search-hit"
                            title={tooltip}
                            aria-label={label}
                            onClick={() => onOpenHit(hit)}
                          >
                            <span className="dsh-notes-search-line">{`:${hit.line}`}</span>
                            <span className="dsh-notes-search-snippet">
                              {parts.leadingEllipsis ? (
                                <span className="dsh-notes-search-ellipsis" aria-hidden="true">
                                  …
                                </span>
                              ) : null}
                              {parts.prefix !== '' ? <span>{parts.prefix}</span> : null}
                              <mark className="dsh-notes-search-mark">{parts.match}</mark>
                              {parts.suffix !== '' ? <span>{parts.suffix}</span> : null}
                              {parts.trailingEllipsis ? (
                                <span className="dsh-notes-search-ellipsis" aria-hidden="true">
                                  …
                                </span>
                              ) : null}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        ) : null}
      </div>
    </div>
  )
}
