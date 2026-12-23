/**
 * 左栏「链接」标签页:当前活动笔记的链接上下文(被引用 + 引用到)。
 *
 * 只读展示;不改写任何 `[[...]]`、不自动新建目标、不自动选重名候选。
 * 状态机/解析判定在 `link-panel.ts`(纯逻辑,有单测);这里负责请求序号 + AbortController、
 * 手动刷新与渲染。组件在 NotesPane 里按 `session + workspace + noteId` 做 key:
 * 切工作区 / 切当前笔记 / 切走标签 / 收起左栏都会卸载旧实例并中止飞行中的请求,不会显示旧笔记。
 *
 * 刷新时机(不新建轮询):
 *   - 挂载 / 当前活动笔记切换 / 工作区切换 → 组件重挂载或 `noteId` 变化触发;
 *   - 面板重新显示(切回标签页、收起后展开)→ 重挂载;
 *   - 当前笔记保存(`EditorPane.onSaved`)→ 外壳把 `revision` +1;
 *   - 树里已登记笔记新增/移除/改名/移动(签名变化),或打开标签外部版本变化
 *     → 外壳把 `revision` +1(4s 树轮询内容没变时**不** bump,不空扫全库);
 *   - 手动「刷新链接上下文」按钮 → 立即重新请求并中止上一条。
 *   - 只有 `visible`(笔记区这个 tab 真在显示)时才发请求;隐藏期间收到的信号
 *     只记下 revision,等切回可见由 effect 补一次。
 */

import React, { useCallback, useEffect, useRef, useState } from 'react'

import {
  linkContext,
  type Backlink,
  type LinkContextResult,
  type LinkOccurrence,
  type NoteRef,
  type OutgoingGroup,
} from './api'
import { IconRefresh } from './icons'
import {
  initialLinkState,
  linkCounts,
  linkSnippet,
  linkSnippetText,
  outgoingAction,
  pickOutgoingCandidate,
  reduceLinkPanel,
  type LinkPanelAction,
  type LinkPanelState,
} from './link-panel'
import { fillMessage } from './panel-format'

/** 没有已登记活动笔记时的引导空态原因。 */
export type LinkEmptyReason = 'noNote' | 'ref' | 'unregistered'

/** props。 */
export interface LinksPanelProps {
  /** 宿主注入的翻译函数。 */
  t: (key: string) => string
  /** 会话 id。 */
  sessionId: string
  /** 当前工作区(`null` = 会话自己的工作区)。 */
  workspaceKey: string | null
  /** 当前活动栏的活动标签对应的已登记笔记 id;null = 没有可分析的笔记。 */
  noteId: string | null
  /** 当前标签的标题(结果回来前的头部显示)。 */
  noteTitle: string
  /** 当前标签的工作区相对路径。 */
  noteRelPath: string
  /** 工作区 / 树还在载入,稍后才知是否有已登记笔记。 */
  waiting: boolean
  /** `noteId === null` 时显示哪种引导空态。 */
  emptyReason: LinkEmptyReason | null
  /** 外壳的刷新信号(保存、文件变化、树刷新都会 +1)。 */
  revision: number
  /** 笔记区这个 tab 是否真在显示(keepMounted 隐藏期间不发请求)。 */
  visible: boolean
  /**
   * 打开一篇引用到的笔记。
   * @param ref - 目标笔记引用。
   * @param line - 来源/反链的行号(给了就打开后跳到该行;出链目标不传)。
   */
  onOpenRef: (ref: NoteRef, line?: number) => void
}

/**
 * 链接面板。
 * @param props - 见 {@link LinksPanelProps}。
 */
export function LinksPanel(props: LinksPanelProps): React.ReactElement {
  const { t, sessionId, workspaceKey, noteId, noteTitle, noteRelPath, waiting, emptyReason, revision, visible, onOpenRef } = props
  const [state, setState] = useState<LinkPanelState>(() => initialLinkState())
  const stateRef = useRef<LinkPanelState>(state)
  const seqRef = useRef(0)
  const abortRef = useRef<AbortController | null>(null)
  const aliveRef = useRef(true)
  /** 最新的可见性(异步回调里读它,决定要不要补一次刷新)。 */
  const visibleRef = useRef(visible)
  visibleRef.current = visible
  /** 最新的 revision(异步回调里读它决定要不要补一次刷新)。 */
  const revisionRef = useRef(revision)
  revisionRef.current = revision
  /** 当前飞行中的请求是基于哪一版 revision 发出的。 */
  const startedRevisionRef = useRef(-1)
  /** 飞行中又收到 revision 变化:等当前请求落地后再补一次,不中途掐断造成饥饿。 */
  const pendingRefreshRef = useRef(false)

  const apply = useCallback((action: LinkPanelAction): LinkPanelState => {
    const previous = stateRef.current
    const next = reduceLinkPanel(previous, action)
    if (next === previous) return previous
    stateRef.current = next
    if (aliveRef.current) setState(next)
    return next
  }, [])

  const abortInFlight = useCallback((): void => {
    const controller = abortRef.current
    abortRef.current = null
    controller?.abort()
  }, [])

  /**
   * 手动 / 信号触发的唯一取数入口。
   *
   * `force = false`(信号刷新):若已有请求在飞,只记一个"落地后再补一次"的标记并返回 ——
   * 否则 4s 树轮询每 bump 一次 revision 就 abort 掉还没算完的扫描,大工作区可能永远刷新不出来。
   * `force = true`(手动刷新 / 重试):立刻中止旧请求并重新取数。
   */
  const load = useCallback((force = false): void => {
    if (sessionId === '' || noteId === null || !visibleRef.current) return
    if (!force && abortRef.current !== null) {
      pendingRefreshRef.current = true
      return
    }
    pendingRefreshRef.current = false
    abortInFlight()
    const requestId = ++seqRef.current
    const controller = new AbortController()
    abortRef.current = controller
    startedRevisionRef.current = revisionRef.current
    apply({ type: 'begin', noteId, requestId })
    /** 请求落地(成功/失败都算)后:若飞行期间 revision 又变过,补一次后台刷新。 */
    const followUp = (): void => {
      if (!aliveRef.current) return
      if (!pendingRefreshRef.current && revisionRef.current === startedRevisionRef.current) return
      pendingRefreshRef.current = false
      load(false)
    }
    void linkContext(sessionId, noteId, { workspaceKey, signal: controller.signal })
      .then((result) => {
        const current = abortRef.current === controller
        if (current) abortRef.current = null
        if (!aliveRef.current) return
        apply({ type: 'success', requestId, result })
        if (current) followUp()
      })
      .catch((caught: unknown) => {
        const current = abortRef.current === controller
        if (current) abortRef.current = null
        if (controller.signal.aborted || !aliveRef.current) return
        apply({
          type: 'failure',
          requestId,
          message: caught instanceof Error ? caught.message : String(caught),
        })
        if (current) followUp()
      })
  }, [abortInFlight, apply, noteId, sessionId, workspaceKey])

  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
      abortInFlight()
    }
  }, [abortInFlight])

  // 取数信号:挂载、当前笔记 / 工作区 / 会话变化、外壳 revision 变化、由隐藏变可见。
  // 这里**不**在 revision 变化时返回 cleanup abort:飞行中的请求由 load(false) 合并,
  // 等它落地后最多再补一次(见上面 followUp);卸载时才由 alive 那条 effect 中止。
  useEffect(() => {
    if (!visible || sessionId === '' || noteId === null) return undefined
    load(false)
    return undefined
  }, [load, noteId, revision, sessionId, visible])

  const rootClass = 'dsh-notes-links-panel'
  const emptyMessage =
    sessionId === ''
      ? t('status.noSession')
      : waiting
        ? t('links.waiting')
        : emptyReason === 'ref'
          ? t('links.emptyRef')
          : emptyReason === 'unregistered'
            ? t('links.emptyUnregistered')
            : t('links.emptyNoNote')

  if (sessionId === '' || noteId === null) {
    return (
      <div className={rootClass} role="region" aria-label={t('links.label')}>
        <div className="dsh-notes-links-body">
          <div className="dsh-notes-links-state" role={waiting ? 'status' : undefined}>
            {emptyMessage}
          </div>
        </div>
      </div>
    )
  }

  const result: LinkContextResult | null = state.result
  const initialLoading = result === null && state.error === null
  const busy = initialLoading || state.refreshing
  const counts = linkCounts(result)
  const ambiguous = result !== null && result.ambiguous === true
  const backlinks: Backlink[] = result !== null && Array.isArray(result.backlinks) ? result.backlinks : []
  const outgoing: OutgoingGroup[] = result !== null && Array.isArray(result.outgoing) ? result.outgoing : []
  const titleCandidates: NoteRef[] =
    result !== null && Array.isArray(result.titleCandidates) ? result.titleCandidates : []
  const shownTitle = result?.note?.title ?? noteTitle
  const shownRel = result?.note?.relPath ?? noteRelPath
  const currentNoteId = result?.note?.noteId ?? noteId

  const snippetNode = (occurrence: LinkOccurrence): React.ReactElement => {
    const parts = linkSnippet(occurrence)
    return (
      <span className="dsh-notes-links-snippet">
        {parts.leadingEllipsis ? (
          <span className="dsh-notes-links-ellipsis" aria-hidden="true">
            …
          </span>
        ) : null}
        {parts.prefix !== '' ? <span>{parts.prefix}</span> : null}
        <mark className="dsh-notes-links-snippet-mark">{parts.raw}</mark>
        {parts.suffix !== '' ? <span>{parts.suffix}</span> : null}
        {parts.trailingEllipsis ? (
          <span className="dsh-notes-links-ellipsis" aria-hidden="true">
            …
          </span>
        ) : null}
      </span>
    )
  }

  const errorBlock = (message: string): React.ReactElement => (
    <div className="dsh-notes-links-error" role="alert">
      <span className="dsh-notes-links-error-text">
        {fillMessage(t('links.error'), { message })}
      </span>
      <button type="button" className="dsh-notes-btn" onClick={() => load(true)}>
        {t('links.retry')}
      </button>
    </div>
  )

  const refreshButton = (
    <button
      type="button"
      className="dsh-notes-btn dsh-notes-links-refresh"
      title={t('links.refresh')}
      aria-label={t('links.refresh')}
      onClick={() => load(true)}
    >
      <IconRefresh size={12} />
    </button>
  )

  const backlinkList = (): React.ReactElement => {
    if (ambiguous) {
      return (
        <div className="dsh-notes-links-ambiguous">
          <div className="dsh-notes-xnotice dsh-notes-xnotice-warn" role="note">
            {fillMessage(t('links.ambiguousCurrent'), { title: shownTitle })}
          </div>
          <div className="dsh-notes-links-empty">
            {fillMessage(t('links.ambiguousCurrentCandidates'), { n: titleCandidates.length })}
          </div>
          {titleCandidates.length > 0 ? (
            <ul className="dsh-notes-links-candidates">
              {titleCandidates.map((candidate, index) => (
                <li key={`${candidate.noteId}:${index}`}>
                  <button
                    type="button"
                    className="dsh-notes-links-item dsh-notes-links-candidate"
                    title={fillMessage(t('links.candidateAria'), {
                      title: candidate.title,
                      rel: candidate.relPath,
                    })}
                    aria-label={fillMessage(t('links.candidateAria'), {
                      title: candidate.title,
                      rel: candidate.relPath,
                    })}
                    onClick={() => onOpenRef(candidate)}
                  >
                    <span className="dsh-notes-links-item-meta">
                      <span className="dsh-notes-links-item-title" title={candidate.title}>
                        {candidate.title}
                      </span>
                      <span className="dsh-notes-links-item-rel" title={candidate.relPath}>
                        {candidate.relPath}
                      </span>
                      {candidate.noteId === currentNoteId ? (
                        <span className="dsh-notes-links-badge dsh-notes-links-badge-muted">
                          {t('links.selfTag')}
                        </span>
                      ) : null}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      )
    }
    if (backlinks.length === 0) {
      return <div className="dsh-notes-links-empty">{t('links.noBacklinks')}</div>
    }
    return (
      <>
        {backlinks.map((backlink, index) => {
          const context = linkSnippetText(linkSnippet(backlink))
          const label = fillMessage(t('links.backlinkAria'), {
            title: backlink.title,
            rel: backlink.relPath,
            line: backlink.line,
            snippet: context,
          })
          return (
            <button
              key={`${backlink.noteId}:${backlink.line}:${backlink.column}:${index}`}
              type="button"
              className="dsh-notes-links-item dsh-notes-links-backlink"
              title={label}
              aria-label={label}
              onClick={() => onOpenRef(backlink, backlink.line)}
            >
              <span className="dsh-notes-links-item-meta">
                <span className="dsh-notes-links-item-title" title={backlink.title}>
                  {backlink.title}
                </span>
                <span className="dsh-notes-links-item-rel" title={backlink.relPath}>
                  {backlink.relPath}
                </span>
                {backlink.noteId === currentNoteId ? (
                  <span className="dsh-notes-links-badge dsh-notes-links-badge-muted">
                    {t('links.selfTag')}
                  </span>
                ) : null}
              </span>
              <span className="dsh-notes-links-occ">
                <span className="dsh-notes-links-line">{`:${backlink.line}`}</span>
                {snippetNode(backlink)}
              </span>
            </button>
          )
        })}
      </>
    )
  }

  const outgoingList = (): React.ReactElement => {
    if (outgoing.length === 0) {
      return <div className="dsh-notes-links-empty">{t('links.noOutgoing')}</div>
    }
    return (
      <>
        {outgoing.map((group, groupIndex) => {
          const action = outgoingAction(group)
          const occurrences = Array.isArray(group.occurrences) ? group.occurrences : []
          const targetLabel = `[[${String(group.target ?? '')}]]`
          const badge =
            action.kind === 'open' ? (
              <span className="dsh-notes-links-badge dsh-notes-links-badge-ok">
                {t('links.statusResolved')}
              </span>
            ) : action.kind === 'choose' ? (
              <span className="dsh-notes-links-badge dsh-notes-links-badge-warn">
                {t('links.statusAmbiguous')}
              </span>
            ) : (
              <span className="dsh-notes-links-badge dsh-notes-links-badge-muted">
                {t('links.statusUnresolved')}
              </span>
            )
          const meta = (
            <span className="dsh-notes-links-item-meta">
              <span className="dsh-notes-links-item-title" title={targetLabel}>
                {targetLabel}
              </span>
              {action.kind === 'open' ? (
                <span className="dsh-notes-links-item-rel" title={action.note.relPath}>
                  {action.note.relPath}
                </span>
              ) : null}
              {badge}
              <span
                className="dsh-notes-count"
                title={fillMessage(t('links.occurrences'), { n: occurrences.length })}
              >
                {`×${occurrences.length}`}
              </span>
            </span>
          )
          return (
            <div key={`${String(group.target ?? '')}:${groupIndex}`} className="dsh-notes-links-group">
              {action.kind === 'open' ? (
                <button
                  type="button"
                  className="dsh-notes-links-item dsh-notes-links-target"
                  title={fillMessage(t('links.openTarget'), { title: action.note.title })}
                  aria-label={fillMessage(t('links.targetResolvedAria'), {
                    title: action.note.title,
                    rel: action.note.relPath,
                  })}
                  onClick={() => onOpenRef(action.note)}
                >
                  {meta}
                </button>
              ) : (
                <div className="dsh-notes-links-item dsh-notes-links-target">
                  {meta}
                  {action.kind === 'none' ? (
                    <span className="dsh-notes-links-empty">{t('links.unresolvedHint')}</span>
                  ) : (
                    <span className="dsh-notes-links-empty">
                      {fillMessage(t('links.chooseCandidate'), { n: action.candidates.length })}
                    </span>
                  )}
                </div>
              )}
              {action.kind === 'choose' && action.candidates.length > 0 ? (
                <ul
                  className="dsh-notes-links-candidates"
                  aria-label={fillMessage(t('links.candidatesLabel'), { target: group.target })}
                >
                  {action.candidates.map((candidate, candidateIndex) => (
                    <li key={`${candidate.noteId}:${candidateIndex}`}>
                      <button
                        type="button"
                        className="dsh-notes-links-item dsh-notes-links-candidate"
                        title={fillMessage(t('links.candidateAria'), {
                          title: candidate.title,
                          rel: candidate.relPath,
                        })}
                        aria-label={fillMessage(t('links.candidateAria'), {
                          title: candidate.title,
                          rel: candidate.relPath,
                        })}
                        onClick={() => {
                          const picked = pickOutgoingCandidate(group, candidateIndex)
                          if (picked !== null) onOpenRef(picked)
                        }}
                      >
                        <span className="dsh-notes-links-item-meta">
                          <span className="dsh-notes-links-item-title" title={candidate.title}>
                            {candidate.title}
                          </span>
                          <span className="dsh-notes-links-item-rel" title={candidate.relPath}>
                            {candidate.relPath}
                          </span>
                          {candidate.noteId === currentNoteId ? (
                            <span className="dsh-notes-links-badge dsh-notes-links-badge-muted">
                              {t('links.selfTag')}
                            </span>
                          ) : null}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              {occurrences.length > 0 ? (
                <div className="dsh-notes-links-occs">
                  {occurrences.map((occurrence, occurrenceIndex) => (
                    <span
                      key={`${occurrence.line}:${occurrence.column}:${occurrenceIndex}`}
                      className="dsh-notes-links-occ dsh-notes-links-occ-static"
                    >
                      <span className="dsh-notes-links-line">{`:${occurrence.line}`}</span>
                      {snippetNode(occurrence)}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          )
        })}
      </>
    )
  }

  return (
    <div className={rootClass} role="region" aria-label={t('links.label')} aria-busy={busy}>
      <div className="dsh-notes-links-head">
        <div className="dsh-notes-links-titlewrap">
          <span className="dsh-notes-links-kicker">{t('links.currentNote')}</span>
          <span className="dsh-notes-links-title" title={shownTitle}>
            {shownTitle}
          </span>
          {shownRel !== '' ? (
            <span className="dsh-notes-links-rel" title={shownRel}>
              {shownRel}
            </span>
          ) : null}
        </div>
        {refreshButton}
      </div>
      <div className="dsh-notes-links-body">
        {initialLoading ? (
          <div className="dsh-notes-links-state" role="status" aria-live="polite">
            {t('links.loading')}
          </div>
        ) : null}
        {result === null && state.error !== null ? errorBlock(state.error) : null}
        {result !== null ? (
          <>
            {state.error !== null ? errorBlock(state.error) : null}
            {state.refreshing ? (
              <div className="dsh-notes-links-state" role="status" aria-live="polite">
                {t('links.refreshing')}
              </div>
            ) : null}
            {result.skipped > 0 ? (
              <div className="dsh-notes-xnotice" role="status">
                {fillMessage(t('links.partial'), { n: result.skipped })}
              </div>
            ) : null}
            <section className="dsh-notes-links-section" aria-label={t('links.backlinks')}>
              <div className="dsh-notes-links-section-head">
                <span className="dsh-notes-links-section-title">{t('links.backlinks')}</span>
                <span
                  className="dsh-notes-count"
                  title={ambiguous ? t('links.countUnavailable') : undefined}
                >
                  {ambiguous ? '—' : String(counts.backlinks)}
                </span>
              </div>
              {backlinkList()}
            </section>
            <section className="dsh-notes-links-section" aria-label={t('links.outgoing')}>
              <div className="dsh-notes-links-section-head">
                <span className="dsh-notes-links-section-title">{t('links.outgoing')}</span>
                <span className="dsh-notes-count">{String(counts.outgoingOccurrences)}</span>
                {counts.outgoingTargets > 0 ? (
                  <span className="dsh-notes-links-section-meta">
                    {fillMessage(t('links.targetsMeta'), { n: counts.outgoingTargets })}
                  </span>
                ) : null}
              </div>
              {outgoingList()}
            </section>
          </>
        ) : null}
      </div>
    </div>
  )
}
