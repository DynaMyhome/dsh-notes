/**
 * CodeMirror 6 编辑器装配 —— 目标:接近 Typora 的「所见即所得」源码视图。
 *
 * 做法(不自己造编辑器,只加一层装饰):
 *   1. `markdown()` 语言 + 语法树;
 *   2. **隐藏标记符号**(`**`、`*`、`` ` ``、`==`、`~~`、`#`、链接 URL)——
 *      只在光标所在行显示源标记,其它行直接呈现效果(Typora 的核心手感);
 *   3. 行级装饰:标题字号、引用条、分隔线;
 *   4. widget:任务列表复选框(可点)、图片(本地相对路径解析成 `api/file?path=`);
 *   5. 主题走宿主 token(`--dsw-alias-*`),不写死颜色。
 *
 * 说明:这里只做「阅读态渲染 + 直接改源码」,不做富文本块模型 —— 笔记文件始终是纯 md。
 */

import {
  Annotation,
  EditorSelection,
  EditorState,
  RangeSet,
  type Extension,
  type Text,
} from '@codemirror/state'
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  rectangularSelection,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view'
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  acceptCompletion,
  completionKeymap,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete'
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentLess,
  indentMore,
  indentWithTab,
  redo,
  undo,
} from '@codemirror/commands'
import { HighlightStyle, syntaxHighlighting, syntaxTree } from '@codemirror/language'
import {
  deleteMarkupBackward,
  insertNewlineContinueMarkup,
  markdown,
  markdownKeymap,
  markdownLanguage,
} from '@codemirror/lang-markdown'
import { openSearchPanel, search, searchKeymap } from '@codemirror/search'
import { tags as tag } from '@lezer/highlight'

import { cssSize } from '../scale'
import { bandsFromRects, hitInLine, type VerticalBand } from './click-hit'

import { moveSection as moveSectionText } from '../../../lib/section.js'
import { markdownSyntaxConfig } from '../../../lib/markdown-syntax.js'
import { decorateFromTree } from './decorate'
import { imageNode } from './image-node'
import { isMostlyRewritten, minimalChange } from './diff'
import { planBlockInsert } from './blocks'
import { resolveImageUrl } from './media'
import { tableBlocks, tableTab, type WidgetStrings } from './table'
import { wrapSelectionSpec } from './selection'
import {
  isReadingMode,
  isSourceMode,
  modeFromSourceMode,
  normalizeEditorMode,
  type EditorMode,
} from './mode'

/**
 * 外部写入(磁盘重载 / 历史恢复 / 冲突重载 / id 写回)的**事务标注**。
 *
 * 阅读态用 CM6 的 `transactionFilter` 挡一切"用户驱动"的文档改动;只有带这个标注的
 * 事务(由 `EditorHandle.replaceFromDisk` 发出)被允许。这样 typing / paste / drop /
 * IME / undo / 快捷键 / widget / 表格输入等任何来源的无标注 dispatch 都改不了文档,
 * 而外部同步照常工作。`EditorState.readOnly` 只挡内置命令,挡不住我们自己代码里的
 * `view.dispatch({changes})` —— 这层过滤是真正的兜底。
 */
export const externalSync = Annotation.define<boolean>()

/**
 * 阅读态事务闸门(纯判定,便于单测):
 * - 不改文档的事务(选区、滚动、查找高亮、搜索面板 effects)→ 放行;
 * - 改文档但带 `externalSync` 标注 → 放行(仅外部写入路径会标);
 * - 其余改文档的事务(用户输入/命令/widget)→ 丢弃。
 * @param reading - 是否阅读态。
 * @param docChanged - 事务是否改文档。
 * @param external - 是否带外部同步标注。
 * @returns 是否放行。
 */
export function allowEditorTransaction(reading: boolean, docChanged: boolean, external: boolean): boolean {
  return !reading || !docChanged || external
}

/** 行内隐藏/标记装饰。 */
const markStrong = Decoration.mark({ class: 'dsh-cm-strong' })
const markEm = Decoration.mark({ class: 'dsh-cm-em' })
const markCode = Decoration.mark({ class: 'dsh-cm-code' })
const markStrike = Decoration.mark({ class: 'dsh-cm-strike' })
const markHighlight = Decoration.mark({ class: 'dsh-cm-highlight' })
const markLink = Decoration.mark({ class: 'dsh-cm-link' })
const markUrl = Decoration.mark({ class: 'dsh-cm-url' })
/** `[[双链]]`:已存在 / 还没建。 */
const markWiki = Decoration.mark({ class: 'dsh-cm-wiki' })
const markWikiNew = Decoration.mark({ class: 'dsh-cm-wiki-new' })
const hide = Decoration.replace({})

/** 行级装饰(标题/引用/分隔线)。 */
const lineDecorations: Record<string, Decoration> = {
  h1: Decoration.line({ class: 'dsh-cm-h1' }),
  h2: Decoration.line({ class: 'dsh-cm-h2' }),
  h3: Decoration.line({ class: 'dsh-cm-h3' }),
  h4: Decoration.line({ class: 'dsh-cm-h4' }),
  h5: Decoration.line({ class: 'dsh-cm-h5' }),
  h6: Decoration.line({ class: 'dsh-cm-h6' }),
  quote: Decoration.line({ class: 'dsh-cm-quote' }),
  rule: Decoration.line({ class: 'dsh-cm-rule' }),
  code: Decoration.line({ class: 'dsh-cm-code-line' }),
  /** 代码围栏的开头行:隐藏 ``` 之后只剩语言名,给它一个 chip 样式。 */
  codeLang: Decoration.line({ class: 'dsh-cm-code-lang' }),
  /** markdown 表格的分隔行 `|---|`。 */
  tableDelim: Decoration.line({ class: 'dsh-cm-table-delim' }),
  /** 表格表头行 / 数据行(块级 widget 需要 StateField,先做行级渲染)。 */
  tableHead: Decoration.line({ class: 'dsh-cm-table-head' }),
  tableRow: Decoration.line({ class: 'dsh-cm-table-row' }),
  frontmatter: Decoration.line({ class: 'dsh-cm-frontmatter' }),
}

/**
 * 文档开头的 YAML frontmatter 区间。
 *
 * 必须单独认出来:lezer 会把 `dsh-note-id: x` + 收尾 `---` 解析成 **SetextHeading2**,
 * 不处理的话笔记元数据会被渲染成一个二级标题(实测就是这样)。
 * @param doc - 文档。
 * @returns 区间与末行号;没有 frontmatter 时返回 null。
 */
function frontmatterRange(doc: Text): { to: number; lastLine: number } | null {
  if (doc.lines < 2) return null
  if (doc.line(1).text.trim() !== '---') return null
  const limit = Math.min(doc.lines, 60)
  for (let number = 2; number <= limit; number += 1) {
    const text = doc.line(number).text.trim()
    if (text === '---' || text === '...') return { to: doc.line(number).to, lastLine: number }
  }
  return null
}

/** 需要连同标记一起隐藏的节点(标记名 → 装饰)。 */
const INLINE_MARKS: Record<string, Decoration> = {
  StrongEmphasis: markStrong,
  Emphasis: markEm,
  InlineCode: markCode,
  Strikethrough: markStrike,
}

/** 隐藏标记的子节点名(非活动行隐藏;`ListMark` 例外,保留列表符号)。 */
const MARKER_NODES = new Set([
  'EmphasisMark',
  'CodeMark',
  'StrikethroughMark',
  'HeaderMark',
  'QuoteMark',
  'LinkMark',
  'ListMark',
  // 自定义行内语法(lib/markdown-syntax.js)的标记
  'HighlightMark',
  'WikiLinkMark',
])

/** 标题节点名 → 行装饰键。 */
const HEADING_LINES: Record<string, string> = {
  ATXHeading1: 'h1',
  ATXHeading2: 'h2',
  ATXHeading3: 'h3',
  ATXHeading4: 'h4',
  ATXHeading5: 'h5',
  ATXHeading6: 'h6',
  SetextHeading1: 'h1',
  SetextHeading2: 'h2',
}


/** 无序列表的项目符号(`-`/`*`/`+` → `•`,和 Typora 一致)。 */
class BulletWidget extends WidgetType {
  toDOM(): HTMLElement {
    const dot = document.createElement('span')
    dot.className = 'dsh-cm-bullet'
    dot.textContent = '•'
    return dot
  }

  ignoreEvent(): boolean {
    return false
  }
}

/**
 * markdown 表格 → 真 `<table>`(保留给下一步:块级装饰必须走 StateField)。
 *
 * ⚠️ **暂时不要用 ViewPlugin 把它接上** —— 跨行替换会被 CM6 拒绝:
 * "Decorations that replace line breaks may not be specified via plugins"。
 * 搬进 StateField 后再启用(见 buildDecorations 里 Table 分支的说明)。
 */
class TableWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly from: number,
  ) {
    super()
  }

  eq(other: TableWidget): boolean {
    return other.source === this.source
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'dsh-cm-table-wrap'
    const rows = this.source
      .split(/\r?\n/)
      .filter((line) => line.trim() !== '')
      .filter((line) => !/^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(line))
      .map((line) =>
        line
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((cell) => cell.trim()),
      )
    if (rows.length === 0) return wrap
    const table = document.createElement('table')
    table.className = 'dsh-cm-table'
    const head = document.createElement('thead')
    const headRow = document.createElement('tr')
    for (const cell of rows[0]) {
      const th = document.createElement('th')
      th.textContent = cell
      headRow.appendChild(th)
    }
    head.appendChild(headRow)
    table.appendChild(head)
    const body = document.createElement('tbody')
    for (const row of rows.slice(1)) {
      const tr = document.createElement('tr')
      for (const cell of row) {
        const td = document.createElement('td')
        td.textContent = cell
        tr.appendChild(td)
      }
      body.appendChild(tr)
    }
    table.appendChild(body)
    wrap.appendChild(table)
    // 点表格 = 把光标送到表格源码开头(那一行进入活动态 → 自动显示源码)
    wrap.addEventListener('mousedown', (event) => {
      event.preventDefault()
      view.dispatch({ selection: { anchor: Math.min(this.from, view.state.doc.length) } })
      view.focus()
    })
    return wrap
  }

  ignoreEvent(): boolean {
    return false
  }
}

/** 行内图片 widget。 */
class ImageWidget extends WidgetType {
  constructor(
    readonly url: string,
    readonly alt: string,
  ) {
    super()
  }

  eq(other: ImageWidget): boolean {
    return other.url === this.url && other.alt === this.alt
  }

  toDOM(): HTMLElement {
    // 与主装饰层(decorate.ts 的 ImageWidget)同一个 DOM 构建器:尺寸预留、图题里的
    // 行内 markdown(尤其 `$公式$`)都在 `image-node.ts` 里,别再各写一份。
    return imageNode(this.url, this.alt)
  }

  ignoreEvent(): boolean {
    return false
  }
}

/** 任务列表复选框 widget(点一下切换源码;阅读态禁用)。 */
class TaskWidget extends WidgetType {
  constructor(
    readonly checked: boolean,
    readonly from: number,
    readonly to: number,
    readonly readOnly: boolean = false,
  ) {
    super()
  }

  eq(other: TaskWidget): boolean {
    return other.checked === this.checked && other.from === this.from && other.to === this.to && other.readOnly === this.readOnly
  }

  toDOM(view: EditorView): HTMLElement {
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.className = 'dsh-cm-task'
    box.checked = this.checked
    box.disabled = this.readOnly
    if (!this.readOnly) {
      box.addEventListener('mousedown', (event) => {
        event.preventDefault()
        view.dispatch({ changes: { from: this.from, to: this.to, insert: this.checked ? '[ ]' : '[x]' } })
      })
    }
    return box
  }

  ignoreEvent(): boolean {
    return false
  }
}

/** 收集光标/选区所在行(这些行保留源码标记)。 */
function activeLines(state: EditorState): Set<number> {
  const lines = new Set<number>()
  for (const range of state.selection.ranges) {
    const from = state.doc.lineAt(range.from).number
    const to = state.doc.lineAt(range.to).number
    for (let line = from; line <= to; line += 1) lines.add(line)
  }
  return lines
}

/** 计算一次可见区的装饰集。 */
function buildDecorations(
  view: EditorView,
  documentPath: string | null,
  getKnownTitles?: () => Set<string>,
  /** 阅读态:选区不还原源码、复选框只展示(旧构建器仅作装饰层异常时的兜底)。 */
  readOnly: boolean = false,
): DecorationSet {
  const state = view.state
  // 先收集、最后统一由 `RangeSet.of(..., true)` 排序:
  // 行装饰与同一位置的「标记替换」会落在**同一个 from**,用 RangeSetBuilder
  // 顺序追加会抛 "Ranges must be added sorted" —— 实测后果是整个装饰层静默消失
  // (h1Count=0,而且不报错)。
  const list: Array<{ from: number; to: number; deco: Decoration }> = []
  const add = (from: number, to: number, deco: Decoration): void => {
    list.push({ from, to, deco })
  }
  const keepSource = readOnly ? new Set<number>() : activeLines(state)
  const codeRanges: Array<{ from: number; to: number }> = []
  const inlineHighlights: Array<{ from: number; to: number }> = []
  const frontmatter = frontmatterRange(state.doc)

  if (frontmatter !== null) {
    for (let number = 1; number <= frontmatter.lastLine; number += 1) {
      const line = state.doc.line(number)
      add(line.from, line.from, lineDecorations.frontmatter)
    }
  }

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter: (node) => {
        const name = node.name
        // frontmatter 区间内一律不装饰(否则元数据会被当成 Setext 标题/分隔线)
        if (frontmatter !== null && node.from < frontmatter.to) return
        const line = state.doc.lineAt(node.from)
        const onActiveLine = keepSource.has(line.number)

        // 列表符号:非活动行把 `-`/`*`/`+` 渲染成项目符号 `•`;
        // 任务项(`- [ ] x`)连符号一起换成复选框,不留 `-`;有序列表保留数字。
        if (!onActiveLine && name === 'ListMark') {
          const mark = state.doc.sliceString(node.from, node.to).trim()
          const lineText = state.doc.lineAt(node.from).text
          if (/^[-*+]$/.test(mark)) {
            if (/^\s*[-*+]\s+\[[ xX]\]/.test(lineText)) add(node.from, node.to, hide)
            else add(node.from, node.to, Decoration.replace({ widget: new BulletWidget() }))
          }
          return
        }

        // 标记符号:非活动行隐藏(Typora 的核心手感)。
        //
        // 关键事实:本环境里 **`SyntaxNode.children` 恒为 null**(实测:Document 也是 null);
        // lezer 只通过 `firstChild`/`nextSibling` 暴露子节点。所以"遍历 children 找标记"
        // 的写法永远找不到东西 —— 这也是「装饰都在、只有 `**`/`#`/`` ` `` 不消失」的原因。
        // 正确做法:按节点名在 enter 里逐个处理(标记节点会作为独立节点被访问)。
        // `ListMark`(`- `)保留:列表符号本身是有用信息。
        if (!onActiveLine && MARKER_NODES.has(name)) {
          if (name !== 'ListMark') add(node.from, node.to, hide)
          return
        }

        // 行级:标题 / 引用 / 分隔线
        const lineKey = HEADING_LINES[name]
        if (lineKey !== undefined) {
          add(line.from, line.from, lineDecorations[lineKey])
        } else if (name === 'Blockquote') {
          add(line.from, line.from, lineDecorations.quote)
        } else if (name === 'HorizontalRule') {
          add(line.from, line.from, lineDecorations.rule)
          return
        } else if (name === 'FencedCode' || name === 'CodeBlock') {
          // 整个代码块**每一行**都要代码样式 —— 之前只给 node.from 那一行加,
          // 结果是围栏首行有底色、正文没有(用户截图里那个"js 一条灰底")。
          const first = state.doc.lineAt(node.from).number
          const last = state.doc.lineAt(Math.max(node.from, node.to - 1)).number
          for (let number = first; number <= last; number += 1) {
            const item = state.doc.line(number)
            add(item.from, item.from, number === first ? lineDecorations.codeLang : lineDecorations.code)
          }
          codeRanges.push({ from: node.from, to: node.to })
          return
        }

        // 行内:加粗/斜体/行内码/删除线
        const mark = INLINE_MARKS[name]
        if (mark !== undefined) {
          add(node.from, node.to, mark)
          if (name === 'InlineCode') codeRanges.push({ from: node.from, to: node.to })
          return
        }

        // 高亮 `==…==`:真语法节点(见 lib/markdown-syntax.js),不再用正则二次扫描。
        // 两侧的 `==` 由下面的 MARKER_NODES 通用规则(HighlightMark)在非活动行隐藏。
        if (name === 'Highlight') {
          add(node.from, node.to, markHighlight)
          return
        }

        // 双链 `[[标题]]`:同上;命中已存在标题 = 实色,否则虚线
        if (name === 'WikiLink') {
          const inner = state.doc.sliceString(node.from + 2, node.to - 2)
          const target = (inner.split('|')[0] ?? '').trim()
          const known = getKnownTitles?.() ?? new Set<string>()
          add(node.from + 2, node.to - 2, known.has(target) ? markWiki : markWikiNew)
          if (!onActiveLine) {
            add(node.from, node.from + 2, hide)
            add(node.to - 2, node.to, hide)
          }
          return
        }

        // 链接:文字着色;链接里的 URL 在非活动行隐藏(见下面 URL 分支)
        if (name === 'Link') {
          add(node.from, node.to, markLink)
          return
        }
        if (name === 'URL') {
          const parent = node.node.parent?.name
          if (!onActiveLine && (parent === 'Link' || parent === 'Image')) {
            add(node.from, node.to, hide)
            return
          }
          // 裸 URL 仍显示,只弱化
          add(node.from, node.to, markUrl)
          return
        }

        // 表格:**只做行级渲染**。
        //
        // 这里踩过一个 CM6 硬约束:"Decorations that replace line breaks may not be
        // specified via plugins" —— 用 ViewPlugin 提供**跨行替换**(整块换成 <table>)
        // 会直接报错。跨行/块级替换必须来自 StateField,所以表格的 widget 化要和
        // 装饰层一起搬进 StateField(见本文件顶部说明),在那之前先给每行上样式:
        // 表头加粗、分隔行弱化,读起来仍是表格。
        if (name === 'Table') {
          const startLine = state.doc.lineAt(node.from).number
          const endLine = state.doc.lineAt(node.to).number
          for (let number = startLine; number <= endLine; number += 1) {
            const item = state.doc.line(number)
            if (/^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(item.text)) add(item.from, item.from, lineDecorations.tableDelim)
            else add(item.from, item.from, number === startLine ? lineDecorations.tableHead : lineDecorations.tableRow)
          }
          return
        }

        // 图片:整段替换为图片(仅非活动行,便于改路径)
        if (name === 'Image') {
          const raw = state.doc.sliceString(node.from, node.to)
          const match = /^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)$/.exec(raw)
          const url = match === null ? undefined : resolveImageUrl(documentPath, match[2])
          if (url !== undefined && !onActiveLine) {
            add(node.from, node.to, Decoration.replace({ widget: new ImageWidget(url, match?.[1] ?? '') }))
          } else if (url !== undefined) {
            add(node.from, node.to, markLink)
          }
          return
        }

        // 任务框
        if (name === 'TaskMarker') {
          const raw = state.doc.sliceString(node.from, node.to)
          add(
            node.from,
            node.to,
            Decoration.replace({ widget: new TaskWidget(/\[[xX]\]/.test(raw), node.from, node.to, readOnly) }),
          )
          return
        }

        // `==高亮==`:lezer markdown 不认这个语法,单独用区间收集
        if (name === 'InlineCode') return
      },
    })
  }

  return RangeSet.of(
    list.map((item) => item.deco.range(item.from, item.to)),
    true,
  )
}

/**
 * 安全的装饰构建:装饰层出错不能把整个编辑器带崩,也不能只留一句
 * `CodeMirror plugin crashed: {}`(CM6 会吞掉错误对象)。
 */
function safeBuild(
  view: EditorView,
  documentPath: string | null,
  getKnownTitles?: () => Set<string>,
  sourceMode: boolean = isSourceMode(),
  /** widget 里的提示文案(图片/行内公式的 title),跟随界面语言。 */
  expandTitle?: string,
  /** 阅读态:不按选区还原源码,图片/公式/复选框不响应点击写回。 */
  readOnly: boolean = false,
): DecorationSet {
  try {
    // 装饰决策已全部交给纯决策层(lib/markdown-render.js + editor/decorate.ts):
    // 保证"测试里验证过的行为"就是"编辑器里的行为",这里不再有自己的规则。
    return decorateFromTree(view, documentPath, getKnownTitles, sourceMode, expandTitle, readOnly)
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('[dsh-notes] 新装饰层失败,回退旧构建器:', error)
    try {
      return buildDecorations(view, documentPath, getKnownTitles, readOnly)
    } catch (inner) {
      // eslint-disable-next-line no-console
      console.error('[dsh-notes] 旧装饰层也失败,退化为纯源码视图:', inner)
      return Decoration.none
    }
  }
}

/**
 * 清除选区两端的成对标记(`**` `*` `~~` `==` `` ` ``),保留文字。
 *
 * 只处理**紧贴选区两端**的标记(不猜文档其它地方),选区取不到时就对整行生效。
 * @param view - 编辑器视图。
 */
export function clearFormatting(view: EditorView): void {
  const range = view.state.selection.main
  const from = range.from
  const to = range.to
  if (from === to) {
    const line = view.state.doc.lineAt(from)
    const text = line.text
    const stripped = text.replace(/^(\s*)(?:#{1,6}\s+|>\s+|[-*+]\s+|\d+\.\s+|\[[ xX]\]\s+)/, '$1')
    if (stripped === text) return
    view.dispatch({ changes: { from: line.from, to: line.to, insert: stripped }, selection: { anchor: line.from + stripped.length } })
    view.focus()
    return
  }
  let text = view.state.sliceDoc(from, to)
  const pairs = [['**', '**'], ['~~', '~~'], ['==', '=='], ['*', '*'], ['`', '`']]
  for (const [open, close] of pairs) {
    const outer = view.state.sliceDoc(Math.max(0, from - open.length), Math.min(view.state.doc.length, to + close.length))
    if (outer.startsWith(open) && outer.endsWith(close)) {
      view.dispatch({
        changes: [
          { from: from - open.length, to: from, insert: '' },
          { from: to, to: to + close.length, insert: '' },
        ],
        selection: { anchor: from - open.length, head: to - open.length },
      })
      view.focus()
      return
    }
  }
  // 选区自己就带着标记:`**粗**` → `粗`
  for (const [open, close] of pairs) {
    if (text.length > open.length + close.length && text.startsWith(open) && text.endsWith(close)) {
      text = text.slice(open.length, text.length - close.length)
      view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from, head: from + text.length } })
      view.focus()
      return
    }
  }
}

/** 在当前选区插入图片片段,并**选中占位路径**便于直接替换。 */
/**
 * 在空行敲 ``` / ```lang 后回车:自动补上**收尾围栏**,光标停在中间 —— Typora/Obsidian 手感。
 * @returns 是否消费了这次回车。
 */
export function insertFence(view: EditorView): boolean {
  const state = view.state
  const range = state.selection.main
  if (!range.empty) return false
  const line = state.doc.lineAt(range.head)
  if (range.head !== line.to) return false
  const match = /^(\s*)(`{3,}|~{3,})(\S*)\s*$/.exec(line.text)
  if (match === null) return false
  // 只有"这一行就是围栏的**起始行**"才补收尾围栏。
  // 在代码块内部(包括收尾围栏那一行)回车必须是**普通换行** —— 否则在收尾围栏末尾
  // 回车会又补出一对围栏(用户实测:莫名其妙多了一个代码块)。
  let node: ReturnType<typeof syntaxTree>['topNode'] | null = syntaxTree(state).resolveInner(range.head, -1)
  while (node !== null) {
    if (node.name === 'FencedCode' || node.name === 'CodeBlock') {
      if (state.doc.lineAt(node.from).number !== line.number) return false
      break
    }
    node = node.parent
  }
  const indent = match[1] ?? ''
  const fence = match[2] ?? '```'
  view.dispatch({
    changes: { from: line.to, insert: `\n\n${indent}${fence}` },
    selection: { anchor: line.to + 1 },
  })
  return true
}

export function insertImageSnippet(view: EditorView): void {
  const range = view.state.selection.main
  const snippet = '![](图片路径)'
  view.dispatch({
    changes: { from: range.from, to: range.to, insert: snippet },
    selection: { anchor: range.from + 4, head: range.from + snippet.length - 1 },
  })
  view.focus()
}

/** 装饰插件。 */
function livePreview(
  documentPath: string | null,
  getKnownTitles?: () => Set<string>,
  /**
   * **必须显式传**:早先这里漏了形参,调用方给的第三个实参被丢掉,于是回落到模块级
   * 单例 —— 只要有一栏被切成源码(单例变 true),**所有**栏的行内装饰就全没了
   * (frontmatter chip 走的是按编辑器传入的 StateField,所以还在,现象很有迷惑性)。
   */
  sourceMode: boolean = isSourceMode(),
  /** widget 提示文案(图片/行内公式的 title);不传用英文兜底。 */
  expandTitle?: string,
  /** 阅读态:同一套装饰,但选区不还原源码、widget 只读。 */
  readOnly: boolean = false,
): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet

      constructor(view: EditorView) {
        this.decorations = safeBuild(view, documentPath, getKnownTitles, sourceMode, expandTitle, readOnly)
      }

      update(update: ViewUpdate): void {
        if (update.docChanged || update.selectionSet || update.viewportChanged) {
          this.decorations = safeBuild(update.view, documentPath, getKnownTitles, sourceMode, expandTitle, readOnly)
        }
      }
    },
    { decorations: (plugin) => plugin.decorations },
  )
}

/** 宿主 token 主题。 */
const theme = EditorView.theme({
  '&': {
    height: '100%',
    // 正文基准字号 = 设计值 × 笔记区系数 + 宿主的全局字号增量(见 styles.ts 顶部
    // 「字号与缩放」)。下面所有字号都是 em,所以这里一处就能带动整篇文档。
    fontSize: 'calc(13.5px * var(--dsh-notes-scale, 1) + var(--dsh-content-font-delta, 0px))',
    color: 'var(--dsw-alias-label-primary)',
    backgroundColor: 'transparent',
  },
  '.cm-scroller': {
    fontFamily: 'var(--dsw-font, inherit)',
    // 行高 1.7 太松:行盒 23px 而文字只有 14px(上 3px/下 6px),点击的"同一行"区间
    // 与视觉文字对不上,稍微下移就越界到下一行。收到 1.5 让行盒贴住文字
    // (Obsidian/Typora 的默认行高也在这个量级)。
    lineHeight: '1.5',
    // 内边距必须放**内容区里面**:放在 scroller 上时,那片空白不属于 .cm-content,
    // 点击不会落光标、鼠标也不是文本光标(实测 Obsidian 是 I 形且点了落到文末)。
    padding: '0',
    cursor: 'text',
    // **正文永远不该出现横向滚动条**(照 Typora):正文一律换行自适应。
    // 唯一允许横向滚动的是**表格**(它自己有一个 `overflow-x:auto` 的外壳,见
    // `.dsh-cm-table-wrap`)。这一条是硬兜底:配合下面 `.cm-content` 的
    // `overflow-wrap:anywhere`,再长的 URL / 路径 / 公式串也只会换行,不会把整篇顶宽。
    overflowX: 'hidden',
  },
  // min-height:100% 让内容区铺满编辑区 —— 点最后一行下方的空白也能落光标(Obsidian 手感)
  // min-height:100% + padding 都在内容区上:最后一行下方的空白也能落光标(Obsidian 手感)
  '.cm-content': {
    caretColor: 'var(--dsw-alias-brand-primary)',
    maxWidth: '860px',
    minHeight: '100%',
    padding: '10px 14px 40vh',
    // **这一条是"正文不横向滚动"的关键**。CM6 把 `.cm-content` 做成了 `.cm-scroller`
    // 里的 flex item(`flex-grow:2; flex-shrink:0`),而 flex item 的 `min-width:auto`
    // 等于它的 **min-content 宽度** —— 表格一宽,min-content 就把内容区撑到比滚动区还宽,
    // 于是**正文也跟着在更宽的宽度上换行**,整篇都要左右拖(实测:滚动区 clientWidth 384、
    // 内容区 clientWidth 687)。`min-width:0` 让内容区老老实实等于滚动区宽度,
    // 宽表格就交给它自己那个 `overflow-x:auto` 的外壳去滚。
    minWidth: '0',
    // 长到没有空格的串(URL、很长的磁盘路径、`$C_{FB,opt}=\dfrac{\sqrt2}{\omega_{CL}R_F}$`)
    // 在默认规则下**不换行**,会把正文顶宽 → 整篇左右滚(用户实测)。`anywhere` 允许在
    // 任意位置断开,配合 `.cm-scroller` 的 `overflow-x:hidden`,正文就彻底没有横向滚动条了。
    overflowWrap: 'anywhere',
  },
  '.cm-line': { padding: '0' },
  '&.cm-focused': { outline: 'none' },
  '.cm-cursor,.cm-dropCursor': { borderLeftColor: 'var(--dsw-alias-brand-primary)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': {
    backgroundColor: 'var(--dsw-alias-bg-layer-2)',
  },
  '.cm-activeLine': { backgroundColor: 'transparent' },
  '.cm-gutters': { display: 'none' },
  '.dsh-cm-h1': { fontSize: '1.9em', fontWeight: '700', lineHeight: '1.35', boxShadow: 'inset 0 -1px 0 0 var(--dsw-alias-border-l1)' },
  '.dsh-cm-h2': { fontSize: '1.5em', fontWeight: '680', lineHeight: '1.4', boxShadow: 'inset 0 -1px 0 0 var(--dsw-alias-border-l1)' },
  '.dsh-cm-h3': { fontSize: '1.28em', fontWeight: '650', lineHeight: '1.45' },
  '.dsh-cm-h4': { fontSize: '1.12em', fontWeight: '650', color: 'var(--dsw-alias-label-primary)' },
  '.dsh-cm-h5': { fontSize: '1em', fontWeight: '600', letterSpacing: '.01em', color: 'var(--dsw-alias-label-secondary)' },
  '.dsh-cm-h6': { fontSize: '.95em', fontWeight: '600', letterSpacing: '.02em', color: 'var(--dsw-alias-label-secondary)' },
  '.dsh-cm-quote': {
    borderLeft: '2px solid var(--dsw-alias-border-l2)',
    paddingLeft: '10px',
    color: 'var(--dsw-alias-label-secondary)',
  },
  '.dsh-cm-strong': { fontWeight: '700' },
  '.dsh-cm-em': { fontStyle: 'italic' },
  '.dsh-cm-code': {
    fontFamily: 'var(--dsw-font-mono, ui-monospace, monospace)',
    fontSize: '0.92em',
    background: 'var(--dsw-alias-bg-layer-2)',
    padding: '1px 4px',
    borderRadius: '4px',
  },
  '.dsh-cm-strike': { textDecoration: 'line-through', color: 'var(--dsw-alias-label-secondary)' },
  '.dsh-cm-highlight': {
    background: 'color-mix(in srgb, var(--dsw-alias-state-warn-primary) 28%, transparent)',
    borderRadius: '3px',
    padding: '1px 0',
  },
  '.dsh-cm-link': { color: 'var(--dsw-alias-brand-primary)', textDecoration: 'none' },
  // `[[` 补全弹层:与右键菜单同一套悬浮词汇(bg-layer-2 + border + 圆角 8 + 轻阴影),
  // 选中行用品牌色淡底(默认是浏览器那种纯蓝高亮,很难看)
  '.cm-tooltip.cm-tooltip-autocomplete': {
    border: '1px solid var(--dsw-alias-border-l2)',
    borderRadius: '8px',
    background: 'var(--dsw-alias-bg-layer-2)',
    boxShadow: '0 6px 20px rgba(0,0,0,.22)',
    overflow: 'hidden',
    fontFamily: 'inherit',
    // 弹层/控件里的字号都是设计值:外面套一层编辑器主题的基准字号,
    // 用 cssSize() 让它们跟着笔记区的缩放系数与全局字号增量走(写死 px 会孤立地小一号)
    fontSize: cssSize(12),
  },
  '.cm-tooltip-autocomplete ul': { maxHeight: '220px' },
  '.cm-tooltip-autocomplete ul li': { padding: '4px 10px', color: 'var(--dsw-alias-label-primary)' },
  '.cm-tooltip-autocomplete ul li[aria-selected]': {
    background: 'color-mix(in srgb, var(--dsw-alias-brand-primary) 18%, transparent)',
    color: 'var(--dsw-alias-label-primary)',
  },
  '.cm-tooltip-autocomplete .cm-completionLabel': { fontSize: cssSize(12) },
  '.dsh-cm-wiki': {
    color: 'var(--dsw-alias-brand-primary)',
    borderBottom: '1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 45%, transparent)',
    cursor: 'pointer',
  },
  '.dsh-cm-wiki-new': {
    color: 'var(--dsw-alias-label-secondary)',
    borderBottom: '1px dashed var(--dsw-alias-border-l2)',
    cursor: 'pointer',
  },
  '.dsh-cm-url': { color: 'var(--dsw-alias-label-secondary)' },
  '.dsh-cm-rule': { borderTop: '1px solid var(--dsw-alias-border-l1)' },
  '.dsh-cm-frontmatter': {
    color: 'var(--dsw-alias-label-secondary)',
    fontFamily: 'var(--dsw-font-mono, ui-monospace, monospace)',
    fontSize: '0.86em',
    background: 'var(--dsw-alias-bg-layer-1)',
  },
  '.dsh-cm-code-line': {
    fontFamily: 'var(--dsw-font-mono, ui-monospace, monospace)',
    // 与卡片正文**同一套行度量**:卡片态 N 行代码占 N×20.24px,还原态也是 ——
    // 两边不一致的话,"展开源码 ↔ 收起成卡片"会随行数累积出几十像素的高度差。
    fontSize: '0.92em',
    lineHeight: '1.63',
    background: 'var(--dsw-alias-bg-layer-1)',
  },
  // 还原态的两行围栏:补上卡片 chrome(顶栏 6px 外边距 + 正文 8px 内边距 ……)
  // 占掉的高度,使两种状态**整块等高**。数值是按实测高度反推的,改卡片样式要一起改。
  '.dsh-cm-code-open': { paddingTop: '6px', paddingBottom: '4px' },
  '.dsh-cm-code-close': { paddingBottom: '9px' },
  '.dsh-cm-code-lang': {
    fontFamily: 'var(--dsw-font-mono, ui-monospace, monospace)',
    fontSize: '0.78em',
    letterSpacing: '.04em',
    textTransform: 'uppercase',
    color: 'var(--dsw-alias-label-secondary)',
    background: 'var(--dsw-alias-bg-layer-1)',
    borderTopLeftRadius: '6px',
    borderTopRightRadius: '6px',
  },
  '.dsh-cm-code-end': {
    // 收尾围栏行:折叠成一条细缝,视觉上不留空行
    height: '0',
    lineHeight: '0',
    overflow: 'hidden',
    background: 'var(--dsw-alias-bg-layer-1)',
    borderBottomLeftRadius: '6px',
    borderBottomRightRadius: '6px',
  },
  // 代码块卡片(块级 widget):圆角 + 顶栏(语言 / 复制)+ 等宽正文。
  // 上下留白只能给 padding,**不能给 margin**:CM6 的行高测量只取 widget 的
  // 边框盒高度,外边距不计入行高映射 —— 用 margin 时每个卡片都会让后续所有行的
  // 落点整体偏移(~6px×2),表现就是"鼠标还在这一行,稍往下就选中下一行"。
  '.dsh-cm-code-card': {
    padding: '6px 0',
  },
  '.dsh-cm-code-card-inner': {
    border: '1px solid var(--dsw-alias-border-l1)',
    borderRadius: '8px',
    overflow: 'hidden',
    background: 'var(--dsw-alias-bg-layer-1)',
  },
  '.dsh-cm-code-bar': {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '4px 10px',
    borderBottom: '1px solid var(--dsw-alias-border-l1)',
    background: 'var(--dsw-alias-bg-layer-2)',
  },
  '.dsh-cm-code-lang-label': {
    flex: '1 1 auto',
    fontSize: cssSize(11),
    letterSpacing: '.04em',
    textTransform: 'uppercase',
    color: 'var(--dsw-alias-label-secondary)',
  },
  '.dsh-cm-code-copy': {
    appearance: 'none',
    border: '1px solid var(--dsw-alias-border-l2)',
    background: 'transparent',
    color: 'var(--dsw-alias-label-secondary)',
    font: 'inherit',
    fontSize: cssSize(11),
    padding: '1px 8px',
    borderRadius: '5px',
    cursor: 'pointer',
  },
  '.dsh-cm-code-copy:hover': { color: 'var(--dsw-alias-label-primary)' },
  '.dsh-cm-code-body': {
    margin: '0',
    padding: '8px 12px',
    overflow: 'auto',
    fontFamily: 'var(--dsw-font-mono, ui-monospace, monospace)',
    // 与 `.dsh-cm-code-line`(还原态源码行)逐像素一致,见那里的注释
    fontSize: '0.92em',
    lineHeight: '1.63',
  },
  // 浏览器给 `<pre>` 的默认上下外边距(实测 1em ≈ 24px)会让卡片比源码态高一截,
  // 展开/收起时下方内容就会跳 —— 必须清零。
  '.dsh-cm-code-pre': { margin: '0' },
  // 代码高亮的 token 颜色。
  // 注意:这几个变量**必须是有定义的**(实测 --dsw-alias-label-success/warning/danger
  // 在本主题里是空的,写了等于没写,颜色会回落到继承值);brand-primary 在亮色主题里
  // 就是近黑色 #0f1115,所以关键字用 state-business-primary / onboarding-accent 这类真正的彩色 token。
  '.dsh-cm-code-body .tok-keyword': { color: 'var(--dsw-alias-onboarding-accent)' },
  '.dsh-cm-code-body .tok-string': { color: 'var(--dsw-alias-state-success-primary)' },
  '.dsh-cm-code-body .tok-number, .dsh-cm-code-body .tok-type, .dsh-cm-code-body .tok-constant': { color: 'var(--dsw-alias-state-business-primary)' },
  '.dsh-cm-code-body .tok-comment': { color: 'var(--dsw-alias-label-caption)', fontStyle: 'italic' },
  '.dsh-cm-code-body .tok-operator, .dsh-cm-code-body .tok-def, .dsh-cm-code-body .tok-separator': { color: 'var(--dsw-alias-label-secondary)' },
  '.dsh-cm-code-body .tok-atom': { color: 'var(--dsw-alias-onboarding-accent)' },
  '.dsh-cm-code-body .tok-invalid': { color: 'var(--dsw-alias-state-error-primary)' },
  // 网页演示(`embed` 围栏 → 沙箱 iframe)。
  // 外框只用 padding(不用 margin):margin 不进 CM6 的行高测量,会让后面所有行的
  // 点击落点整体偏移 —— 与代码卡同一条教训。
  '.dsh-cm-embed': { padding: '6px 0' },
  '.dsh-cm-embed-bar': {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '8px',
    minHeight: cssSize(26),
    padding: '0 2px 4px',
    fontSize: cssSize(11),
    lineHeight: '1.6',
    color: 'var(--dsw-alias-label-secondary)',
    userSelect: 'none',
  },
  '.dsh-cm-embed-title': {
    minWidth: '0',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: '600',
    color: 'var(--dsw-alias-label-primary)',
  },
  '.dsh-cm-embed-actions': { display: 'inline-flex', alignItems: 'center', gap: '2px', flex: '0 0 auto' },
  '.dsh-cm-embed-btn': {
    border: 'none',
    background: 'transparent',
    color: 'var(--dsw-alias-label-secondary)',
    font: 'inherit',
    fontSize: cssSize(11),
    padding: '1px 6px',
    borderRadius: '5px',
    cursor: 'pointer',
  },
  '.dsh-cm-embed-btn:hover': { color: 'var(--dsw-alias-label-primary)' },
  '.dsh-cm-embed-holder': {
    position: 'relative',
    width: '100%',
    maxWidth: '100%',
    overflow: 'hidden',
    borderRadius: '10px',
    border: '1px solid var(--dsw-alias-border-l2)',
    background: '#fff',
  },
  '.dsh-cm-embed-frame': {
    display: 'block',
    width: '100%',
    border: '0',
    background: '#fff',
  },
  '.dsh-cm-embed-handle': {
    height: '10px',
    cursor: 'ns-resize',
    borderRadius: '0 0 8px 8px',
    background: 'transparent',
  },
  '.dsh-cm-embed-handle:hover': { background: 'var(--dsw-alias-bg-layer-2)' },
  '.dsh-cm-embed-error': {
    padding: '8px 10px',
    border: '1px dashed var(--dsw-alias-border-l2)',
    borderRadius: '8px',
    color: 'var(--dsw-alias-label-secondary)',
    fontSize: cssSize(12),
    cursor: 'text',
  },
  '.dsh-cm-math': { padding: '0 1px' },
  '.dsh-cm-math math': { fontSize: '1.02em' },
  // 块级公式(`$$ … $$` 独占整段):块级 widget —— 用 padding 不用 margin
  // (margin 不进 CM6 的行高测量,会让后面所有行的落点整体偏移)
  /* frontmatter 折叠成的一行 chip(预览模式;点一下展开成源码) */
  '.dsh-cm-meta-chip': {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '4px',
    margin: '2px 0 4px',
    padding: '1px 8px',
    fontSize: cssSize(11),
    lineHeight: '1.7',
    color: 'var(--dsw-alias-label-secondary)',
    background: 'var(--dsw-alias-bg-layer-2)',
    border: '1px solid var(--dsw-alias-border-l1)',
    borderRadius: '999px',
    cursor: 'text',
    userSelect: 'none',
  },
  '.dsh-cm-math-block': {
    display: 'block',
    padding: '6px 0',
    textAlign: 'center',
    cursor: 'text',
  },
  '.dsh-cm-math-block math': { fontSize: '1.12em' },
  '.dsh-cm-code-input': {
    display: 'block',
    width: '100%',
    boxSizing: 'border-box',
    border: 'none',
    outline: 'none',
    resize: 'none',
    overflow: 'auto',
    background: 'transparent',
    color: 'inherit',
    font: 'inherit',
    lineHeight: 'inherit',
    padding: '0',
    margin: '0',
  },
  '.dsh-cm-code-lang-input': {
    flex: '1 1 auto',
    width: '7em',
    border: 'none',
    outline: 'none',
    background: 'transparent',
    color: 'inherit',
    font: 'inherit',
    fontSize: cssSize(11),
    letterSpacing: '.04em',
    textTransform: 'uppercase',
  },
  // 表格单元格就地编辑的输入框。
  // **绝对定位铺满单元格**是刻意的:输入框一旦参与布局,它自己的边框/内边距就会把行
  // 撑高、固有宽度会把列撑开(两个都是实测踩过的),展开编辑时下方内容还会跟着挪。
  // 绝对定位后它对布局零影响 —— 不撑列、不撑行、不挪位,而且能把整格铺满(文字不再被裁)。
  '.dsh-cm-table-input': {
    position: 'absolute',
    inset: '0',
    width: '100%',
    height: '100%',
    boxSizing: 'border-box',
    minWidth: '0',
    border: '1px solid var(--dsw-alias-border-l2)',
    borderRadius: '0',
    padding: '0 9px',
    margin: '0',
    font: 'inherit',
    lineHeight: 'inherit',
    background: 'var(--dsw-alias-bg-layer-1)',
    color: 'var(--dsw-alias-label-primary)',
    outline: 'none',
    zIndex: '1',
  },
  '.dsh-cm-table-delim': { color: 'var(--dsw-alias-label-secondary)', opacity: '.45' },
  '.dsh-cm-table-head': {
    fontFamily: 'var(--dsw-font-mono, ui-monospace, monospace)',
    fontWeight: '600',
    background: 'var(--dsw-alias-bg-layer-2)',
  },
  '.dsh-cm-table-row': { fontFamily: 'var(--dsw-font-mono, ui-monospace, monospace)' },
  '.dsh-cm-bullet': { color: 'var(--dsw-alias-label-secondary)', paddingRight: '2px' },
  // **表格自己滚动**(照 Typora):列多时只有表格出横向滚动条,**正文与编辑区不被撑宽**。
  // `max-width: 100%` 是这条的全部关键 —— 少了它,宽表格会把 `.cm-content` 一起顶宽,
  // 于是整篇都得左右滚才能看完(用户实测:"分屏的时候整篇得左右滚动")。
  // `overscroll-behavior-x: contain` 让滚到表格尽头时不把滚动传给外层。
  '.dsh-cm-table-wrap': { padding: '6px 0', maxWidth: '100%', overflowX: 'auto', overscrollBehaviorX: 'contain' },
  '.dsh-cm-table': {
    borderCollapse: 'collapse',
    fontSize: '0.95em',
    // 窄表格仍**铺满编辑区**(照 Typora):以前是 `fit-content`,实测表格只有 123px 宽、
    // 而正文宽 189px —— 看起来就像"表格没占满"。宽表格则由 max-content 撑开、交给外层滚动。
    width: 'max-content',
    minWidth: '100%',
    tableLayout: 'auto',
  },
  '.dsh-cm-table th, .dsh-cm-table td': {
    // 给绝对定位的编辑输入框当定位参照(见 .dsh-cm-table-input)
    position: 'relative',
    border: '1px solid var(--dsw-alias-border-l1)',
    // 单元格里是绝对定位的输入框、正文被 widget 隐藏,所以**内容为空时高度会塌**;
    // 给一个最小高度,空行也保持正常的一行间距(用户实测:空行缩得特别小)。
    minHeight: '26px',
    height: '26px',
    padding: '6px 12px',
    textAlign: 'left',
    verticalAlign: 'top',
    minWidth: '48px',
    // 单元格自己**换行**(照 Typora):一格里塞一段长文字不该把这一列拉成几千像素宽。
    // `anywhere` 是为了让 `$C_{FB,opt}=\dfrac{\sqrt2}{\omega_{CL}R_F}$` 这类
    // 没有空格的长串也能断行。
    maxWidth: '32em',
    whiteSpace: 'normal',
    overflowWrap: 'anywhere',
  },
  '.dsh-cm-table th': {
    fontWeight: '600',
    background: 'var(--dsw-alias-bg-layer-2)',
  },
  '.dsh-cm-task': { verticalAlign: 'middle', marginRight: '6px', accentColor: 'var(--dsw-alias-brand-primary)' },
  // 图片必须**跟着正文宽度自适应**(用户实测:"渲染的图片也要跟着横向宽度自适应")。
  // `inline-flex` 的宽度是由内容(也就是图片本身)决定的,父元素再写 `max-width:100%`
  // 也只是相对自己 —— 一张 2000px 宽的图照样把正文顶宽。修法是两件一起做:
  //   ① 外壳有 `max-width:100%`(百分比相对**行/内容区**的宽度解析,这才是真正的约束);
  //   ② 图片 `max-width:100% + height:auto`(只缩不放,且保持长宽比,不变形)。
  '.dsh-cm-image': { display: 'inline-flex', flexDirection: 'column', gap: '2px', verticalAlign: 'middle', maxWidth: '100%' },
  '.dsh-cm-image img': { maxWidth: '100%', height: 'auto', maxHeight: '320px', objectFit: 'contain', borderRadius: '6px', display: 'block' },
  // 图题:alt 文本走行内 markdown 渲染(`$公式$` / 加粗 / 行内码),所以这里按
  // **行内流**排版(基线对齐 + 允许换行),并让里面的公式跟着图题字号走
  // (Temml 的 `math` 默认继承 font-size,但显式写死 1em 免得被正文的 1.02em 带偏)。
  '.dsh-cm-image-caption': {
    fontSize: cssSize(11),
    color: 'var(--dsw-alias-label-secondary)',
    display: 'inline-flex',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    gap: '0 3px',
    justifyContent: 'center',
    textAlign: 'center',
    maxWidth: '100%',
  },
  '.dsh-cm-image-caption math': { fontSize: '1em' },
  /* ---------------- 阅读态(只读精读) ----------------
   * 同一套 CM6 主题,只是把正文收成更舒适的单栏阅读宽度并居中:
   *  - 仍遵守现有宽度硬规则:`.cm-content{min-width:0;overflow-wrap:anywhere}`、
   *    `.cm-scroller{overflow-x:hidden}`、表格外壳 `max-width:100%;overflow-x:auto`
   *    全部原样继承 —— 正文不横滚,宽表格仍只滚自己;
   *  - 字号仍走 `设计px × --dsh-notes-scale + --dsh-content-font-delta`,跟随字号缩放;
   *  - 不加设置、不换主题,只调最大可读宽度 / 居中 / 行距 / 内边距;
   *  - `max-width:min(720px,100%)` 保证窄右栏(≈300px)不会溢出,宽栏则居中留白。
   */
  '&.dsh-notes-reading': {
    fontSize: 'calc(14.5px * var(--dsh-notes-scale, 1) + var(--dsh-content-font-delta, 0px))',
  },
  '&.dsh-notes-reading .cm-scroller': {
    lineHeight: '1.78',
    cursor: 'default',
  },
  '&.dsh-notes-reading .cm-content': {
    maxWidth: 'min(720px, 100%)',
    marginLeft: 'auto',
    marginRight: 'auto',
    padding: '26px clamp(14px, 5%, 32px) 40vh',
    caretColor: 'transparent',
  },
  '&.dsh-notes-reading .cm-cursor, &.dsh-notes-reading .cm-dropCursor': { display: 'none' },
  '&.dsh-notes-reading .dsh-cm-link, &.dsh-notes-reading .dsh-cm-wiki, &.dsh-notes-reading .dsh-cm-wiki-new': {
    cursor: 'pointer',
  },
  '&.dsh-notes-reading .dsh-cm-meta-chip, &.dsh-notes-reading .dsh-cm-math-block, &.dsh-notes-reading .dsh-cm-embed-error': {
    cursor: 'default',
  },
  '&.dsh-notes-reading .dsh-cm-table-wrap': { cursor: 'default' },
  '.dsh-cm-task:disabled': { opacity: '1', cursor: 'default' },
})

/** 语法着色(代码块/行内 token)。 */
const highlight = HighlightStyle.define([
  { tag: tag.heading, fontWeight: '700' },
  { tag: tag.strong, fontWeight: '700' },
  { tag: tag.emphasis, fontStyle: 'italic' },
  { tag: tag.link, color: 'var(--dsw-alias-brand-primary)' },
  { tag: tag.monospace, fontFamily: 'var(--dsw-font-mono, ui-monospace, monospace)' },
  { tag: tag.comment, color: 'var(--dsw-alias-label-secondary)' },
  { tag: tag.keyword, color: 'var(--dsw-alias-brand-primary)' },
  { tag: tag.string, color: 'var(--dsw-alias-state-success-primary)' },
  { tag: tag.number, color: 'var(--dsw-alias-state-warn-primary)' },
])

/** 编辑器句柄。 */
export interface EditorHandle {
  view: EditorView
  /**
   * 把**磁盘内容**装进编辑器(外部改动静默重载 / 冲突重载 / 撤销外部改动 / id 写回)。
   *
   * 与"整篇替换"的区别是两件事一起做:**只把真正变了的那一段**交出去(未改动的行仍留在
   * CM6 的高度图里),再按**文档位置**把视口放回原处 —— 见 `editor/diff.ts` 的说明。
   */
  replaceFromDisk: (text: string) => void
  focus: () => void
  destroy: () => void
  getDoc: () => string
  /** 把光标放到某一行并滚到可视区顶部(大纲跳转用)。 */
  scrollToLine: (line: number) => void
  /** 按大纲把某个章节搬到另一个标题前/后(纯文本级搬移,见 lib/section.js)。 */
  moveSection: (fromLine: number, toLine: number, mode: 'before' | 'after') => boolean
}

/** 创建编辑器/编辑器状态的配置。 */
export interface EditorOptions {
  /** 挂载宿主(仅 createEditor 需要;单测 createEditorState 不需要 DOM)。 */
  parent?: HTMLElement
  doc: string
  documentPath: string | null
  onChange: () => void
  onSave: () => void
  onSelection?: (line: number) => void
  /** 粘贴/拖入图片时回调(外壳负责上传到资产目录并插入链接)。 */
  onImageFile?: (file: File) => void
  /** 点击 `[[双链]]` 时回调(外壳决定打开还是新建)。 */
  onWikiLink?: (title: string) => void
  /** 当前工作区已知的笔记标题(双链能不能对上)。 */
  getKnownTitles?: () => Set<string>
  /**
   * 这个编辑器的三态模式(阅读/预览/源码)。**按编辑器传入**:分屏时左右两栏各自独立;
   * 切模式仍然靠**重建编辑器**(装饰插件与块级 StateField 都在扩展里,建好就定了)。
   */
  mode?: EditorMode
  /**
   * 旧的两态参数(仅在没有 `mode` 时作为回退;新代码传 `mode`)。
   * @deprecated use `mode`
   */
  sourceMode?: boolean
  /**
   * widget 里的文案(代码卡复制按钮、元数据 chip、公式块提示)。
   *
   * widget 是命令式 DOM,拿不到 React 的 `t` —— 由外壳按当前语言算一份传进来
   * (见 `table.ts` 的 `WidgetStrings`);不传就用英文兜底。
   */
  strings?: WidgetStrings
  /**
   * 网页演示(`embed` 围栏)的宿主上下文:会话 id 与**这篇笔记所属的工作区**。
   *
   * 必须由外壳传:`sessionId` 决定执行世界,`workspaceKey` 决定服务端用哪个工作区根做
   * 边界校验(笔记面板可以切到已登记的其他工作区,不能拿会话 cwd 兜底)。
   * 不给 = 不处理 `embed` 围栏(行为与没有这个功能时完全一致)。
   */
  sessionId?: string
  workspaceKey?: string | null
}

/**
 * 构建编辑器的 `EditorState`(不含 DOM)。
 *
 * 拆出来是为了让"阅读态真正挡得住用户编辑事务"能在 Node 里用**真实的生产扩展**
 * 做可执行测试(`test/reading-state.test.mjs` 用 esbuild 打包后直接调用);`createEditor`
 * 仍然走同一条装配,不是测试专用副本。
 * @param options - 见 {@link EditorOptions}。
 * @returns 编辑器状态。
 */
export function createEditorState(options: EditorOptions): EditorState {
  // 三态:显式 `mode` 优先;旧调用方只给 `sourceMode` 时按旧两态映射;都没有跟模块级回退。
  const mode: EditorMode =
    options.mode !== undefined
      ? normalizeEditorMode(options.mode)
      : options.sourceMode !== undefined
        ? modeFromSourceMode(options.sourceMode)
        : isSourceMode()
          ? 'source'
          : 'preview'
  const sourceMode = mode === 'source'
  const reading = isReadingMode(mode)
  const embedContext =
    options.sessionId === undefined || options.sessionId === ''
      ? undefined
      : {
          sessionId: options.sessionId,
          workspaceKey: options.workspaceKey ?? null,
          documentPath: options.documentPath,
        }
  const previewExtension = livePreview(options.documentPath, options.getKnownTitles, sourceMode, options.strings?.chipExpand, reading)
  const blocksExtension = tableBlocks(sourceMode, options.strings, options.getKnownTitles, embedContext, reading)
  const listener = EditorView.updateListener.of((update) => {
    if (update.docChanged) options.onChange()
    if (update.selectionSet && options.onSelection !== undefined) {
      options.onSelection(update.state.doc.lineAt(update.state.selection.main.head).number)
    }
  })

  if (reading) {
    // 阅读态:同一份文档、同一套预览装饰/块级 widget,但
    //  1. `EditorState.readOnly` → CM6 内置输入/粘贴/拖放直接拒绝,搜索面板自动隐藏替换;
    //  2. `EditorView.editable(false)` → contentDOM 的 contenteditable=false(不是可写编辑器);
    //  3. `transactionFilter` → 任何无外部标注的改文档事务一律丢弃(兜住命令/widget/直接 dispatch);
    //  4. 不装 history / closeBrackets / autocompletion / 编辑类 keymap → 根本没有那些入口;
    //  5. 只保留搜索(Ctrl/Cmd+F 与 find next/prev)、保存已有未落盘编辑、wiki/外链点击。
    return EditorState.create({
      doc: options.doc,
      extensions: [
        drawSelection(),
        EditorView.lineWrapping,
        markdown({ base: markdownLanguage, addKeymap: false, extensions: [markdownSyntaxConfig()] }),
        syntaxHighlighting(highlight),
        search({ top: true }),
        previewExtension,
        blocksExtension,
        theme,
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        EditorView.editorAttributes.of({ class: 'dsh-notes-reading' }),
        // contenteditable=false 的 div 默认 tabIndex=-1,点击不聚焦 → Mod-f/大纲跳转/键盘滚动
        // (以及未来任何需要焦点的只读快捷键)收不到 keydown。显式给 tabindex=0:
        // 仍不可写,但可聚焦;CM6 同时会按 readOnly 写 aria-readonly="true"。
        EditorView.contentAttributes.of({ tabindex: '0' }),
        EditorState.transactionFilter.of((transaction) =>
          allowEditorTransaction(true, transaction.docChanged, transaction.annotation(externalSync) === true) ? transaction : [],
        ),
        // 只保留"点击链接跳转":wiki 链接 + 阅读态的外部 http(s)/mailto 链接。
        // (粘贴/拖入图片的上传回调**不注册**:阅读态连资产写入都不触发。)
        EditorView.domEventHandlers({
          mousedown: (event, view) => handleLinkMousedown(event, view, options.onWikiLink, true),
        }),
        keymap.of([
          { key: 'Mod-s', preventDefault: true, run: () => (options.onSave(), true) },
          { key: 'Mod-f', preventDefault: true, run: openSearchPanel },
          // searchKeymap 里全是查找/选择(不改文档);replace 由 readOnly 的 SearchPanel 隐藏。
          ...searchKeymap,
        ]),
        listener,
      ],
    })
  }

  return EditorState.create({
    doc: options.doc,
    extensions: [
      history(),
      drawSelection(),
      dropCursor(),
      rectangularSelection(),
      highlightActiveLine(),
      highlightActiveLineGutter(),
      EditorView.lineWrapping,
      // 自动配对 `*`/`_`/`[`/`(` 等;配合 markdown 的续写命令
      closeBrackets(),
      // `[[` 补全笔记名:光标前是 `[[xxx` 时就列出现有标题,选中补 `标题]]`
      autocompletion({
        override: [
          (context: CompletionContext): CompletionResult | null => {
            const before = context.matchBefore(/\[\[[^\]\n]{0,200}$/)
            if (before === null) return null
            const titles = Array.from(options.getKnownTitles?.() ?? [])
            if (titles.length === 0) return null
            return {
              from: before.from + 2,
              options: titles.map((title) => ({
                label: title,
                // closeBrackets 已经在光标后面自动插了 `]]`,直接 insert `${title}]]`
                // 会多出两个 `]`(用户实测 `[[未命名]]]`)。这里把紧跟其后的 `]]` 一起吃
                // 进替换范围,结果恒为 `[[标题]]`。
                apply: (view: EditorView, _completion: unknown, from: number, to: number) => {
                  const tail = view.state.sliceDoc(to, Math.min(view.state.doc.length, to + 2))
                  const eat = tail === ']]' ? 2 : 0
                  view.dispatch({
                    changes: { from, to: to + eat, insert: `${title}]]` },
                    selection: { anchor: from + title.length + 2 },
                  })
                },
              })),
              validFor: /^[^\]\n]*$/,
            }
          },
        ],
        activateOnTyping: true,
      }),
      markdown({ base: markdownLanguage, addKeymap: false, extensions: [markdownSyntaxConfig()] }),
      syntaxHighlighting(highlight),
      search({ top: true }),
      previewExtension,
      // 块级装饰必须来自 StateField(CM6 禁止插件提供跨行替换):真表格 + 单元格交互。
      // knownTitles 一并转发 —— 单元格里的 `[[双链]]` 要与正文用**同一份**标题表,
      // 否则同一篇笔记在正文里是蓝色、在表格里却是"不存在"的样式。
      // `embed` 上下文决定 `embed` 围栏能不能变成网页演示(没有会话就不处理)。
      blocksExtension,
      // 点**内容区之外**的空白(下方留白 / 右侧留白)→ 光标落文末并聚焦(Obsidian 手感)。
      //
      // 教训一:内容区**之内**的落点判定一律交回 CM6 自己 —— 曾经在这里推算 y 再
      // posAtCoords,在行高不一致处(标题/代码块/空行)把光标丢到相邻行,全局复现。
      // 教训二:`EditorView.domEventHandlers` 与 CM6 内置 mousedown 一样只挂在
      // **contentDOM** 上(见 @codemirror/view 里 `let dom = this.view.contentDOM`),
      // 所以挂在这里的"内容区之外"分支永远收不到事件 —— 那段是死代码。
      // 真正处理空白点击的监听改挂在 `view.dom` 上,见 createEditor 里的 onEditorMousedown。
      theme,
      // 图片:粘贴或拖入 → 交给外壳上传(见 NotesPane)
      EditorView.domEventHandlers({
        paste: (event) => {
          const files = Array.from(event.clipboardData?.files ?? []).filter((file) => file.type.startsWith('image/'))
          if (files.length === 0) return false
          event.preventDefault()
          for (const file of files) options.onImageFile?.(file)
          return true
        },
        drop: (event) => {
          const files = Array.from(event.dataTransfer?.files ?? []).filter((file) => file.type.startsWith('image/'))
          if (files.length === 0) return false
          event.preventDefault()
          for (const file of files) options.onImageFile?.(file)
          return true
        },
        mousedown: (event, view) => handleLinkMousedown(event, view, options.onWikiLink, false),
      }),
      keymap.of([
        // 补全弹层开着时,Tab 就是"选中它"(CM6 默认只绑 Enter;放到最前面才不会被
        // 表格单元格跳转 / 列表缩进这些 Tab 抢走)
        { key: 'Tab', run: acceptCompletion },
        // 保存 / 搜索
        { key: 'Mod-s', preventDefault: true, run: () => (options.onSave(), true) },
        { key: 'Mod-f', preventDefault: true, run: openSearchPanel },
        // markdown 续写:Enter 续列表/引用、空项退出;Backspace 删标记(官方实现)
        // 空行里的 ``` 回车 → 自动补收尾围栏(必须在 markdown 续行命令之前)
        { key: 'Enter', run: insertFence },
        { key: 'Enter', run: insertNewlineContinueMarkup },
        { key: 'Shift-Enter', run: insertNewlineContinueMarkup },
        { key: 'Backspace', run: deleteMarkupBackward },
        // 行内/行首快捷键:对齐 Typora / Obsidian 的习惯
        { key: 'Mod-b', preventDefault: true, run: (view) => (wrapSelection(view, '**'), true) },
        { key: 'Mod-i', preventDefault: true, run: (view) => (wrapSelection(view, '*'), true) },
        { key: 'Mod-e', preventDefault: true, run: (view) => (wrapSelection(view, '`'), true) },
        { key: 'Mod-Shift-h', preventDefault: true, run: (view) => (wrapSelection(view, '=='), true) },
        { key: 'Mod-1', preventDefault: true, run: (view) => (setHeading(view, 1), true) },
        { key: 'Mod-2', preventDefault: true, run: (view) => (setHeading(view, 2), true) },
        { key: 'Mod-3', preventDefault: true, run: (view) => (setHeading(view, 3), true) },
        { key: 'Mod-4', preventDefault: true, run: (view) => (setHeading(view, 4), true) },
        { key: 'Mod-5', preventDefault: true, run: (view) => (setHeading(view, 5), true) },
        { key: 'Mod-6', preventDefault: true, run: (view) => (setHeading(view, 6), true) },
        { key: 'Mod-0', preventDefault: true, run: (view) => (setHeading(view, 0), true) },
        // 表格内 Tab = 跳单元格(末格追加一行);不在表格里才走缩进
        { key: 'Tab', preventDefault: true, run: (view) => tableTab(view, false) },
        { key: 'Shift-Tab', preventDefault: true, run: (view) => tableTab(view, true) },
        { key: 'Tab', preventDefault: true, run: indentMore },
        { key: 'Shift-Tab', preventDefault: true, run: indentLess },
        ...closeBracketsKeymap,
        ...completionKeymap,
        ...searchKeymap,
        ...markdownKeymap,
        indentWithTab,
        ...defaultKeymap,
        ...historyKeymap,
      ]),
      listener,
    ],
  })
}

/**
 * 点击命中链接(wiki / 外部)的统一判定。
 *
 * wiki 链接在预览里也保留(与旧行为一致);外部链接的点击只在 `reading=true` 时启用,
 * 不改预览/源码里点进链接文字是"落光标"的既有手感。命中判定都要求指针落在字形边界内
 * (`posAtCoords` 会把行右侧空白夹到行末,不复核会"点旁边也跳")。
 * @param event - mousedown。
 * @param view - 编辑器视图。
 * @param onWikiLink - wiki 链接回调(没有就不处理 wiki)。
 * @param reading - 是否阅读态(允许点外部链接)。
 * @returns 是否消费了这次点击。
 */
function handleLinkMousedown(
  event: MouseEvent,
  view: EditorView,
  onWikiLink: ((title: string) => void) | undefined,
  reading: boolean,
): boolean {
  const position = view.posAtCoords({ x: event.clientX, y: event.clientY })
  if (position === null) return false
  const line = view.state.doc.lineAt(position)
  const offset = position - line.from
  if (onWikiLink !== undefined) {
    const re = /\[\[([^\]\n|]{1,200})(\|[^\]\n]{0,200})?\]\]/g
    let match: RegExpExecArray | null
    while ((match = re.exec(line.text)) !== null) {
      if (offset < match.index || offset > match.index + match[0].length) continue
      try {
        const start = view.coordsAtPos(line.from + match.index)
        const end = view.coordsAtPos(line.from + match.index + match[0].length)
        if (event.clientX < start.left - 2 || event.clientX > end.right + 2) continue
        if (event.clientY < start.top - 4 || event.clientY > end.bottom + 4) continue
      } catch {
        continue
      }
      event.preventDefault()
      onWikiLink(match[1].trim())
      return true
    }
  }
  if (!reading) return false
  // 阅读态的外部链接:只认显式 http(s)/mailto,新标签打开(noopener/noreferrer)。
  const re = /\[([^\]\n]{1,300})\]\((https?:\/\/[^)\s]+|mailto:[^)\s]+)(?:\s+"[^"]*")?\)/g
  let match: RegExpExecArray | null
  while ((match = re.exec(line.text)) !== null) {
    if (offset < match.index || offset > match.index + match[0].length) continue
    try {
      const start = view.coordsAtPos(line.from + match.index)
      const end = view.coordsAtPos(line.from + match.index + match[0].length)
      if (event.clientX < start.left - 2 || event.clientX > end.right + 2) continue
      if (event.clientY < start.top - 4 || event.clientY > end.bottom + 4) continue
    } catch {
      continue
    }
    event.preventDefault()
    window.open(match[2], '_blank', 'noopener,noreferrer')
    return true
  }
  return false
}

/** 创建编辑器(挂到 DOM,返回句柄)。 */
export function createEditor(options: EditorOptions & { parent: HTMLElement }): EditorHandle {
  const state = createEditorState(options)
  const view = new EditorView({ state, parent: options.parent })

  /**
   * 内容区**之外**的空白点击(右侧留白 / 编辑器上下边缘)→ 落光标 + 聚焦。
   *
   * 为什么必须自己挂:`EditorView.domEventHandlers` 和 CM6 内置的 mousedown 都只注册在
   * contentDOM 上,点在 `.cm-scroller` 空白处时 CM6 什么也不做,而 contenteditable 会因
   * 为点到了不可编辑区域而**失焦** —— 用户看到的就是"光标被取消掉"。
   *
   * 只处理内容区之外的左键:内容区内的点击一律交回 CM6(它自己的映射才是权威);
   * 滚动条上放行,否则拖滚动条会变成移动光标。
   */
  const onEditorMousedown = (event: MouseEvent): void => {
    if (event.button !== 0) return
    const target = event.target as HTMLElement | null
    if (target === null) return
    // 目标已经被重绘掉的情况:点 widget(代码卡片/表格)时,它的 mousedown 处理器会
    // 立刻 dispatch → widget 换成源码 → 当前节点**脱离文档**,于是后面
    // `closest('.cm-content')` 会返回 null,把 widget 点击误判成"内容区之外"。
    // 必须先用 contains 判活,否则会把光标从代码块里踢出去。
    if (!view.dom.contains(target)) return
    if (view.contentDOM.contains(target)) {
      // 点在正文里由 CM6 自己定位 —— 但它按"它认为的行布局"换算坐标,行高不一致时会
      // 漂**一行**(用户实测:鼠标在 `端到端` 这一行,光标落到下一行)。
      // 这里做一次**同步**纠正:用 elementFromPoint 命中的真实 `.cm-line` 复核,
      // 行号不一致就用那一行的垂直中点重算。同步(不是下一帧)是为了不干扰随后的拖选;
      // Shift 加选、右键、双击这些一概不插手。
      if (event.button === 0 && !event.shiftKey && event.detail === 1) {
        const precise = hitTestPosition(view, event.clientX, event.clientY)
        if (precise !== null && precise !== view.state.selection.main.head) {
          // 兜底:这里抛错会让 mousedown 处理中断,而且**焦点不会回到编辑器** ——
          // 表现就是"点哪儿都不落光标、打字没反应"(只能重开笔记才恢复)。
          try {
            view.dispatch({ selection: { anchor: precise } })
          } catch (error) {
            // eslint-disable-next-line no-console
            console.error('[dsh-notes] 点击定位修正失败(已忽略):', error)
          }
        }
      }
      return
    }
    const box = view.scrollDOM.getBoundingClientRect()
    const barX = view.scrollDOM.offsetWidth - view.scrollDOM.clientWidth
    const barY = view.scrollDOM.offsetHeight - view.scrollDOM.clientHeight
    if (barX > 0 && event.clientX >= box.right - barX - 1) return
    if (barY > 0 && event.clientY >= box.bottom - barY - 1) return
    const position = view.posAtCoords({ x: event.clientX, y: event.clientY }, false) ?? view.state.doc.length
    event.preventDefault()
    try {
      view.dispatch({ selection: { anchor: fixDrift(view, event, position) } })
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('[dsh-notes] 空白处落光标失败(已忽略):', error)
    }
    // 焦点无论如何都要还给编辑器 —— 上面一旦抛错,不还焦点就是"打字没反应"。
    view.focus()
  }

  /**
   * **逐字符命中**:完全绕开 `posAtCoords`。
   *
   * 为什么不用它:它按 CM6 的行盒模型换算,而我们的装饰(`[[ ]]`、标题折叠、元数据 chip、
   * 表格块)会改变真实行高,于是出现一个**约 0.7 行**的系统偏差(用户实测:鼠标在
   * `端到端` 这一行,光标落到相邻行)。
   *
   * 现在分两层:
   *   1. **浏览器自己的文本命中**(`caretRangeFromPoint` / `caretPositionFromPoint` →
   *      `posAtDOM`):软换行、内联 widget、双向文本都由它按真实字形算,最准;
   *   2. **兜底**:`click-hit.ts` 的"先按真实视觉行夹出位置区间,再在区间内按 x 二分"。
   *      **不能**用"不在同一视觉行 ⇒ 点在更前面"这种判据 —— 折行的行里那样会一路塌回
   *      行首(用户实测:"从别处粘进来的长段落,不管鼠标怎么点,光标一直在行的前面")。
   * 两层都不依赖 CM6 的行盒模型,行高/装饰/缩放都不影响。
   * @param view - 编辑器。
   * @param x - 鼠标 x(视口坐标)。
   * @param y - 鼠标 y(视口坐标)。
   * @returns 文档位置;拿不到(点不在文本行上)返回 null。
   */
  function hitTestPosition(view: EditorView, x: number, y: number): number | null {
    const domLine = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest?.('.cm-line') ?? null
    if (domLine === null) return null
    let start: number
    try {
      start = view.posAtDOM(domLine, 0)
    } catch {
      return null
    }
    const line = view.state.doc.lineAt(start)
    if (line.from === line.to) return line.from
    const native = nativePosition(view, x, y)
    if (native !== null && native >= line.from && native <= line.to) return native
    const bands = lineBands(domLine)
    if (bands.length === 0) return null
    return hitInLine({
      from: line.from,
      to: line.to,
      bands,
      x,
      y,
      topAt: (pos) => view.coordsAtPos(pos)?.top ?? null,
      leftAt: (pos) => view.coordsAtPos(pos)?.left ?? null,
    })
  }

  /** 一条 DOM 行的各**视觉行**(软换行后一条 `\n` 行会有好几条)。 */
  function lineBands(domLine: HTMLElement): VerticalBand[] {
    try {
      const range = document.createRange()
      range.selectNodeContents(domLine)
      return bandsFromRects([...range.getClientRects()])
    } catch {
      return []
    }
  }

  /** 浏览器自身的文本命中(老浏览器/异常时返回 null,由兜底接住)。 */
  function nativePosition(view: EditorView, x: number, y: number): number | null {
    const target = document as Document & {
      caretRangeFromPoint?: (x: number, y: number) => Range | null
      caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null
    }
    try {
      if (typeof target.caretRangeFromPoint === 'function') {
        const range = target.caretRangeFromPoint(x, y)
        if (range !== null) return view.posAtDOM(range.startContainer, range.startOffset)
      }
      if (typeof target.caretPositionFromPoint === 'function') {
        const position = target.caretPositionFromPoint(x, y)
        if (position !== null) return view.posAtDOM(position.offsetNode, position.offset)
      }
    } catch {
      return null
    }
    return null
  }

  /**
   * 坐标解出来的行如果和**真实命中的 DOM 行**不是同一行,就用那一行的中点重算一次。
   *
   * 用户实测:点在 `[[链接]]` 那一行,光标却落在相邻行(偏一点)。行高不一致(装饰/标题/
   * 空行)时 `posAtCoords` 会漂;DOM 里的 `.cm-line` 才是"鼠标下面真正的那一行",拿它的
   * 垂直中点再解一次,行就不会漂,横向列位仍由 clientX 决定。
   * @param view - 编辑器。
   * @param event - 鼠标事件。
   * @param fallback - 原来的解。
   * @returns 修正后的文档位置。
   */
  function fixDrift(view: EditorView, event: MouseEvent, fallback: number): number {
    const domLine = (document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null)?.closest?.('.cm-line')
    if (domLine === null || domLine === undefined) return fallback
    let start: number
    try {
      start = view.posAtDOM(domLine, 0)
    } catch {
      return fallback
    }
    const target = view.state.doc.lineAt(start).number
    if (view.state.doc.lineAt(fallback).number === target) return fallback
    const rect = domLine.getBoundingClientRect()
    const fixed = view.posAtCoords({ x: event.clientX, y: rect.top + rect.height / 2 })
    return fixed ?? fallback
  }
  view.dom.addEventListener('mousedown', onEditorMousedown)

  // 验证/自动化用:把 EditorView 挂在宿主元素上(不污染 window,随元素一起回收)。
  // 有了它才能在浏览器里直接核对"点击坐标 → 落点行"的映射,不用靠反复点击试探。
  ;(options.parent as HTMLElement & { __dshView?: EditorView }).__dshView = view

  return {
    view,
    replaceFromDisk: (text: string) => {
      const before = view.state
      const change = minimalChange(before.doc.toString(), text)
      // 内容没变(含"只有 CRLF/LF 不同")→ 一次事务都别发:版本号由调用方自己对齐
      if (change === null) return
      const spec = { from: change.from, to: change.to, insert: change.insert }
      // 视口快照 = 文档位置 + 行内像素偏移。CM6 明确要求:快照只对"创建它的那份文档"成立,
      // 换了文档要自己 map(`StateEffect.map(changeSet)`)—— 这样"同一段内容"会回到原来的位置,
      // 上方插入内容时自动补偿;改动在视口下方时映射后位置不变,视口纹丝不动。
      const snapshot = view.scrollSnapshot()
      const changeSet = before.changes(spec)

      // 整篇重写(原样保留的部分不足 10%)时位置映射会塌到插入段开头,映射这条路就废了 ——
      // 换一条兜底:按**行号** + 行内像素偏移,至少停在原来那一段附近而不是回到顶部。
      const scroller = view.scrollDOM
      const scrollTop = scroller.scrollTop
      const block = view.lineBlockAtHeight(scrollTop)
      const anchorLine = before.doc.lineAt(block.from).number
      const offset = Math.max(0, scrollTop - block.top)
      const head = Math.max(0, Math.min(before.selection.main.head, before.doc.length))

      if (isMostlyRewritten(change, before.doc.length)) {
        view.dispatch({
          changes: spec,
          selection: { anchor: Math.min(head, view.state.doc.length) },
          effects: EditorView.scrollIntoView(
            view.state.doc.line(Math.max(1, Math.min(view.state.doc.lines, anchorLine))).from,
            { y: 'start', yMargin: -offset },
          ),
          // 外部/磁盘写入:阅读态的 transactionFilter 只放行带这个标注的文档改动。
          annotations: externalSync.of(true),
        })
        return
      }

      // 非整篇重写:选区交给 CM6 自己按同一处改动映射(它比"写回旧偏移"准)
      const mapped = snapshot.map(changeSet)
      view.dispatch({ changes: spec, effects: mapped === undefined ? [] : [mapped], annotations: externalSync.of(true) })
    },
    focus: () => view.focus(),
    destroy: () => {
      view.dom.removeEventListener('mousedown', onEditorMousedown)
      view.destroy()
    },
    getDoc: () => view.state.doc.toString(),
    moveSection: (fromLine: number, toLine: number, mode: 'before' | 'after') => {
      // 章节搬移是用户编辑;阅读态不做(即便被别处调用也不改文档/不置 dirty)。
      if (state.readOnly) return false
      const result = moveSectionText(view.state.doc.toString(), fromLine, toLine, mode)
      if (result === null) return false
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: result.text } })
      view.dispatch({
        selection: { anchor: view.state.doc.line(Math.max(1, Math.min(view.state.doc.lines, result.line))).from },
        effects: EditorView.scrollIntoView(view.state.doc.line(Math.max(1, Math.min(view.state.doc.lines, result.line))).from, {
          y: 'start',
          yMargin: 56,
        }),
      })
      view.focus()
      return true
    },
    scrollToLine: (line: number) => {
      const total = view.state.doc.lines
      const target = Math.max(1, Math.min(total, line))
      const position = view.state.doc.line(target).from
      view.dispatch({
        selection: { anchor: position },
        effects: EditorView.scrollIntoView(position, { y: 'start', yMargin: 56 }),
      })
      view.focus()
    },
  }
}

/** 把选中行设成 N 级标题(`0` = 取消标题);与 Typora 的 Ctrl+1..6 / Ctrl+0 一致。 */
export function setHeading(view: EditorView, level: number): void {
  const { state } = view
  const changes: Array<{ from: number; to: number; insert: string }> = []
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number
    const last = state.doc.lineAt(range.to).number
    for (let number = first; number <= last; number += 1) {
      const line = state.doc.line(number)
      const stripped = line.text.replace(/^\s*#{1,6}\s+/, '')
      const prefix = level === 0 ? '' : `${'#'.repeat(Math.max(1, Math.min(6, level)))} `
      changes.push({ from: line.from, to: line.to, insert: prefix + stripped })
    }
  }
  view.dispatch({ changes })
  view.focus()
}

/** 在选区两侧包一层标记(`**粗体**` 之类)。 */
export function wrapSelection(view: EditorView, before: string, after = before): void {
  // 选区的构造见 editor/selection.ts:**必须是** EditorSelection.range(真 SelectionRange)。
  // 早先这里返回 `{ anchor, head }` 普通对象,会把 state.selection 弄坏 —— 之后每一次
  // 需要映射选区的编辑事务都抛 TypeError("设一次格式就卡死,只能切走笔记再切回")。
  view.dispatch(wrapSelectionSpec(view.state, EditorSelection.range, before, after))
  view.focus()
}

/** 给当前行(或选中行)加前缀(`# `、`- `、`> ` 等);已有同样前缀则去掉。 */
export function toggleLinePrefix(view: EditorView, prefix: string): void {
  const { state } = view
  const lines: Array<{ from: number; text: string }> = []
  for (const range of state.selection.ranges) {
    const start = state.doc.lineAt(range.from).number
    const end = state.doc.lineAt(range.to).number
    for (let number = start; number <= end; number += 1) {
      const line = state.doc.line(number)
      lines.push({ from: line.from, text: line.text })
    }
  }
  const allHave = lines.every((line) => line.text.startsWith(prefix))
  const changes = lines.map((line) =>
    allHave
      ? { from: line.from, to: line.from + prefix.length, insert: '' }
      : { from: line.from, to: line.from, insert: prefix },
  )
  view.dispatch({ changes })
  view.focus()
}

/* ------------------------------------------------------------------ *
 * 工具栏命令(P5:对齐 obsidian-editing-toolbar 的命令集)
 *
 * 约定(与上面的 wrapSelection/toggleLinePrefix 一致):
 *   - 有选区 → 对选区生效;空选区 → 插入标记/占位符并把光标停在"该打字的地方";
 *   - 每个命令自己 `view.focus()` —— 工具栏是 DOM 按钮,点一下会抢走编辑器焦点,
 *     不还回去的话用户点完按钮敲键盘就是在跟按钮较劲。
 * ------------------------------------------------------------------ */

/**
 * 插入一个**自成一段**的块(围栏 / 表格 / 分隔线…)。
 *
 * 为什么不直接在光标处拼字符串:块级语法必须独占行,光标在行中间时直接插入会把
 * 原来那一行劈成两半(`abc|def` 插表格 → `abc|  |  |…|def`),产出的 markdown 是坏的。
 * 所以按光标前后是否还有文字,各自补一个换行。
 *
 * @param block - 块正文本身(不含补出来的换行)。
 * @param caretFromStart - 插入后光标相对 `block` 起点的偏移。
 */
function insertBlockAt(view: EditorView, block: string, caretFromStart: number): void {
  // 规划部分在 editor/blocks.ts(纯函数,有单测):块级构造必须前后留空行,否则会被
  // 并进上一段 —— 表格后面紧跟 `---` 会被解析成 SetextHeading2,整张表消失。
  const plan = planBlockInsert(view.state.doc, view.state.selection.main, block, caretFromStart)
  view.dispatch({
    changes: { from: plan.from, to: plan.to, insert: plan.insert },
    selection: { anchor: plan.caret },
  })
  view.focus()
}

/** 撤销(`@codemirror/commands` 的 undo + 把焦点还给编辑器)。 */
export function historyUndo(view: EditorView): void {
  undo(view)
  view.focus()
}

/** 重做。 */
export function historyRedo(view: EditorView): void {
  redo(view)
  view.focus()
}

/** 增加 / 减少缩进(表格内 Tab 走 tableTab,这里只负责行首缩进)。 */
export function toggleIndent(view: EditorView, out: boolean): void {
  if (out) indentLess(view)
  else indentMore(view)
  view.focus()
}

/** 代码块:无语言围栏;有选区就整段搬进围栏,空选区光标停在第 2 行。 */
export function insertCodeFence(view: EditorView): void {
  const range = view.state.selection.main
  const selected = view.state.sliceDoc(range.from, range.to)
  insertBlockAt(view, '```\n' + selected + '\n```', 4)
}

/**
 * 网页演示:插入一个空的 `embed` 围栏,光标落在路径行。
 *
 * 模板故意**不带占位路径**:一插进来光标就在围栏里,按既有规则显示的是源码;
 * 填好路径、把光标移开,块级 StateField 才会把它换成 iframe。写个假路径反而先弹错误卡。
 */
export function insertEmbedSnippet(view: EditorView): void {
  insertBlockAt(view, '```embed\n\n```', '```embed\n'.length)
}

/** 分隔线:独占一行;插入后光标落到下一行开头,可以接着写。 */
export function insertHorizontalRule(view: EditorView): void {
  insertBlockAt(view, '---\n', 4)
}

/** 链接:`[文字](url)`;URL 为空时光标停在括号里(`[](|)`),直接粘地址。 */
export function insertLink(view: EditorView, label: string, url: string): void {
  const range = view.state.selection.main
  const text = label.length > 0 ? label : view.state.sliceDoc(range.from, range.to)
  const snippet = `[${text}](${url})`
  view.dispatch({
    changes: { from: range.from, to: range.to, insert: snippet },
    selection: { anchor: range.from + (url.length === 0 ? snippet.length - 1 : snippet.length) },
  })
  view.focus()
}

/**
 * 表格:`rows` 含表头一行(与选择器上"几行"的直觉一致),`cols` 为列数。
 * 表头/分隔行是必须的 —— 少了 `| --- |` 就不是表格,而是一堆竖线。
 */
export function insertTable(view: EditorView, rows: number, cols: number): void {
  const r = Math.max(1, Math.min(12, Math.round(rows)))
  const c = Math.max(1, Math.min(12, Math.round(cols)))
  const line = (cells: string[]): string => `| ${cells.join(' | ')} |`
  const blank = line(Array.from({ length: c }, () => ''))
  const body: string[] = [line(Array.from({ length: c }, () => '---'))]
  for (let index = 1; index < r; index += 1) body.push(blank)
  // 光标落在**第一个表头单元格**里,`| ` 之后就是内容起点
  insertBlockAt(view, [blank, ...body].join('\n'), 2)
}

/** 公式:行内 `$…$` / 块级 `$$…$$`;TeX 为空时插入空壳并把光标放进去。 */
export function insertMath(view: EditorView, tex: string, block: boolean): void {
  if (block) {
    insertBlockAt(view, `$$\n${tex}\n$$`, 3)
    return
  }
  const range = view.state.selection.main
  const source = tex.length > 0 ? tex : view.state.sliceDoc(range.from, range.to)
  const snippet = `$${source}$`
  view.dispatch({
    changes: { from: range.from, to: range.to, insert: snippet },
    selection: { anchor: range.from + (source.length === 0 ? 1 : snippet.length) },
  })
  view.focus()
}

/** 双链:`[[标题]]`;有选区就包住选区,空选区光标停在 `[[` 之后。 */
export function insertWikiLinkSnippet(view: EditorView): void {
  const range = view.state.selection.main
  const selected = view.state.sliceDoc(range.from, range.to)
  const snippet = `[[${selected}]]`
  view.dispatch({
    changes: { from: range.from, to: range.to, insert: snippet },
    selection: { anchor: range.from + (selected.length === 0 ? 2 : snippet.length) },
  })
  view.focus()
}
