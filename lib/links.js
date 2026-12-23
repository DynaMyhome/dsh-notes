/**
 * 显式 wiki 链接(`[[目标]]` / `[[目标|显示文字]]`)的**纯解析与解析结果分组**。
 *
 * 只识别已登记 Markdown 正文里的显式双链;不碰磁盘、不改正文。首版范围对齐现有
 * 点击/解析行为(`src/client/editor/setup.ts` 的 mousedown 命中正则与
 * `lib/markdown-syntax.js` 的 `parseWikiLink`):
 *   - 单行,目标与别名各自最多 200 字符,目标不能为空(纯空白也不算);
 *   - 第一个 `|` 之前是目标、之后是显示文字,两者都去首尾空白;
 *   - `![[...]]` 是嵌入,**不算**链接;
 *   - `#标题` / `^块` **不做解析** —— 整段仍按字面 target 交给精确标题查找
 *     (现有 `onWikiLink` 就是把 `#` 之后的整串当作标题去精确比较,所以通常解析不到;
 *     除非真有文件名叫 `A#标题`)。
 *
 * 以下内容里的 `[[...]]` 不算链接:
 *   - 文件最开头的 frontmatter(`notes.js#frontmatterRange` 同一套正则);
 *   - fenced code block(行首可选空白后至少 3 个 `` ` `` 或 `~`,到同字符、不少于
 *     开头长度的收尾围栏为止;未闭合的围栏一直算到文件末尾);
 *   - 行内 code span(同段落内由**等长**反引号成对包裹的范围,允许跨行;段落按空行/围栏
 *     切分,未配对的反引号按字面处理 —— 收尾规则同 CommonMark,标题/列表等其它块级
 *     边界不再细分)。
 *
 * 行号/列号口径与 `lib/search.js` 相同:1-based 行号(按 `LINE_SPLIT` 切),列号是
 * 该行文本内 0-based UTF-16 偏移;`start` 指向 `[[` 的第一个字符,`end` 指向 `]]` 之后。
 *
 * @module dsh-notes/links
 */

import { frontmatterRange, LINE_SPLIT } from './notes.js'

/** 链接上下文里命中位置左右各保留多少个 UTF-16 码元。 */
export const LINK_CONTEXT_CHARS = 40

/**
 * 与现有点击命中正则一致的行内双链匹配(目标/别名各自 ≤200 字符,不含 `]`/换行)。
 * 只用于**逐行**扫描;嵌入与行内码由调用方先排除。
 */
const WIKI_LINK_RE = /\[\[([^\]\n|]{1,200})(\|[^\]\n]{0,200})?\]\]/g

/**
 * 一个段落(若干连续非空行)里的行内 code span 范围,按行拆分。
 *
 * 配对规则与 CommonMark 一致:开 N 个反引号,由**恰好 N 个**反引号收尾;中间可以跨行
 * (CommonMark 的 code span 允许行尾,渲染时折成空格);找不到收尾就当字面文本。
 * @param lines - 段落里的行文本。
 * @returns 每行的 `[from, to)` 范围数组(覆盖开合反引号本身)。
 */
function inlineCodeRangesInParagraph(lines) {
  const starts = []
  let joined = ''
  for (const line of lines) {
    starts.push(joined.length)
    joined += `${line}\n`
  }
  const ranges = lines.map(() => [])
  let index = 0
  while (index < joined.length) {
    if (joined[index] !== '`') {
      index += 1
      continue
    }
    let runEnd = index
    while (joined[runEnd] === '`') runEnd += 1
    const runLength = runEnd - index
    let cursor = runEnd
    let close = -1
    while (cursor < joined.length) {
      if (joined[cursor] !== '`') {
        cursor += 1
        continue
      }
      let end = cursor
      while (joined[end] === '`') end += 1
      if (end - cursor === runLength) {
        close = end
        break
      }
      cursor = end
    }
    if (close === -1) {
      // 未配对的反引号串是字面文本,继续找后面的(可能成对的)串
      index = runEnd
      continue
    }
    for (let number = 0; number < lines.length; number += 1) {
      const lineStart = starts[number]
      const lineEnd = lineStart + lines[number].length
      const from = Math.max(index, lineStart)
      const to = Math.min(close, lineEnd)
      if (from < to) ranges[number].push([from - lineStart, to - lineStart])
    }
    index = close
  }
  return ranges
}

/** 围栏开头:`^空白 + (>=3 个 ` 或 ~) + info`。反引号围栏的 info 里不能再有反引号。 */
function fenceOpen(line) {
  const match = /^[ \t]*(`{3,}|~{3,})(.*)$/.exec(line)
  if (match === null) return null
  const marker = match[1]
  const char = marker[0]
  if (char === '`' && match[2].includes('`')) return null
  return { char, length: marker.length }
}

/** 围栏收尾:同字符、长度不少于开头,后面只能有空白。 */
function fenceCloses(line, fence) {
  const match = /^[ \t]*(`{3,}|~{3,})[ \t]*$/.exec(line)
  return match !== null && match[1][0] === fence.char && match[1].length >= fence.length
}

/**
 * 解析一段 Markdown 正文里的全部显式 wiki 链接(按行、按出现顺序)。
 *
 * @param text - 磁盘原文(可 CRLF)。
 * @param options - `contextChars`:命中位置左右保留的上下文字符数(UTF-16 码元)。
 * @returns 命中数组;每项 `{ line, column, start, end, target, alias, raw, prefix, suffix, prefixTruncated, suffixTruncated }`。
 */
export function parseWikiLinksInMarkdown(text, { contextChars = LINK_CONTEXT_CHARS } = {}) {
  const source = String(text ?? '')
  const lines = source.split(LINE_SPLIT)
  const block = frontmatterRange(source)
  // frontmatter 占用的行数(含收尾 `---` 那一行)
  const frontmatterLines = block === null ? 0 : source.slice(0, block.to).split(LINE_SPLIT).length
  const found = []
  let fence = null
  // 第一遍:标记 frontmatter / 围栏行;围栏与空行把正文切成段落(行内码不能跨段)
  const skip = new Array(lines.length).fill(false)
  for (let index = 0; index < lines.length; index += 1) {
    if (index < frontmatterLines) {
      skip[index] = true
      continue
    }
    const line = lines[index]
    if (fence !== null) {
      skip[index] = true
      if (fenceCloses(line, fence)) fence = null
      continue
    }
    const opened = fenceOpen(line)
    if (opened !== null) {
      skip[index] = true
      fence = opened
      continue
    }
  }
  const codeRanges = new Map()
  let paragraph = []
  const flushParagraph = () => {
    if (paragraph.length === 0) return
    const ranges = inlineCodeRangesInParagraph(paragraph.map((entry) => entry.line))
    paragraph.forEach((entry, number) => {
      if (ranges[number].length > 0) codeRanges.set(entry.index, ranges[number])
    })
    paragraph = []
  }
  for (let index = 0; index < lines.length; index += 1) {
    if (skip[index] || lines[index].trim() === '') {
      flushParagraph()
      continue
    }
    paragraph.push({ index, line: lines[index] })
  }
  flushParagraph()
  // 第二遍:逐行找显式双链;嵌入与行内码范围先排除
  for (let index = 0; index < lines.length; index += 1) {
    if (skip[index]) continue
    const line = lines[index]
    const ranges = codeRanges.get(index) ?? []
    WIKI_LINK_RE.lastIndex = 0
    let match
    while ((match = WIKI_LINK_RE.exec(line)) !== null) {
      const start = match.index
      const raw = match[0]
      const end = start + raw.length
      // `![[...]]` 是嵌入,排除(紧邻的前一字符是 `!`)
      if (start > 0 && line[start - 1] === '!') continue
      if (ranges.some(([from, to]) => start < to && end > from)) continue
      const target = match[1].trim()
      if (target === '') continue
      const alias = match[2] === undefined ? '' : match[2].slice(1).trim()
      const prefixFrom = Math.max(0, start - contextChars)
      const suffixTo = Math.min(line.length, end + contextChars)
      const prefix = line.slice(prefixFrom, start)
      const suffix = line.slice(end, suffixTo)
      found.push({
        line: index + 1,
        column: start,
        start,
        end,
        target,
        alias,
        raw,
        prefix,
        suffix,
        prefixTruncated: prefixFrom > 0,
        suffixTruncated: suffixTo < line.length,
      })
    }
  }
  return found
}

/** 笔记标题索引里候选的稳定排序(工作区相对路径码点序,再按 noteId)。 */
function compareRefs(left, right) {
  const a = String(left.relPath ?? '')
  const b = String(right.relPath ?? '')
  if (a !== b) return a < b ? -1 : 1
  const c = String(left.noteId ?? '')
  const d = String(right.noteId ?? '')
  return c === d ? 0 : c < d ? -1 : 1
}

/**
 * 把当前笔记的全部出链出现位置按**声明的 target** 去重分组并解析到目标笔记。
 *
 * 解析规则与现有标题模型一致:**大小写敏感的精确标题匹配**(标题 = 文件名去后缀),
 * 不解 `#标题` / `^块` / 别名 / 扩展名:
 *   - 恰好一篇已登记笔记的标题等于 target → `status: 'resolved'`,给出 `noteId`/`title`/`path`/`relPath`;
 *   - 一篇都没有 → `status: 'unresolved'`,解析字段全 `null`;
 *   - 多于一篇重名 → `status: 'ambiguous'`,**不挑第一篇**(不造假解析),`noteId` 等为 `null`,
 *     `candidates` 列出全部同名候选供界面说明。
 * 分组顺序 = 首次出现顺序;组内 `occurrences` 按文档出现顺序(行、列升序)。
 *
 * @param occurrences - {@link parseWikiLinksInMarkdown} 的返回值。
 * @param titleIndex - `Map<标题, 候选数组>`;候选 `{ noteId, title, path, relPath }`。
 * @returns 出链分组数组;每项带 `target/status/resolved/noteId/title/path/relPath/candidates/count/occurrences`。
 */
export function groupOutgoingLinks(occurrences, titleIndex) {
  const groups = []
  const byTarget = new Map()
  for (const occurrence of occurrences) {
    let group = byTarget.get(occurrence.target)
    if (group === undefined) {
      const candidates = [...(titleIndex?.get(occurrence.target) ?? [])].sort(compareRefs).map((note) => ({
        noteId: note.noteId,
        title: note.title,
        path: note.path,
        relPath: note.relPath,
      }))
      const status = candidates.length === 0 ? 'unresolved' : candidates.length === 1 ? 'resolved' : 'ambiguous'
      const resolved = status === 'resolved' ? candidates[0] : null
      group = {
        target: occurrence.target,
        status,
        resolved: status === 'resolved',
        noteId: resolved === null ? null : resolved.noteId,
        title: resolved === null ? null : resolved.title,
        path: resolved === null ? null : resolved.path,
        relPath: resolved === null ? null : resolved.relPath,
        candidates,
        count: 0,
        occurrences: [],
      }
      byTarget.set(occurrence.target, group)
      groups.push(group)
    }
    group.count += 1
    group.occurrences.push({ ...occurrence })
  }
  return groups
}
