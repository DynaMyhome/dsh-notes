/**
 * 快速打开(Ctrl/Cmd+P,也接受 Ctrl/Cmd+K):按标题/路径过滤当前工作区的笔记。
 *
 * 为什么不用全局快捷键:Web 里 Ctrl+P 是浏览器"打印"。所以快捷键只在**焦点位于笔记区域时**
 * 生效(`.dsh-notes-root` 上的 onKeyDown),不劫持整个应用。
 *
 * 样式内联:这个组件只有一处用,放这里比塞进 styles.ts 更清楚。
 * 字号走 `cssSize()`(和样式表同一个公式),这样它也跟着笔记区的缩放系数 /
 * 全局字号增量变 —— 写死 px 的话 Aa 调大后这里是唯一不变的地方。
 */

import React, { useEffect, useMemo, useRef, useState } from 'react'

import type { TreeNote } from './api'
import { cssSize } from './scale'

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
      style={{
        position: 'absolute',
        inset: '0',
        zIndex: 70,
        background: 'color-mix(in srgb, var(--dsw-alias-bg-base) 55%, transparent)',
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        paddingTop: '48px',
      }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-label={t('tabs.quickOpen')}
        style={{
          width: '88%',
          maxWidth: '460px',
          maxHeight: '62%',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: '10px',
          border: '1px solid var(--dsw-alias-border-l2)',
          // 浮层材质:与宿主菜单同一套 token + blur(不能只用半透明的 bg-overlay,正文会透过来)
          background: 'var(--dsw-specific-menu, var(--dsw-alias-bg-overlay))',
          backdropFilter: 'var(--dsw-menu-backdrop-filter, blur(24px) saturate(140%))',
          WebkitBackdropFilter: 'var(--dsw-menu-backdrop-filter, blur(24px) saturate(140%))',
          boxShadow: '0 16px 40px rgba(0,0,0,.28)',
          overflow: 'hidden',
        }}
      >
        <input
          ref={inputRef}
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
          style={{
            flex: '0 0 auto',
            border: 'none',
            outline: 'none',
            padding: '9px 12px',
            // 顺序要紧:`font` 是简写,会把 font-size 一并重置回继承值 ——
            // 所以必须写在 fontSize 之前,否则上面那行字号是死的(踩过)
            font: 'inherit',
            fontSize: cssSize(13),
            color: 'var(--dsw-alias-label-primary)',
            background: 'transparent',
            borderBottom: '1px solid var(--dsw-alias-border-l1)',
          }}
        />
        <div
          ref={listRef}
          id="dsh-notes-quick-list"
          role="listbox"
          aria-label={t('tabs.quickOpen')}
          style={{ flex: '1 1 auto', minHeight: '0', overflow: 'auto', padding: '4px' }}
        >
          {matches.length === 0 ? (
            <div role="status" style={{ padding: '10px', fontSize: cssSize(12), color: 'var(--dsw-alias-label-secondary)' }}>
              {t('quick.empty')}
            </div>
          ) : (
            matches.map((note, position) => (
              <div
                key={note.id}
                id={`dsh-notes-quick-${position}`}
                role="option"
                aria-selected={position === index}
                onMouseEnter={() => setIndex(position)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pick(position)}
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  gap: '8px',
                  padding: '5px 9px',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  background: position === index ? 'var(--dsw-alias-bg-layer-2)' : 'transparent',
                }}
              >
                <span
                  style={{
                    flex: '1 1 auto',
                    minWidth: '0',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    fontSize: cssSize(12.5),
                    color: 'var(--dsw-alias-label-primary)',
                  }}
                >
                  {note.title}
                </span>
                <span
                  style={{
                    flex: '0 0 auto',
                    maxWidth: '45%',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    fontSize: cssSize(10.5),
                    color: 'var(--dsw-alias-label-secondary)',
                  }}
                >
                  {note.relPath}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
