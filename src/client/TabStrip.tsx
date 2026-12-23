/**
 * 一栏顶部的标签栏(每栏一个)。
 *
 * 行为照 Obsidian:点标签激活、中键/`×`关闭、右键「关闭其它」、拖到另一栏、
 * 右端一个「向右分屏」。标签多了横向滚动(不做多行)。
 */

import React from 'react'

import type { PaneState } from './editor/tabs'
import { IconSearch } from './icons'

/** props。 */
export interface TabStripProps {
  t: (key: string) => string
  pane: PaneState
  /** 这一栏是不是活动栏(活动栏的标签更亮)。 */
  active: boolean
  /** 布局里有两栏时才显示"关闭分屏"。 */
  split: boolean
  onActivate: (key: string) => void
  onClose: (key: string) => void
  onCloseOthers: (key: string) => void
  /** 把当前标签移到另一栏(等价于"向右分屏")。 */
  onMoveToOther: (key: string) => void
  /** 关闭分屏(第 2 栏的标签并入第 1 栏)。 */
  onCloseSplit: () => void
  /**
   * 落点:把载荷交给上层判断 —— `text/x-dsh-note-tab` = 移动标签,
   * `text/x-dsh-note-id` = 从左侧栏拖进来的笔记(在那一栏新开标签)。
   */
  onDropPayload: (data: DataTransfer, pane: 'p1' | 'p2', index: number) => void
  /** 拖动经过时报告插入位(画竖线);null = 离开。 */
  onDropHint: (hint: { pane: 'p1' | 'p2'; index: number } | null) => void
  /** 当前指示线画在第几个 tab 之前(由 EditorArea 统一管)。 */
  dropIndex: number | null
  /** 打开快速切换(＋)。 */
  onQuickOpen: () => void
}

/**
 * 标签栏。
 * @param props - 见 {@link TabStripProps}。
 */
export function TabStrip(props: TabStripProps): React.ReactElement {
  const { t, pane } = props
  return (
    <div
      className={`dsh-notes-tabstrip${props.active ? ' dsh-notes-tabstrip-on' : ''}`}
      // 拖到这一栏 = 把标签移到这栏(HTML5 DnD;拖的是标签元素自己)
      onDragOver={(event) => {
        // 无条件 preventDefault:部分时机下 types 读不到,只在命中时才允许会表现为"拖不动"
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        props.onDropHint({ pane: pane.id, index: pane.tabs.length })
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
        props.onDropHint(null)
      }}
      onDrop={(event) => {
        event.preventDefault()
        props.onDropPayload(event.dataTransfer, pane.id, props.dropIndex ?? pane.tabs.length)
        props.onDropHint(null)
      }}
    >
      {/* 标签单独横向滚动;打开/分屏/合并固定在右侧,标签再多也不会把「打开」挤出视野 */}
      <div className="dsh-notes-tabstrip-tabs" role="tablist">
        {pane.tabs.map((tab, order) => (
          <React.Fragment key={tab.key}>
            {props.dropIndex === order ? <span className="dsh-notes-tab-drop" /> : null}
            <div
              role="tab"
              aria-selected={tab.key === pane.active}
              tabIndex={0}
              className={`dsh-notes-tab${tab.key === pane.active ? ' dsh-notes-tab-on' : ''}`}
              title={tab.path}
              draggable
              onDragStart={(event) => {
                event.dataTransfer.setData('text/x-dsh-note-tab', tab.key)
                event.dataTransfer.effectAllowed = 'move'
              }}
              onDragOver={(event) => {
                // 落在 tab 的左半/右半 → 插到它前面/后面(Obsidian 的落点规则)
                event.preventDefault()
                event.stopPropagation()
                const rect = event.currentTarget.getBoundingClientRect()
                const after = event.clientX > rect.left + rect.width / 2
                props.onDropHint({ pane: pane.id, index: order + (after ? 1 : 0) })
              }}
              onClick={() => props.onActivate(tab.key)}
              onKeyDown={(event) => {
                // 键盘也能切标签:Enter/Space 激活(事件来自内部的关闭按钮时不抢)
                if (event.target !== event.currentTarget) return
                if (event.key !== 'Enter' && event.key !== ' ') return
                event.preventDefault()
                props.onActivate(tab.key)
              }}
              onAuxClick={(event) => {
                if (event.button === 1) {
                  event.preventDefault()
                  props.onClose(tab.key)
                }
              }}
              onContextMenu={(event) => {
                event.preventDefault()
                props.onCloseOthers(tab.key)
              }}
            >
              {tab.ref === true ? <span className="dsh-notes-tab-badge">↗</span> : null}
              <span className="dsh-notes-tab-name">{tab.title}</span>
              <button
                type="button"
                className="dsh-notes-tab-close"
                title={t('tabs.close')}
                aria-label={`${t('tabs.close')}: ${tab.title}`}
                onClick={(event) => {
                  event.stopPropagation()
                  props.onClose(tab.key)
                }}
              >
                ×
              </button>
            </div>
          </React.Fragment>
        ))}
        {props.dropIndex === pane.tabs.length && pane.tabs.length > 0 ? <span className="dsh-notes-tab-drop" /> : null}
      </div>
      <div className="dsh-notes-tabstrip-actions">
        {/* 以前的裸「＋」分不清是新建还是打开;这里给放大镜 + 明确的「打开」文字(仍是同一个快速打开) */}
        <button
          type="button"
          className="dsh-notes-btn dsh-notes-open-btn"
          title={t('tabs.quickOpen')}
          aria-label={t('tabs.quickOpen')}
          aria-haspopup="dialog"
          onClick={props.onQuickOpen}
        >
          <IconSearch size={12} />
          <span>{t('tabs.openShort')}</span>
        </button>
        {pane.active !== null ? (
          <button
            type="button"
            className="dsh-notes-btn"
            title={pane.id === 'p1' ? t('tabs.splitRight') : t('tabs.moveLeft')}
            aria-label={pane.id === 'p1' ? t('tabs.splitRight') : t('tabs.moveLeft')}
            onClick={() => props.onMoveToOther(pane.active as string)}
          >
            {pane.id === 'p1' ? '⇥' : '⇤'}
          </button>
        ) : null}
        {props.split ? (
          <button
            type="button"
            className="dsh-notes-btn"
            title={t('tabs.closeSplit')}
            aria-label={t('tabs.closeSplit')}
            onClick={props.onCloseSplit}
          >
            {t('tabs.mergeShort')}
          </button>
        ) : null}
      </div>
    </div>
  )
}
