/**
 * 跨笔记全文检索的**纯逻辑**:字面、大小写不敏感、按行匹配。
 *
 * 不依赖 ctx、不碰磁盘 —— Host 的 `NoteService#searchNotes` 负责从
 * **当前工作区已登记的笔记**里逐篇读正文,这里只回答"这一篇里哪些位置命中了"。
 *
 * 坐标口径(与客户端 `jumpTo` / `scrollToLine`、CM6 的文档坐标一致):
 *   - 行号是 **1-based**,按 {@link LINE_SPLIT} 分行(CRLF / 孤立 CR / LF 同 CM6);
 *   - `column` / `start` / `end` 是**该行文本内**的 0-based UTF-16 偏移
 *     (即 `line.from + column` 就是编辑器里的文档位置),`end` 不含;
 *   - `prefix` / `suffix` 是最多 {@link SEARCH_CONTEXT_CHARS} 个 UTF-16 码元的原文上下文,
 *     长行**绝不**整行返回;`prefixTruncated` / `suffixTruncated` 告诉前端要不要补 `…`。
 *
 * 边界(第一版不做的事情):不建持久索引、不跨行匹配(查询里的换行不会被当 "任意换行"
 * 或空白折叠;逐行 `indexOf`,所以含换行的查询不会命中)、不把输入当正则。
 *
 * @module dsh-notes/search
 */

import { LINE_SPLIT } from './notes.js'

/** 单篇参与检索/链接扫描的字节上限(超出计入 skipped,不读进内存)。 */
export const NOTE_SCAN_MAX_BYTES = 2 * 1024 * 1024
/** 命中位置左右各保留多少个 UTF-16 码元的上下文。 */
export const SEARCH_CONTEXT_CHARS = 40
/** 一次搜索最多返回多少条命中(服务端硬顶)。 */
export const SEARCH_MAX_MATCHES = 200
/** 不传 `limit` 时的默认返回条数。 */
export const SEARCH_DEFAULT_LIMIT = 100
/** 同一篇笔记最多收集多少条命中(超出即置 `truncated`)。 */
export const SEARCH_MAX_MATCHES_PER_NOTE = 50
/** 每检查完多少篇让出一次事件循环(顺序读,不并发打盘,但长库不会把事件循环堵死)。 */
export const SEARCH_YIELD_EVERY = 20

/**
 * 大小写折叠,**保证 UTF-16 长度不变**。
 *
 * 直接用 `String#toLowerCase()` 在个别字符上会改变长度(如 `İ` → `i\u0307` 变 2 个码元),
 * 那样 `indexOf` 的下标就不能再当作原文列号,高亮/滚动会错位。所以逐码点折叠,
 * 折叠后长度变了的字符一律保留原样(宁可不匹配,也不返回错位的列号)。
 * ASCII 的 A–Z、常见带重音的拉丁/西里尔字母都是 1:1,中文不受影响。
 * @param value - 任意文本。
 * @returns 折叠后的文本(UTF-16 长度与入参相同)。
 */
export function foldSearchCase(value) {
  const source = String(value ?? '')
  let out = ''
  for (const char of source) {
    const lower = char.toLowerCase()
    out += lower.length === char.length ? lower : char
  }
  return out
}

/**
 * 在一篇笔记的正文里查找字面命中(大小写不敏感,同一行内的不重叠匹配全部返回)。
 *
 * @param text - 磁盘原文(可能 CRLF / 孤立 CR)。
 * @param query - 已去首尾空白的非空查询;空查询返回空结果(调用方负责判空)。
 * @param options - `limit`:本篇最多收集多少条(默认无限);`contextChars`:上下文长度。
 * @returns `{ matches, truncated }`;`truncated` 只在**发现超出 limit 的又一条命中**时为 true。
 */
export function scanNoteText(text, query, { limit = Number.POSITIVE_INFINITY, contextChars = SEARCH_CONTEXT_CHARS } = {}) {
  const needle = foldSearchCase(query)
  if (needle === '') return { matches: [], truncated: false }
  const lines = String(text ?? '').split(LINE_SPLIT)
  const matches = []
  let truncated = false
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    if (line === '') continue
    const folded = foldSearchCase(line)
    let from = 0
    while (from <= folded.length - needle.length) {
      const at = folded.indexOf(needle, from)
      if (at < 0) break
      if (matches.length >= limit) {
        truncated = true
        return { matches, truncated }
      }
      const end = at + needle.length
      const prefixFrom = Math.max(0, at - contextChars)
      const suffixTo = Math.min(line.length, end + contextChars)
      const prefix = line.slice(prefixFrom, at)
      const suffix = line.slice(end, suffixTo)
      matches.push({
        line: index + 1,
        column: at,
        start: at,
        end,
        prefix,
        match: line.slice(at, end),
        suffix,
        prefixTruncated: prefixFrom > 0,
        suffixTruncated: suffixTo < line.length,
      })
      // 不重叠:下一次从本次命中之后继续("aaa" 查 "a" → 列 0/1/2;"aaaa" 查 "aa" → 列 0/2)
      from = end
    }
  }
  return { matches, truncated }
}
