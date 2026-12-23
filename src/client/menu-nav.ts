/**
 * 菜单里的方向键导航(纯函数,无 DOM,便于单测)。
 *
 * 只回答「按了 Navigation 键后,应把焦点移到第几个菜单项」;
 * DOM 查询/聚焦由 ActionMenu.tsx 做。
 */

/**
 * 根据按键计算新的焦点下标(在 `[0, count)` 里循环)。
 * @param current - 当前聚焦项的下标;`-1` 表示焦点还不在任何菜单项上。
 * @param count - 可聚焦项数量。
 * @param key - `KeyboardEvent.key`。
 * @returns 新下标;不是导航键或没有可聚焦项时返回 `null`。
 */
export function menuNavTarget(current: number, count: number, key: string): number | null {
  if (!Number.isInteger(count) || count <= 0) return null
  const at = Number.isInteger(current) && current >= 0 && current < count ? current : -1
  switch (key) {
    case 'ArrowDown':
      return at < 0 ? 0 : (at + 1) % count
    case 'ArrowUp':
      return at < 0 ? count - 1 : (at - 1 + count) % count
    case 'Home':
      return 0
    case 'End':
      return count - 1
    default:
      return null
  }
}
