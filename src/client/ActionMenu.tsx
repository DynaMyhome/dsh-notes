/**
 * 编辑器工具栏的弹出菜单(「插入 ▾」/「更多 ▾」共用)。
 *
 * 材质与定位沿用编辑器条已有的 `.dsh-notes-popover`(宿主菜单 token + blur),
 * 本组件只负责:分组渲染、打开后聚焦第一项、方向键 / Home / End 导航、
 * Esc/Tab 关闭并把焦点还给触发按钮。点菜单项后的焦点由动作自己决定 ——
 * 直接插入的命令会把焦点交回编辑器,打开弹层的命令会把焦点放进弹层输入框。
 *
 * 类名复用 `.dsh-notes-menu-item`(与右键菜单同一套观感与 token)。
 */

import React, { useEffect, useRef } from 'react'

import { menuNavTarget } from './menu-nav'

/** 一个菜单项。 */
export interface ActionMenuItem {
  /** 稳定 key。 */
  id: string
  /** 显示文字(必须已经走词典)。 */
  label: string
  /** 右侧快捷键提示(可选)。 */
  shortcut?: string
  /** 置灰。 */
  disabled?: boolean
  /** 紧凑胶囊(标题 H1–H6 / 正文)。 */
  compact?: boolean
  /**
   * 左侧单色图标列(可选)。
   *
   * 只在"同一类动作的纯清单"里给(例如「插入 ▾」的 8 项):等宽图标列帮扫读,
   * 又没有字号/换行造成的行高不齐。**不要给每个菜单项都铺图标** —— 命令面板里
   * 图标多了反而更吵;图标一律复用 `icons.tsx` 的外壳(自带缩放契约)。
   */
  icon?: React.ReactNode
  /** 选中后执行。 */
  onSelect: () => void
}

/** 一个菜单分组。 */
export interface ActionMenuSection {
  id: string
  /** 分组标题(可选,已本地化)。 */
  title?: string
  items: ActionMenuItem[]
}

/** props。 */
export interface ActionMenuProps {
  /** 菜单的无障碍名(已本地化)。 */
  label: string
  /** 相对编辑器条左缘的 CSS 像素左缘(由 EditorPane 夹回可见范围)。 */
  left: number
  sections: ActionMenuSection[]
  /** 关闭菜单;`restoreFocus` = 把焦点还给触发按钮(Esc / Tab / 再点触发按钮)。 */
  onClose: (restoreFocus: boolean) => void
}

/** 可聚焦菜单项的查询(禁用项跳过)。 */
const FOCUSABLE = '[role="menuitem"]:not([disabled])'

/**
 * 渲染编辑器动作菜单。
 * @param props - 见 {@link ActionMenuProps}。
 */
export function ActionMenu(props: ActionMenuProps): React.ReactElement {
  const ref = useRef<HTMLDivElement | null>(null)
  const { onClose } = props

  // 打开后把焦点放到第一项:键盘用户接下来就能用方向键;鼠标用户继续点不受影响。
  useEffect(() => {
    const first = ref.current?.querySelector<HTMLElement>(FOCUSABLE)
    first?.focus()
  }, [])

  const items = (): HTMLElement[] => Array.from(ref.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])

  return (
    <div
      className="dsh-notes-popover dsh-notes-actionmenu"
      role="menu"
      aria-label={props.label}
      ref={ref}
      style={{ left: props.left }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          onClose(true)
          return
        }
        if (event.key === 'Tab') {
          // 不让焦点跑到菜单背后的正文/工具栏里变成"看不见焦点";先还给触发按钮,再 Tab 一次即可离开。
          event.preventDefault()
          onClose(true)
          return
        }
        const list = items()
        const at = list.indexOf(document.activeElement as HTMLElement)
        const next = menuNavTarget(at, list.length, event.key)
        if (next === null) return
        event.preventDefault()
        list[next]?.focus()
      }}
    >
      {props.sections.map((section, index) => (
        <React.Fragment key={section.id}>
          {/* 分组之间统一用一条 1px 极淡分隔(与右键菜单 `.dsh-notes-menu-sep` 同一条规则),
              不另用"大留白"当分隔 —— 两种手法混用正是旧菜单看着凌乱的原因之一。 */}
          {index > 0 ? <div className="dsh-notes-menu-sep" role="separator" /> : null}
          {section.title !== undefined && section.title !== '' ? (
            <div className="dsh-notes-actionmenu-title" role="presentation">
              {section.title}
            </div>
          ) : null}
          {section.items.some((item) => item.compact === true) ? (
            <div className="dsh-notes-actionmenu-chips" role="group" aria-label={section.title ?? section.id}>
              {section.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  className="dsh-notes-actionmenu-chip"
                  disabled={item.disabled === true}
                  title={item.label}
                  onClick={() => item.onSelect()}
                >
                  {item.label}
                </button>
              ))}
            </div>
          ) : null}
          {section.items
            .filter((item) => item.compact !== true)
            .map((item) => (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                className="dsh-notes-menu-item"
                disabled={item.disabled === true}
                title={item.label}
                onClick={() => item.onSelect()}
              >
                {item.icon !== undefined ? <span className="dsh-notes-menu-icon">{item.icon}</span> : null}
                <span className="dsh-notes-menu-label">{item.label}</span>
                {item.shortcut !== undefined ? <span className="dsh-notes-menu-key">{item.shortcut}</span> : null}
              </button>
            ))}
        </React.Fragment>
      ))}
    </div>
  )
}
