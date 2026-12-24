/**
 * 快速打开(Ctrl/Cmd+P,也接受 Ctrl/Cmd+K):按标题/路径过滤当前工作区的笔记。
 *
 * 为什么不用全局快捷键:Web 里 Ctrl+P 是浏览器"打印"。所以快捷键只在**焦点位于笔记区域时**
 * 生效(`.dsh-notes-root` 上的 onKeyDown),不劫持整个应用。
 *
 * 样式在 `styles.ts` 的 `.dsh-notes-quickopen*`(面板族:圆角 13 / 面板阴影 / 与其它浮层
 * 同一套材质)。**不要退回行内样式**:以前它自己写 460 / 10px / 阴影,是"同屏好几套浮层
 * 皮肤"里最难发现的一处;字号也统一走 `sc()`(见 styles.ts 的缩放说明)。
 */

import React, { useEffect, useMemo, useRef, useState } from 'react'

import type { TreeNote } from './api'

/** props。 */
export interface QuickOpenProps {
  /** 框架注入的翻译函数(占位符与空态文案;以前硬编码中文,英文界面里会露出来)。 */
  t: (key: string) => string
  notes: TreeNote[]
  onPick: (note: TreeNote) => void
  onClose: () => void
}

const MAX = 40

export function QuickOpen({ t, notes, onPick, onClose }: QuickOpenProps): React.ReactElement {
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  /** 打开前的焦点位置(编辑器 / 「打开」按钮 / 别的控件);关闭时还回去。 */
  const returnFocusRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    inputRef.current?.focus()
    return () => {
      // Esc / 选中一篇后关闭:把键盘焦点还给触发处(别掉到 body)
      const previous = returnFocusRef.current
      if (previous !== null && previous.isConnected) previous.focus()
    }
  }, [])

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (q === '') return notes.slice(0, MAX)
    return notes
      .filter((note) => note.title.toLowerCase().includes(q) || note.relPath.toLowerCase().includes(q))
      .slice(0, MAX)
  }, [notes, query])

  const pick = (position: number): void => {
    const note = matches[position]
    if (note === undefined) return
    onPick(note)
    onClose()
  }

  // 方向键移动高亮项时,把它滚进列表可视区(窄侧栏 + 很多笔记时高亮项可能在下面)
  useEffect(() => {
    const active = listRef.current?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')
    active?.scrollIntoView?.({ block: 'nearest' })
  }, [index, matches.length])

  return (
    <div
      className="dsh-notes-quickopen-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-label={t('tabs.quickOpen')}
        className="dsh-notes-quickopen"
      >
        <input
          ref={inputRef}
          className="dsh-notes-quickopen-input"
          role="combobox"
          aria-label={t('quick.placeholder')}
          aria-expanded="true"
          aria-controls="dsh-notes-quick-list"
          aria-autocomplete="list"
          aria-activedescendant={matches.length > 0 ? `dsh-notes-quick-${index}` : undefined}
          autoComplete="off"
          spellCheck={false}
          value={query}
          placeholder={t('quick.placeholder')}
          onChange={(event) => {
            setQuery(event.target.value)
            setIndex(0)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              onClose()
            } else if (event.key === 'ArrowDown') {
              event.preventDefault()
              setIndex((current) => Math.min(current + 1, Math.max(0, matches.length - 1)))
            } else if (event.key === 'ArrowUp') {
              event.preventDefault()
              setIndex((current) => Math.max(0, current - 1))
            } else if (event.key === 'Enter') {
              event.preventDefault()
              pick(index)
            }
          }}
        />
        <div
          ref={listRef}
          id="dsh-notes-quick-list"
          role="listbox"
          aria-label={t('tabs.quickOpen')}
          className="dsh-notes-quickopen-list"
        >
          {matches.length === 0 ? (
            <div role="status" className="dsh-notes-quickopen-empty">
              {t('quick.empty')}
            </div>
          ) : (
            matches.map((note, position) => (
              <div
                key={note.id}
                id={`dsh-notes-quick-${position}`}
                role="option"
                className="dsh-notes-quickopen-row"
                aria-selected={position === index}
                onMouseEnter={() => setIndex(position)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pick(position)}
              >
                <span className="dsh-notes-quickopen-title">{note.title}</span>
                <span className="dsh-notes-quickopen-rel">{note.relPath}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
