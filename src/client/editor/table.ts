/**
 * 块级装饰:把 markdown 表格渲染成**真 `<table>`**,并支持单元格交互。
 *
 * 为什么必须放这里(StateField)而不是 ViewPlugin:
 * CM6 明确禁止**插件**提供跨行替换 —— "Decorations that replace line breaks may not be
 * specified via plugins"(我实测撞过,报错就是这个)。跨行块级装饰必须由 StateField 提供,
 * 且要用 `Decoration.replace({ block: true })`。
 *
 * 表格模型解析(`parseTable`)是纯函数,带单测(见 test/table.test.mjs)。
 */

import { EditorState, RangeSet, StateField, type Extension } from '@codemirror/state'
import { HighlightStyle, syntaxTree, ensureSyntaxTree, syntaxHighlighting } from '@codemirror/language'
import { Decoration, EditorView, WidgetType, keymap, type DecorationSet } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'

import { isSourceMode } from './mode'
import { renderCell } from './cell-render'
import { parseInlineMarkdown } from './inline-parse'
import { isDelimiterRow, parseTable, type TableModel } from './table-model'
import { frontmatterEndOf } from './frontmatter'
import {
  DEFAULT_EMBED_HEIGHT,
  clampEmbedHeight,
  embedSrc,
  isEmbedFence,
  planEmbed,
  withReloadNonce,
  type EmbedContext,
  type EmbedProblem,
} from './embed-model'
import { embedHeights } from './embed-size'
import { jsxLanguage, tsxLanguage, javascript, javascriptLanguage, typescriptLanguage } from '@codemirror/lang-javascript'
import { json, jsonLanguage } from '@codemirror/lang-json'
import { python, pythonLanguage } from '@codemirror/lang-python'
import { highlightTree, tagHighlighter, tags as tokenTags } from '@lezer/highlight'
import temml from 'temml'

/** 一个单元格:文本 + 它在**文档中的绝对范围**。 */
/** 单元格里的行内 markdown 单独解析 —— 必须用**配置过自定义语法**的解析器
 * (`[[双链]]` / `==高亮==` / `$公式$` 都是自研 lezer 节点,裸 parser 认不出来;
 * 这是项目里踩过的第四条硬规则:单测与运行时都要用同一个 parser)。
 * 解析器本身收敛在 `./inline-parse`(图题与回退层共用同一个单例)。 */
const parseCellMarkdown = parseInlineMarkdown

/** 当前打开的单元格输入框(切换单元格时用来避免互相抢焦点)。 */
const openCellInputs = new Set<HTMLInputElement>()

/**
 * CM6 widget 里的文案。
 *
 * widget 是命令式 DOM(`document.createElement`),拿不到 React 的 `t`。这些字以前**写死中文**
 * 在这里 → 英文界面里冒出「复制」「⋯ 元数据」(用户审计发现)。现在由外壳按当前语言算一份
 * 传进来(EditorPane 的 `widgetStrings` → `createEditor({ strings })`),缺省用英文兜底。
 */
export interface WidgetStrings {
  /** 元数据 chip 上的字。 */
  chipMeta: string
  /** "点击展开源码"这类提示(title)。 */
  chipExpand: string
  /** 代码卡复制按钮。 */
  codeCopy: string
  /** 复制成功后的短暂文案。 */
  codeCopied: string
  /** 代码卡语言名的提示。 */
  codeLang: string
  /** 网页演示条:回到围栏源码。 */
  embedSource: string
  /** 网页演示条:重新加载 iframe。 */
  embedReload: string
  /** 网页演示条:在新标签打开(仅 http(s) 载体)。 */
  embedOpen: string
  /** 网页演示条 / 底边手柄的提示。 */
  embedResize: string
  /** 演示围栏里没有路径。 */
  embedNoPath: string
  /** 演示目标不是 .html/.htm。 */
  embedNotHtml: string
  /** 演示目标是远端地址。 */
  embedRemote: string
  /** 演示围栏的配置写坏了。 */
  embedBadConfig: string
  /** 还没有文档路径(理论上不该出现)。 */
  embedNoDocument: string
}

/** 没有外壳注入时的兜底文案(英文;中文由字典提供)。 */
export const DEFAULT_WIDGET_STRINGS: WidgetStrings = {
  chipMeta: '⋯ Metadata',
  chipExpand: 'Click to show source',
  codeCopy: 'Copy',
  codeCopied: 'Copied',
  codeLang: 'Click to change language',
  embedSource: 'Source',
  embedReload: 'Reload',
  embedOpen: 'Open in tab',
  embedResize: 'Drag to resize',
  embedNoPath: 'No HTML path in this demo block',
  embedNotHtml: 'Only .html / .htm files can be embedded',
  embedRemote: 'Only local workspace files can be embedded',
  embedBadConfig: 'Cannot parse this demo block',
  embedNoDocument: 'Open a note first',
}

/** 演示解析失败 → 条上显示的文案。 */
function embedProblemText(problem: EmbedProblem, strings: WidgetStrings): string {
  if (problem === 'not-html') return strings.embedNotHtml
  if (problem === 'remote') return strings.embedRemote
  if (problem === 'bad-config' || problem === 'not-embed') return strings.embedBadConfig
  if (problem === 'no-document') return strings.embedNoDocument
  return strings.embedNoPath
}

/**
 * 块级公式 widget(独占整行的 `$$…$$`,含多行写法)。
 *
 * 为什么必须在这里(StateField):插件层只允许**行内**替换,`$$` 跨行会被 CM6 拒绝
 * ("Decorations that replace line breaks may not be specified via plugins")。用户实测
 * "`$$\na=1\n$$` 完全渲染不出来"就是因为这条路径以前根本没有。
 */
class BlockMathWidget extends WidgetType {
  constructor(
    readonly tex: string,
    readonly from: number,
    readonly expandTitle: string = DEFAULT_WIDGET_STRINGS.chipExpand,
    /** 阅读态:只展示公式,点击不再进入源码。 */
    readonly readOnly: boolean = false,
  ) {
    super()
  }

  eq(other: BlockMathWidget): boolean {
    return (
      other.tex === this.tex &&
      other.from === this.from &&
      other.expandTitle === this.expandTitle &&
      other.readOnly === this.readOnly
    )
  }

  toDOM(view: EditorView): HTMLElement {
    const box = document.createElement('div')
    box.className = 'dsh-cm-math-block'
    if (!this.readOnly) box.title = this.expandTitle
    try {
      box.innerHTML = temml.renderToString(this.tex, { displayMode: true, throwOnError: false })
    } catch {
      box.textContent = this.tex
    }
    // 点公式 → 光标进入这一块 → 显示 `$$…$$` 源码(与其他块级对象一致)
    if (!this.readOnly) {
      box.addEventListener('mousedown', (event) => {
        event.preventDefault()
        event.stopPropagation()
        view.dispatch({ selection: { anchor: Math.min(this.from, view.state.doc.length) } })
        view.focus()
      })
    }
    return box
  }

  ignoreEvent(): boolean {
    // 自己处理 mousedown,不让 CM6 再接管
    return true
  }
}

/**
 * frontmatter 折叠成的一行 chip(预览模式)。
 *
 * 文件里仍然保留 `dsh-note-id` 等键值(可恢复、Agent 也能读),只是界面干净;
 * 点一下把光标送进 frontmatter,按既有 reveal 规则展开成源码再改。
 */
class FrontmatterWidget extends WidgetType {
  constructor(
    readonly summary: string,
    readonly strings: WidgetStrings = DEFAULT_WIDGET_STRINGS,
    /** 阅读态:元数据 chip 只展示,不提供"点开源码"。 */
    readonly readOnly: boolean = false,
  ) {
    super()
  }

  eq(other: FrontmatterWidget): boolean {
    // 文案也要比:换语言后必须重建 DOM,否则 chip 上留着旧语言(命令式 DOM 不会自己更新)
    return (
      other.summary === this.summary &&
      other.strings.chipMeta === this.strings.chipMeta &&
      other.strings.chipExpand === this.strings.chipExpand &&
      other.readOnly === this.readOnly
    )
  }

  toDOM(view: EditorView): HTMLElement {
    const box = document.createElement('div')
    box.className = 'dsh-cm-meta-chip'
    box.textContent = this.strings.chipMeta
    if (!this.readOnly) {
      box.title = this.summary === '' ? this.strings.chipExpand : this.summary
      box.addEventListener('mousedown', (event) => {
        event.preventDefault()
        event.stopPropagation()
        view.dispatch({ selection: { anchor: 0 }, scrollIntoView: true })
        view.focus()
      })
    }
    return box
  }
}

/** 真表格 widget:点单元格把光标送进去(那一行进入活动态 → 自动显示源码)。 */
class TableWidget extends WidgetType {
  constructor(
    readonly model: TableModel,
    readonly from: number,
    /** 单元格里 `[[双链]]` 要上色,得知道哪些标题存在(与正文同一份)。 */
    readonly knownTitles: () => Set<string> = () => new Set(),
    /** 阅读态:真表格只展示,不创建单元格输入框、不拦点击(原生选择/复制仍可用)。 */
    readonly readOnly: boolean = false,
  ) {
    super()
  }

  eq(other: TableWidget): boolean {
    return (
      other.from === this.from &&
      JSON.stringify(other.model) === JSON.stringify(this.model) &&
      other.readOnly === this.readOnly
    )
  }

  /** 一格的内容:走决策层渲染**行内** markdown(公式/加粗/行内码/高亮/双链…)。 */
  private fillCell(host: HTMLTableCellElement, text: string): void {
    host.appendChild(renderCell(text, parseCellMarkdown, this.knownTitles()))
  }

  toDOM(view: EditorView): HTMLElement {
    const table = document.createElement('table')
    table.className = 'dsh-cm-table'
    // 点单元格 = **就地编辑**(预览模式下表格不翻回源码):该格换成 input,
    // Enter/失焦提交、Esc 取消,提交后写回源码对应区间(靠 from/to 精确定位)。
    const editCell = (cell: TableCell) => (event: Event) => {
      const hit = event.target as HTMLElement | null
      if (hit !== null && hit.closest('input, textarea') !== null) return
      event.preventDefault()
      const host = event.currentTarget as HTMLElement
      // 输入框**绝对定位铺满单元格**(样式见 theme 里的 .dsh-cm-table-input):
      // 它对布局零影响 —— 不撑列、不撑行、不把下方内容顶走,也不会把文字裁掉。
      // 单元格里原来那串文本**保留**(绝对定位元素不参与布局,列宽仍由文本决定),
      // 输入框自己带底色盖在上面;取消编辑时只要移除输入框即可还原。
      // 编辑时把单元格原来那串文本**变透明**:主题的 layer 色是半透明的,输入框的
      // background 挡不住下面的文字 → 打字时上下两层叠在一起(用户实测"重影")。
      // 文本仍在(列宽由它决定),只是不可见;结束编辑时还原。
      const previousColor = host.style.color
      host.style.color = 'transparent'
      const input = document.createElement('input')
      input.className = 'dsh-cm-table-input'
      input.size = 1
      input.value = cell.text
      // 提交只能发生一次:Esc 取消时我们会 `input.remove()` + `view.focus()`,而
      // `view.focus()` 会让这个输入框 **blur**,blur 处理器再提交一次 —— 结果"取消"
      // 反而把值写进了文档(实测)。用 done 标记把后续的 blur 挡掉。
      let done = false
      const commit = (save: boolean): void => {
        if (done) return
        done = true
        const value = input.value
        openCellInputs.delete(input)
        host.style.color = previousColor
        if (save && value !== cell.text) {
          // 有改动:dispatch 会让 StateField 重建 widget,DOM 自然还原。
          // 偏移是**打开输入框那一刻**记下的:`cell.from/to` 期间可能已被别处的改动挪走,
          // 越界的 change 会让 dispatch 抛错(而这里在 blur 处理器里,抛出去就没人接 ——
          // 输入框会留在界面上接着吃按键)。先按当前文档长度夹一次。
          const length = view.state.doc.length
          const from = Math.max(0, Math.min(cell.from, length))
          const to = Math.max(from, Math.min(cell.to, length))
          try {
            view.dispatch({ changes: { from, to, insert: value } })
          } catch (error) {
            // eslint-disable-next-line no-console
            console.error('[dsh-notes] 单元格写回失败(已忽略):', error)
            input.remove()
          }
        } else {
          // 没改动(或取消):把输入框摘掉即可,底下的文本一直在
          input.remove()
        }
        // 只有"没有别的单元格还在编辑"时才把焦点还给编辑器 —— 否则从 A 格直接点到
        // B 格时,A 的 blur 会把焦点抢回 CM6,刚打开的 B 输入框就失焦了(实测踩到)。
        if (openCellInputs.size === 0) view.focus()
      }
      input.addEventListener('keydown', (keyEvent) => {
        keyEvent.stopPropagation()
        if (keyEvent.key === 'Enter') {
          keyEvent.preventDefault()
          commit(true)
        } else if (keyEvent.key === 'Escape') {
          keyEvent.preventDefault()
          commit(false)
        }
      })
      input.addEventListener('blur', () => commit(true))
      host.appendChild(input)
      openCellInputs.add(input)
      input.focus()
      // 不全选(用户反馈"蓝色选中是什么鬼"):光标落末尾
      input.setSelectionRange(input.value.length, input.value.length)
    }
    if (this.model.header.length > 0) {
      const head = document.createElement('thead')
      const tr = document.createElement('tr')
      for (const cell of this.model.header) {
        const th = document.createElement('th')
        this.fillCell(th, cell.text)
        if (!this.readOnly) th.addEventListener('mousedown', editCell(cell))
        tr.appendChild(th)
      }
      head.appendChild(tr)
      table.appendChild(head)
    }
    const body = document.createElement('tbody')
    for (const row of this.model.rows) {
      const tr = document.createElement('tr')
      for (const cell of row) {
        const td = document.createElement('td')
        this.fillCell(td, cell.text)
        if (!this.readOnly) td.addEventListener('mousedown', editCell(cell))
        tr.appendChild(td)
      }
      body.appendChild(tr)
    }
    table.appendChild(body)
    const wrap = document.createElement('div')
    wrap.className = 'dsh-cm-table-wrap'
    // 把这块表在源码里的范围挂到 DOM 上:右键菜单要靠它把"插行/插列"写回源文档
    const last = this.model.rows[this.model.rows.length - 1]
    table.dataset.dshFrom = String(this.from)
    table.dataset.dshTo = String(last === undefined || last.length === 0 ? this.from : last[last.length - 1].to)
    wrap.appendChild(table)
    return wrap
  }

  ignoreEvent(): boolean {
    // widget 内部有自己的交互(输入框/复选框),不让 CM6 再处理这些事件
    return true
  }
}

/** 光标是否落在表格所在的行区间里(落进去就显示源码)。 */
function selectionTouches(state: EditorState, from: number, to: number): boolean {
  for (const range of state.selection.ranges) {
    const start = Math.min(range.from, range.to)
    const end = Math.max(range.from, range.to)
    if (start <= to && end >= from) return true
  }
  return false
}

/** 构建所有块级表格装饰。 */
export function buildTableDecorations(
  state: EditorState,
  sourceMode: boolean = isSourceMode(),
  strings: WidgetStrings = DEFAULT_WIDGET_STRINGS,
  getKnownTitles: () => Set<string> = () => new Set(),
  /**
   * 网页演示的宿主上下文(省略 = 不处理 `embed` 围栏,行为与以前完全一致)。
   * 单测/没有会话的装配可以不给。
   */
  embed?: EmbedContext,
  /**
   * 阅读态:所有块级 widget 都**常驻渲染**(不再按选区让位给源码),并关闭各自的
   * 写操作(点开源码 / 单元格编辑 / 改语言);复制代码卡、embed 刷新等只读交互保留。
   */
  readOnly: boolean = false,
): DecorationSet {
  // 源码模式:不加任何块级装饰(按**这个编辑器**的模式,不再读全局单例 —— 两栏分屏时
  // 左边预览、右边源码是常态)
  if (sourceMode) return Decoration.none
  const ranges = []
  // frontmatter(文档开头)→ 预览时收成一行「⋯ 元数据」chip。
  // 它是**整行替换**,必须由 StateField 提供(插件层不允许替换换行)。
  const metaEnd = frontmatterEndOf(state)
  if (metaEnd !== null && (readOnly || !selectionTouches(state, 0, metaEnd))) {
    const body = state.doc.sliceString(0, metaEnd)
    const summary = body
      .replace(/^---\r?\n?/, '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line !== '' && line !== '---')
      .join(' · ')
    ranges.push(Decoration.replace({ widget: new FrontmatterWidget(summary, strings, readOnly), block: true }).range(0, metaEnd))
  }
  const tree = ensureSyntaxTree(state, state.doc.length, 60)
  if (tree === null) return RangeSet.of(ranges, true)
  tree.iterate({
    enter: (node) => {
      // 公式块 `$$ … $$`:**独占整行(可多行)就渲染成块级 widget,前后不必空行**。
      // 必须在 StateField:插件层不能跨行替换。判据是"节点从行首开始、到行尾结束",
      // 不能要求"整个 Paragraph 就是一个公式" —— `$$` 紧挨着正文时整段是一个
      // Paragraph,那样会整块落空、原样显示(用户实测:必须前后空行才能渲染)。
      if (node.name === 'BlockMath') {
        const first = state.doc.lineAt(node.from)
        const last = state.doc.lineAt(Math.max(node.from, node.to - 1))
        const fromLineStart = state.doc.sliceString(first.from, node.from).trim() === ''
        const toLineEnd = state.doc.sliceString(node.to, last.to).trim() === ''
        const tex = state.doc.sliceString(node.from + 2, node.to - 2).trim()
        if (fromLineStart && toLineEnd && tex !== '') {
          if (readOnly || !selectionTouches(state, first.from, last.to)) {
            ranges.push(
              Decoration.replace({ widget: new BlockMathWidget(tex, first.from, strings.chipExpand, readOnly), block: true }).range(first.from, last.to),
            )
          }
          return false // 子节点不再处理
        }
      }
      // 表格:渲染成真 <table>(预览模式**永不翻回源码**,单元格就地编辑,见 TableWidget)
      if (node.name === 'Table') {
        // 范围必须夹到"最后一行含 | 的行":解析器的 Table 节点会把紧跟表格的那一行
        // 也算进来,而这里是**整块 replace** → 那行文字会被隐藏(用户实测)。
        const range = clampTableRange(state, node.from, node.to)
        const source = state.doc.sliceString(range.from, range.to)
        const model = parseTable(source, range.from)
        if (model.header.length === 0) return
        ranges.push(Decoration.replace({ widget: new TableWidget(model, range.from, getKnownTitles, readOnly), block: true }).range(range.from, range.to))
        // 跳过该节点的子节点(表格内部不需要行内装饰)。注意:解析器的 Table 节点包含紧跟
        // 表格的那一行,所以那一行也拿不到行内装饰 —— 这是**已知未修**的问题,靶子见
        // test/markdown-render.test.mjs 的 skip 用例。此前我改成"不 return + 记录范围"，
        // 结果编辑时装饰重建变慢/卡死(用户实测"设一次格式就卡住"),故撤回。
        return
      }
      // 代码围栏:渲染成卡片(顶栏 = 语言 + 复制按钮,正文 = 等宽代码);
      // **光标进入这块时收起卡片、显示源码** —— 编辑交给编辑器本体(多行选择/中文输入法/
      // 撤销/搜索全原生)。这是 Obsidian Live Preview 的做法,比在 widget 里嵌编辑器稳。
      if (node.name === 'FencedCode') {
        const source = state.doc.sliceString(node.from, node.to)
        // 网页演示:语言标记是 `embed`。**只在围栏独占整行时**才替换成块级 iframe ——
        // 跨行 replace 要求范围落在行边界上;被 `>` 引用或列表包住的围栏保持代码卡
        // (块级 widget 塞不进那种结构,强行做会把引用竖条/列表缩进打散)。
        const first = state.doc.lineAt(node.from)
        const last = state.doc.lineAt(Math.max(node.from, node.to - 1))
        const wholeLines = first.from === node.from && last.to === node.to
        if (embed !== undefined && wholeLines && isEmbedFence(source)) {
          if (!readOnly && selectionTouches(state, first.from, last.to)) return
          const plan = planEmbed(source, embed.documentPath)
          if (plan.ok) {
            const explicit = plan.height
            const height = explicit ?? embedHeights.heightOf(plan.absolutePath) ?? DEFAULT_EMBED_HEIGHT
            const view: EmbedView = {
              src: embedSrc(embed, plan.absolutePath),
              title: plan.title,
              height,
              explicit,
              path: plan.absolutePath,
            }
            ranges.push(Decoration.replace({ widget: new EmbedWidget(view, strings, readOnly), block: true }).range(node.from, node.to))
          } else {
            ranges.push(
              Decoration.replace({ widget: new EmbedErrorWidget(plan.problem, strings, readOnly), block: true }).range(node.from, node.to),
            )
          }
          return
        }
        if (!readOnly && selectionTouches(state, node.from, node.to)) return
        ranges.push(Decoration.replace({ widget: new CodeCardWidget(source, node.from, strings, readOnly), block: true }).range(node.from, node.to))
      }
    },
  })
  return RangeSet.of(ranges, true)
}

/**
 * 代码高亮:用 lezer 解析 + `highlightTree` 生成带类名的 span。
 *
 * 为什么不自己写正则:语法高亮本身就是"语法树 → 类名"的映射,lezer 已经有各语言文法,
 * 复用它可以避免"关键字认错、字符串里的关键字也上色"这类老问题。
 */
const CODE_HIGHLIGHTER = tagHighlighter([
  { tag: tokenTags.keyword, class: 'tok-keyword' },
  { tag: [tokenTags.name, tokenTags.deleted, tokenTags.character, tokenTags.propertyName, tokenTags.macroName], class: 'tok-name' },
  { tag: [tokenTags.function(tokenTags.variableName), tokenTags.labelName], class: 'tok-function' },
  { tag: [tokenTags.color, tokenTags.constant(tokenTags.name), tokenTags.standard(tokenTags.name)], class: 'tok-constant' },
  { tag: [tokenTags.definition(tokenTags.name), tokenTags.separator], class: 'tok-def' },
  { tag: [tokenTags.typeName, tokenTags.className, tokenTags.number, tokenTags.changed, tokenTags.annotation, tokenTags.modifier, tokenTags.self, tokenTags.namespace], class: 'tok-type' },
  { tag: [tokenTags.operator, tokenTags.operatorKeyword, tokenTags.url, tokenTags.escape, tokenTags.regexp, tokenTags.link, tokenTags.special(tokenTags.string)], class: 'tok-operator' },
  { tag: [tokenTags.meta, tokenTags.comment], class: 'tok-comment' },
  { tag: [tokenTags.atom, tokenTags.bool, tokenTags.special(tokenTags.variableName)], class: 'tok-atom' },
  { tag: [tokenTags.processingInstruction, tokenTags.string, tokenTags.inserted], class: 'tok-string' },
  { tag: tokenTags.invalid, class: 'tok-invalid' },
])

/** 语言别名 → lezer 文法(没装的语法就退回纯文本,不猜)。 */
const CODE_LANGUAGES: Record<string, { parser: { parse: (input: string) => unknown } }> = {
  js: javascriptLanguage as never,
  javascript: javascriptLanguage as never,
  mjs: javascriptLanguage as never,
  cjs: javascriptLanguage as never,
  jsx: jsxLanguage as never,
  ts: typescriptLanguage as never,
  typescript: typescriptLanguage as never,
  tsx: tsxLanguage as never,
  json: jsonLanguage as never,
  jsonc: jsonLanguage as never,
  py: pythonLanguage as never,
  python: pythonLanguage as never,
}

/** 把代码写进 `<code>`:有文法就上色,否则纯文本。 */
function paintCode(target: HTMLElement, code: string, language: string): void {
  const grammar = CODE_LANGUAGES[language.toLowerCase()]
  if (grammar === undefined) {
    target.textContent = code
    return
  }
  try {
    const tree = grammar.parser.parse(code) as Parameters<typeof highlightTree>[0]
    let cursor = 0
    highlightTree(tree, CODE_HIGHLIGHTER, (from, to, classes) => {
      if (from > cursor) target.appendChild(document.createTextNode(code.slice(cursor, from)))
      const span = document.createElement('span')
      span.className = classes
      span.textContent = code.slice(from, to)
      target.appendChild(span)
      cursor = to
    })
    if (cursor < code.length) target.appendChild(document.createTextNode(code.slice(cursor)))
  } catch {
    target.textContent = code
  }
}


/** 内层编辑器用的语言扩展(函数形式才是合法的 Extension)。 */
/** 内层编辑器的高亮(颜色与卡片一致,走主题变量)。 */
/** 内层编辑器的外观:与卡片正文同观感(透明底、等宽、无额外内边距)。 */
/**
 * 代码块卡片:圆角 + 顶栏(语言名 / 复制按钮)+ 等宽正文。
 *
 * 说明:按语言**上色**需要各语言的解析器(未安装),所以正文先给等宽 + 主题底色;
 * 复制按钮走剪贴板,复制的是去掉围栏后的纯代码。
 */
class CodeCardWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly from: number,
    readonly strings: WidgetStrings = DEFAULT_WIDGET_STRINGS,
    /** 阅读态:保留复制与文本选择,去掉"点正文回源码"和"点语言名改源码"。 */
    readonly readOnly: boolean = false,
  ) {
    super()
  }

  /** 拆出语言与代码正文。 */
  private parts(): { language: string; code: string } {
    const lines = this.source.split(/\r?\n/)
    const first = lines[0] ?? ''
    const last = lines[lines.length - 1] ?? ''
    const language = /^\s*(?:```|~~~)\s*(\S*)/.exec(first)?.[1] ?? ''
    const body = /^\s*(?:```|~~~)/.test(last) ? lines.slice(1, -1) : lines.slice(1)
    return { language, code: body.join('\n') }
  }

  eq(other: CodeCardWidget): boolean {
    return (
      other.source === this.source &&
      other.from === this.from &&
      other.strings.codeCopy === this.strings.codeCopy &&
      other.strings.codeLang === this.strings.codeLang &&
      other.readOnly === this.readOnly
    )
  }

  toDOM(view: EditorView): HTMLElement {
    const { language, code } = this.parts()
    const first = this.source.split('\n')[0] ?? ''
    const fence = /^\s*(```|~~~)/.exec(first)?.[1] ?? '```'

    // 外层只负责**上下留白**,留白必须用 padding 而不是 margin:
    // CM6 的行高测量只取 widget 的边框盒高度(不含外边距),一旦用了 margin,
    // 每个代码块就会让其后所有行的"点击落点"整体上移 ~12px —— 表现就是
    // "鼠标明明在这一行,稍微往下一点就选中了下一行"。内层才是视觉上的卡片。
    const root = document.createElement('div')
    root.className = 'dsh-cm-code-card'
    const card = document.createElement('div')
    card.className = 'dsh-cm-code-card-inner'
    const bar = document.createElement('div')
    bar.className = 'dsh-cm-code-bar'
    const label = document.createElement('span')
    label.className = 'dsh-cm-code-lang-label'
    label.textContent = language === '' ? 'text' : language
    if (!this.readOnly) label.title = this.strings.codeLang
    const copy = document.createElement('button')
    copy.type = 'button'
    copy.className = 'dsh-cm-code-copy'
    copy.textContent = this.strings.codeCopy
    copy.addEventListener('mousedown', (event) => {
      event.preventDefault()
      event.stopPropagation()
      void navigator.clipboard?.writeText(code)
      copy.textContent = this.strings.codeCopied
      window.setTimeout(() => {
        copy.textContent = this.strings.codeCopy
      }, 1200)
    })
    // 语言名就地改(写回围栏首行)—— 只在可编辑态提供
    if (!this.readOnly) {
      label.addEventListener('mousedown', (event) => {
        event.preventDefault()
        event.stopPropagation()
        const box = document.createElement('input')
        box.className = 'dsh-cm-code-lang-input'
        box.value = language
        const commitLang = (save: boolean): void => {
          const next = box.value.trim()
          if (save && next !== language) {
            view.dispatch({ changes: { from: this.from, to: this.from + first.length, insert: fence + next } })
          } else {
            bar.replaceChild(label, box)
          }
          view.focus()
        }
        box.addEventListener('keydown', (keyEvent) => {
          keyEvent.stopPropagation()
          if (keyEvent.key === 'Enter') {
            keyEvent.preventDefault()
            commitLang(true)
          } else if (keyEvent.key === 'Escape') {
            keyEvent.preventDefault()
            commitLang(false)
          }
        })
        box.addEventListener('blur', () => commitLang(true))
        bar.replaceChild(box, label)
        box.focus()
        box.setSelectionRange(box.value.length, box.value.length)
      })
    }
    bar.append(label, copy)

    const body = document.createElement('div')
    body.className = 'dsh-cm-code-body'
    const pre = document.createElement('pre')
    pre.className = 'dsh-cm-code-pre'
    const codeEl = document.createElement('code')
    paintCode(codeEl, code, language)
    pre.appendChild(codeEl)
    body.appendChild(pre)

    // 点正文 → 光标进入这一块(围栏内),卡片随即收起、显示源码,由编辑器本体编辑
    // 阅读态不收起:保留原生文本选择/复制,也没有选区派发。
    if (!this.readOnly) {
      body.addEventListener('mousedown', (event) => {
        event.preventDefault()
        const anchor = Math.min(this.from + 3, view.state.doc.length)
        view.dispatch({ selection: { anchor } })
        view.focus()
      })
    }

    card.append(bar, body)
    root.appendChild(card)
    return root
  }

  ignoreEvent(): boolean {
    // 卡片内部有输入框/复制按钮,不让外层 CM6 处理这些事件
    return true
  }
}

/**
 * 把光标送回**这个块**的源码位置。
 *
 * 为什么不用 widget 构造时记下的 `from`:`eq()` 刻意**不比 `from`**(否则在块上方
 * 打字就会重建 iframe、丢掉演示状态),于是 widget 实例的 `from` 可能已经过期。
 * `view.posAtDOM(...)` 在点击那一刻按当前 DOM 反查,位置永远是对的。
 */
function revealBlockSource(view: EditorView, dom: HTMLElement): void {
  let position = view.state.selection.main.head
  try {
    position = view.posAtDOM(dom, 0)
  } catch {
    // 极端情况下(块刚被替换/重建)拿不到位置:退回当前光标,至少不抛错。
  }
  const length = view.state.doc.length
  view.dispatch({ selection: { anchor: Math.max(0, Math.min(position, length)) } })
  view.focus()
}

/** 一次网页演示的渲染输入(解析完的结果;不含文档位置)。 */
interface EmbedView {
  /** iframe 地址(含 sessionId / workspaceKey / path)。 */
  src: string
  /** 条上的标题(用户写的 title 或文件名)。 */
  title: string
  /** iframe 的初始高度(px;显式 height: > 拖拽记忆 > 默认)。 */
  height: number
  /**
   * 围栏里**显式写的**高度(`height:`),没写就是 null。
   *
   * 为什么要和 `height` 分开:拖拽只改 localStorage,不改围栏。如果 `eq()` 拿
   * "本次算出的初始高度"去比,拖完高度后下一次重建(点别处/改一个字)就会判定不相等 →
   * 重建 iframe → 刚拖好、正在跑的演示白重载。比 `explicit` 就只在用户真的改了
   * 围栏里的 `height:` 时才重建。
   */
  explicit: number | null
  /** 规范化绝对路径:高度缓存的键,也是 hover 提示里的完整路径。 */
  path: string
}

/** 与 `EmbedWidget` 相关的那些文案是否一致(换语言要重建 DOM)。 */
function sameEmbedStrings(a: WidgetStrings, b: WidgetStrings): boolean {
  return (
    a.embedSource === b.embedSource &&
    a.embedReload === b.embedReload &&
    a.embedOpen === b.embedOpen &&
    a.embedResize === b.embedResize &&
    a.chipExpand === b.chipExpand
  )
}

/**
 * 网页演示 widget:标题条 + 沙箱 iframe + 底边拖拽手柄。
 *
 * 沙箱是**响应头的 CSP `sandbox`** 给的(见 `lib/routes.js` 的 `EMBED_CSP`),
 * 这里再写一遍 `sandbox` 属性是第二道闸:演示页拿到不透明源,`parent.document` /
 * `document.cookie` / `localStorage` / 同源 `fetch` 全部不可用。
 */
class EmbedWidget extends WidgetType {
  constructor(
    readonly view: EmbedView,
    readonly strings: WidgetStrings = DEFAULT_WIDGET_STRINGS,
    /** 阅读态:去掉「源码」按钮(不进入围栏源码),刷新/新标签/拖高照旧(只动 iframe/高度)。 */
    readonly readOnly: boolean = false,
  ) {
    super()
  }

  /**
   * **刻意不比 `from`**:在块上方打字时,装饰会重建、`from` 会变;把它算进相等性
   * 会让 iframe 每敲一个字就重载(演示里拖好的滑块/动画全丢)。只比渲染输入。
   */
  eq(other: EmbedWidget): boolean {
    return (
      other.view.src === this.view.src &&
      other.view.title === this.view.title &&
      other.view.explicit === this.view.explicit &&
      other.view.path === this.view.path &&
      sameEmbedStrings(other.strings, this.strings) &&
      other.readOnly === this.readOnly
    )
  }

  private button(text: string, title: string, onClick: () => void): HTMLButtonElement {
    const el = document.createElement('button')
    el.type = 'button'
    el.className = 'dsh-cm-embed-btn'
    el.textContent = text
    el.title = title
    // 不让事件冒到 `view.dom`:那里有"点击落点修正",会把光标塞进块里 → 块塌成源码。
    el.addEventListener('mousedown', (event) => {
      event.preventDefault()
      event.stopPropagation()
      onClick()
    })
    return el
  }

  /**
   * 拖底边改高度。
   *
   * 拖动期间必须在 `document.body` 上铺一层**全屏透明遮罩**:鼠标一旦滑到 iframe
   * 上方,事件就被 iframe 自己的文档吃掉,父文档收不到 `mousemove` —— 不铺遮罩
   * 会表现为"往下拖两下就卡住"。
   */
  private beginResize(event: MouseEvent, view: EditorView, frame: HTMLIFrameElement): void {
    event.preventDefault()
    event.stopPropagation()
    const startY = event.clientY
    const startHeight = Math.round(frame.getBoundingClientRect().height) || this.view.height
    const shield = document.createElement('div')
    shield.className = 'dsh-cm-embed-shield'
    // 遮罩挂在 body 上,不在编辑器主题的作用域里 —— 样式必须内联。
    shield.style.cssText = 'position:fixed;inset:0;z-index:999999;cursor:ns-resize;background:transparent'
    document.body.appendChild(shield)
    const move = (moveEvent: MouseEvent): void => {
      frame.style.height = `${clampEmbedHeight(startHeight + moveEvent.clientY - startY)}px`
      view.requestMeasure()
    }
    const up = (): void => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      shield.remove()
      const height = Math.round(frame.getBoundingClientRect().height)
      if (height > 0) embedHeights.remember(this.view.path, height)
      view.requestMeasure()
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  toDOM(view: EditorView): HTMLElement {
    const root = document.createElement('div')
    root.className = 'dsh-cm-embed'

    const bar = document.createElement('div')
    bar.className = 'dsh-cm-embed-bar'
    bar.title = this.view.path
    const label = document.createElement('span')
    label.className = 'dsh-cm-embed-title'
    label.textContent = this.view.title
    const actions = document.createElement('span')
    actions.className = 'dsh-cm-embed-actions'
    if (!this.readOnly) {
      actions.append(this.button(this.strings.embedSource, this.strings.chipExpand, () => revealBlockSource(view, root)))
    }
    actions.append(
      this.button(this.strings.embedReload, this.strings.embedReload, () => {
        frame.src = withReloadNonce(this.view.src)
      }),
    )
    // 桌面壳的自定义 scheme 下 `window.open` 未必被放行:只在 http(s) 载体上给这个入口。
    const protocol = typeof window === 'undefined' ? '' : window.location.protocol
    if (protocol === 'http:' || protocol === 'https:') {
      actions.append(
        this.button(this.strings.embedOpen, this.strings.embedOpen, () => {
          window.open(this.view.src, '_blank', 'noopener,noreferrer')
        }),
      )
    }
    bar.append(label, actions)

    const holder = document.createElement('div')
    holder.className = 'dsh-cm-embed-holder'
    const frame = document.createElement('iframe')
    frame.className = 'dsh-cm-embed-frame'
    frame.title = this.view.title
    frame.setAttribute('sandbox', 'allow-scripts allow-downloads allow-modals allow-pointer-lock')
    frame.setAttribute('referrerpolicy', 'no-referrer')
    frame.src = this.view.src
    frame.style.height = `${this.view.height}px`
    holder.appendChild(frame)

    const handle = document.createElement('div')
    handle.className = 'dsh-cm-embed-handle'
    handle.title = this.strings.embedResize
    handle.addEventListener('mousedown', (event) => this.beginResize(event, view, frame))
    // 条本身也吞掉 mousedown(点空白处不该把光标塞进块里)。
    bar.addEventListener('mousedown', (event) => event.stopPropagation())

    root.append(bar, holder, handle)
    return root
  }

  ignoreEvent(): boolean {
    // 内部有 iframe / 按钮 / 拖拽手柄,不让 CM6 再处理这些事件
    return true
  }
}

/** 演示配置有问题时的占位卡:点一下回到围栏源码,不静默消失。 */
class EmbedErrorWidget extends WidgetType {
  constructor(
    readonly problem: EmbedProblem,
    readonly strings: WidgetStrings = DEFAULT_WIDGET_STRINGS,
    /** 阅读态:占位卡只展示问题,点击不进入围栏源码。 */
    readonly readOnly: boolean = false,
  ) {
    super()
  }

  eq(other: EmbedErrorWidget): boolean {
    return (
      other.problem === this.problem &&
      other.strings.embedBadConfig === this.strings.embedBadConfig &&
      other.readOnly === this.readOnly
    )
  }

  toDOM(view: EditorView): HTMLElement {
    const box = document.createElement('div')
    box.className = 'dsh-cm-embed-error'
    if (!this.readOnly) box.title = this.strings.chipExpand
    box.textContent = embedProblemText(this.problem, this.strings)
    if (!this.readOnly) {
      box.addEventListener('mousedown', (event) => {
        event.preventDefault()
        event.stopPropagation()
        revealBlockSource(view, box)
      })
    }
    return box
  }

  ignoreEvent(): boolean {
    return true
  }
}

/**
 * 热路径兜底:块级装饰构建抛错**不能把整次事务带崩**。
 *
 * 为什么必须兜:`tableBlocks` 是 StateField,它的 `update` 在**每一次文档变更/选区变更**
 * 时同步调用,而 StateField 里抛出的异常会让这次 `view.dispatch` 整个失败 —— 状态与 DOM
 * 就此不同步,表现就是"编辑器卡死,只能切到别的笔记再切回来(重建 EditorView)才恢复"。
 * ViewPlugin 那条路已有 `safeBuild` 兜住,这里补齐。
 * @param state - 编辑器状态。
 * @param sourceMode - 这个编辑器是不是源码模式。
 * @param strings - widget 文案(跟随界面语言)。
 * @returns 装饰集;构建失败时返回空集(宁可少渲染,不可卡死)。
 */
function safeTableDecorations(
  state: EditorState,
  sourceMode: boolean,
  strings: WidgetStrings,
  getKnownTitles: () => Set<string>,
  embed?: EmbedContext,
  readOnly: boolean = false,
): DecorationSet {
  try {
    return buildTableDecorations(state, sourceMode, strings, getKnownTitles, embed, readOnly)
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('[dsh-notes] 块级装饰构建失败(本次跳过):', error)
    return Decoration.none
  }
}

export function tableBlocks(
  sourceMode: boolean = isSourceMode(),
  strings: WidgetStrings = DEFAULT_WIDGET_STRINGS,
  /**
   * 已知笔记标题(双链上色用)。
   *
   * 传**函数**而不是 Set:标题会随树变化,而 StateField 是建好就定了 ——
   * 每次重建装饰时现取,才不会拿一份过期的标题表。
   */
  getKnownTitles: () => Set<string> = () => new Set(),
  /** 网页演示的宿主上下文(省略 = 不处理 `embed` 围栏)。 */
  embed?: EmbedContext,
  /** 阅读态(按**这个编辑器**传;切模式会重建编辑器)。 */
  readOnly: boolean = false,
): Extension {
  return StateField.define<DecorationSet>({
    create: (state) => safeTableDecorations(state, sourceMode, strings, getKnownTitles, embed, readOnly),
    // sourceMode 必须一并转发:早先这里漏了,于是任何一次改动都会按**模块级**默认值重建,
    // 两栏分屏时"源码栏被预览装饰覆盖"就是这么来的。
    update: (value, transaction) =>
      transaction.docChanged || transaction.selection !== undefined
        ? safeTableDecorations(transaction.state, sourceMode, strings, getKnownTitles, embed, readOnly)
        : value,
    provide: (field) => EditorView.decorations.from(field),
  })
}

/** 找到光标所在的表格节点。 */
function enclosingTable(state: EditorState, pos: number): { from: number; to: number } | null {
  let node = syntaxTree(state).resolveInner(pos, 1)
  while (node !== null) {
    if (node.name === 'Table') return clampTableRange(state, node.from, node.to)
    node = node.parent
  }
  return null
}

/**
 * 把语法树的 Table 节点范围**夹到真正的表格行**上。
 *
 * 为什么需要:解析器的 Table 节点会把"表格下面紧跟的那一行"也算进去,而我们的 widget 是
 * **整块 replace**,于是那行文字被直接隐藏掉(用户实测:表格下写 `端到端`,渲染后它没了)。
 * 表格行一定含 `|`,所以从末尾往前找到最后一个含 `|` 的行即可。
 * @param state - 编辑器状态。
 * @param from - 节点起点。
 * @param to - 节点终点。
 * @returns 夹好的范围。
 */
function clampTableRange(state: EditorState, from: number, to: number): { from: number; to: number } {
  const text = state.doc.sliceString(from, to)
  const lines = text.split('\n')
  let last = lines.length - 1
  while (last >= 0 && !lines[last].includes('|')) last -= 1
  if (last < 0) return { from, to }
  return { from, to: from + lines.slice(0, last + 1).join('\n').length }
}

/** 当前光标在哪个单元格(行优先展平后的下标)。 */
function cellAt(model: TableModel, pos: number): number {
  const flat: TableCell[] = [...model.header, ...model.rows.flat()]
  for (let index = 0; index < flat.length; index += 1) {
    if (pos >= flat[index].from - 1 && pos <= flat[index].to + 1) return index
  }
  return flat.length > 0 ? flat.length - 1 : -1
}

/**
 * 表格里的 `Tab` / `Shift-Tab`:跳到下一个/上一个单元格;最后一个单元格再按 Tab 就**追加一行**。
 * @returns 是否消费了这次按键。
 */
export function tableTab(view: EditorView, backwards = false): boolean {
  const state = view.state
  const pos = state.selection.main.head
  const table = enclosingTable(state, pos)
  if (table === null) return false
  const model = parseTable(state.doc.sliceString(table.from, table.to), table.from)
  const flat = [...model.header, ...model.rows.flat()]
  if (flat.length === 0) return false
  const current = cellAt(model, pos)
  const next = backwards ? current - 1 : current + 1
  if (next >= 0 && next < flat.length) {
    view.dispatch({ selection: { anchor: Math.min(flat[next].from, state.doc.length) } })
    view.focus()
    return true
  }
  if (backwards) return true
  // 末格 Tab → 追加一行(列数与表头一致)
  const columns = model.header.length
  const template = `\n|${'  |'.repeat(columns)}`
  const insertAt = table.to
  view.dispatch({
    changes: { from: insertAt, insert: template },
    selection: { anchor: insertAt + 1 + (columns === 0 ? 0 : 1) },
  })
  view.focus()
  return true
}
