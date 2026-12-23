/**
 * 面板文案占位符替换:一次扫描完成,已经插进去的用户内容(标题/片段)里就算含有
 * `{line}` 之类的字面文本也不会被二次替换(逐条 `.replace` 链会踩这个坑)。
 */

/**
 * @param template - 字典里的模板(如 `第 {line} 行:{snippet}`)。
 * @param values - 占位符 → 字符串。
 * @returns 替换后的文本;未知占位符原样保留。
 */
export function fillMessage(template: string, values: Record<string, string | number>): string {
  return String(template ?? '').replace(/\{([a-zA-Z0-9_]+)\}/g, (raw, key: string) => {
    if (!Object.prototype.hasOwnProperty.call(values, key)) return raw
    const value = values[key]
    return value === undefined || value === null ? raw : String(value)
  })
}
