/**
 * 装饰绑定层:把**纯决策层**(`lib/markdown-render.js`)的描述翻译成 CM6 装饰。
 *
 * 这一层只做三件事:语义树 → 描述(决策层负责)、描述 → Decoration(这里)、
 * 以及把 widget 的点击行为接到源码上。所有"该藏还是该露"的判断都在决策层,
 * 有 14 条单测兜着;这里不再有第二套规则。
 *
 * 约束提醒:CM6 **不允许 ViewPlugin 提供跨行替换**装饰,所以这里只做
 * 行级/行内替换;块级 widget(表格 = 真 `<table>`)必须等 StateField 化之后再说。
 */

import { EditorState, RangeSet, type Extension } from '@codemirror/state'
import { ensureSyntaxTree } from '@codemirror/language'
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view'

import { HIDE, LINE, MARK, WIDGET, decideDecorations } from '../../../lib/markdown-render.js'
import temml from 'temml'

import { imageNode } from './image-node'
import { isSourceMode } from './mode'
import { resolveImageUrl } from './media'

/** 行装饰类名映射(与 setup.ts 的 theme 对应)。 */
const LINE_CLASS: Record<string, string> = {
  h1: 'dsh-cm-h1',
  h2: 'dsh-cm-h2',
  h3: 'dsh-cm-h3',
  h4: 'dsh-cm-h4',
  h5: 'dsh-cm-h5',
  h6: 'dsh-cm-h6',
  quote: 'dsh-cm-quote',
  rule: 'dsh-cm-rule',
  code: 'dsh-cm-code-line',
  // 还原态(光标在代码块里)的两行围栏:除了等宽底,还要靠 code-open/close 的
  // padding 把卡片顶栏/内边距占掉的高度补回来,做到"展开 ↔ 收起"整块高度不变。
  codeOpen: 'dsh-cm-code-line dsh-cm-code-open',
  codeClose: 'dsh-cm-code-line dsh-cm-code-close',
  codeLang: 'dsh-cm-code-lang',
  codeEnd: 'dsh-cm-code-end',
  frontmatter: 'dsh-cm-frontmatter',
  tableHead: 'dsh-cm-table-head',
  tableRow: 'dsh-cm-table-row',
  tableDelim: 'dsh-cm-table-delim',
}

/** 行内装饰类名映射。 */
const MARK_CLASS: Record<string, string> = {
  strong: 'dsh-cm-strong',
  em: 'dsh-cm-em',
  code: 'dsh-cm-code',
  strike: 'dsh-cm-strike',
  highlight: 'dsh-cm-highlight',
  link: 'dsh-cm-link',
  wiki: 'dsh-cm-wiki',
  wikiNew: 'dsh-cm-wiki-new',
}

/** 无序列表的项目符号。 */
class BulletWidget extends WidgetType {
  toDOM(): HTMLElement {
    const dot = document.createElement('span')
    dot.className = 'dsh-cm-bullet'
    dot.textContent = '•'
    return dot
  }

  ignoreEvent(): boolean {
    // widget 内部有自己的交互(输入框/复选框),不让 CM6 再处理这些事件
    return true
  }
}

/** 任务列表复选框(点一下改源码)。 */
class TaskWidget extends WidgetType {
  constructor(
    readonly checked: boolean,
    readonly from: number,
    readonly to: number,
    /** 阅读态:复选框只展示,不可点、不可聚焦切换。 */
    readonly readOnly: boolean = false,
  ) {
    super()
  }

  eq(other: TaskWidget): boolean {
    return other.checked === this.checked && other.from === this.from && other.readOnly === this.readOnly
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
    // widget 内部有自己的交互(输入框/复选框),不让 CM6 再处理这些事件
    return true
  }
}

/**
 * 行内图片(widget 只出现一次,点击即还原成源码)。
 *
 * `from`/`to` 是它在文档里的范围:点一下就**把光标放进这个范围**,决策层随即
 * 还原成 markdown 源码。没有这一条时,只有点到图片**右边那一点点**正文才有效
 * (点图片本身 CM6 什么都不做)——用户实测"公式/图片点不动"就是这个原因。
 */
class ImageWidget extends WidgetType {
  constructor(
    readonly url: string,
    readonly alt: string,
    readonly from: number,
    readonly to: number,
    /** 鼠标悬停提示('点击展开源码');由外壳按界面语言传入,默认英文兜底。 */
    readonly expandTitle: string = 'Click to show source',
    /** 阅读态:图片只展示,点击不再把光标送进源码/展开 markdown。 */
    readonly readOnly: boolean = false,
  ) {
    super()
  }

  eq(other: ImageWidget): boolean {
    return (
      other.url === this.url &&
      other.alt === this.alt &&
      other.from === this.from &&
      other.expandTitle === this.expandTitle &&
      other.readOnly === this.readOnly
    )
  }

  toDOM(view: EditorView): HTMLElement {
    // 图片 DOM(含尺寸预留与图题渲染)收敛在 editor/image-node.ts ——
    // 回退装饰层里的同款 widget 也用它,免得"改一处漏一处"。
    const wrap = imageNode(this.url, this.alt)
    if (!this.readOnly) {
      wrap.title = this.expandTitle
      clickToReveal(wrap, view, this.from)
    }
    return wrap
  }

  ignoreEvent(): boolean {
    // widget 内部有自己的交互(输入框/复选框),不让 CM6 再处理这些事件
    return true
  }
}

/** 把"点 widget = 光标进入它的范围"这件事收敛到一处(widget 自己派发,不依赖 CM6)。 */
function clickToReveal(dom: HTMLElement, view: EditorView, from: number): void {
  dom.addEventListener('mousedown', (event) => {
    event.preventDefault()
    event.stopPropagation()
    view.dispatch({ selection: { anchor: Math.min(from, view.state.doc.length) } })
    view.focus()
  })
}

/** 选区(标准化成 from <= to)。 */
function selectionRanges(state: EditorState): Array<{ from: number; to: number }> {
  return state.selection.ranges.map((range) => ({
    from: Math.min(range.from, range.to),
    to: Math.max(range.from, range.to),
  }))
}

/** 构建装饰集(决策层给描述,这里只翻译)。 */
export function decorateFromTree(
  view: EditorView,
  documentPath: string | null,
  getKnownTitles?: () => Set<string>,
  sourceMode: boolean = isSourceMode(),
  /** widget 提示文案(图片/行内公式的 title);不传用英文兜底。 */
  expandTitle?: string,
  /**
   * 阅读态:选区**不还原源码**(`reveal:false`),点击图片/公式不再派发选区。
   * 与可编辑预览共用同一套决策层/装饰,只是关掉"光标进去就展开"。
   */
  readOnly: boolean = false,
): DecorationSet {
  const state = view.state
  // 源码模式:一个装饰都不加(看到的就是磁盘上的纯 markdown);模式按**编辑器**传入
  if (sourceMode) return Decoration.none
  // 全量解析(带 timeout 兜底:解析不出来就当没装饰,绝不阻塞输入)
  const tree = ensureSyntaxTree(state, state.doc.length, 60)
  if (tree === null) return Decoration.none
  const text = state.doc.toString()
  const descriptions = decideDecorations({
    tree,
    text,
    selection: selectionRanges(state),
    knownTitles: getKnownTitles?.() ?? new Set<string>(),
    // Typora 式:光标进入时**行内标记与公式**展开成源码;表格/代码块/图片这类块级
    // 结构由 StateField 的 widget 兜住,永远保持渲染(不是所有都展开,也不是都不展开)
    // 阅读态不还原:选区/查找/点击都不该把正文翻回源码。
    reveal: !readOnly,
  })
  const ranges = []
  for (const description of descriptions) {
    const from = Math.max(0, Math.min(description.from, state.doc.length))
    const to = Math.max(from, Math.min(description.to, state.doc.length))
    if (description.kind === LINE) {
      ranges.push((Decoration.line({ class: LINE_CLASS[description.cls ?? ''] ?? 'dsh-cm-dim' }) as Decoration).range(from))
      continue
    }
    if (description.kind === HIDE) {
      if (to > from) ranges.push(Decoration.replace({}).range(from, to))
      continue
    }
    if (description.kind === MARK) {
      ranges.push(Decoration.mark({ class: MARK_CLASS[description.cls ?? ''] ?? 'dsh-cm-dim' }).range(from, to))
      continue
    }
    if (description.kind === WIDGET) {
      if (description.widget === 'bullet') {
        ranges.push(Decoration.replace({ widget: new BulletWidget() }).range(from, to))
      } else if (description.widget === 'task') {
        const checked = description.data?.checked === true
        ranges.push(Decoration.replace({ widget: new TaskWidget(checked, from, to, readOnly) }).range(from, to))
      } else if (description.widget === 'math') {
        ranges.push(
          Decoration.replace({ widget: new MathWidget(String(description.data?.tex ?? ''), from, to, expandTitle, readOnly) }).range(from, to),
        )
      } else if (description.widget === 'image') {
        const destination = String(description.data?.destination ?? '')
        const url = resolveImageUrl(documentPath, destination)
        if (url !== undefined) {
          ranges.push(
            Decoration.replace({ widget: new ImageWidget(url, String(description.data?.alt ?? ''), from, to, expandTitle, readOnly) }).range(from, to),
          )
        }
      }
    }
  }
  return RangeSet.of(ranges, true)
}

/** ViewPlugin 包装。 */
export function treeDecorations(documentPath: string | null, getKnownTitles?: () => Set<string>): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet

      constructor(view: EditorView) {
        this.decorations = decorateFromTree(view, documentPath, getKnownTitles)
      }

      update(update: ViewUpdate): void {
        if (update.docChanged || update.selectionSet || update.viewportChanged) {
          this.decorations = decorateFromTree(update.view, documentPath, getKnownTitles)
        }
      }
    },
    { decorations: (plugin) => plugin.decorations },
  )
}


/**
 * 公式 widget:Temml 把 TeX 渲染成 **MathML**(浏览器原生渲染,不需要外部字体 —— 这也是
 * 这里选 Temml 而不是 KaTeX 的原因:KaTeX 依赖自带字体文件,插件里没法可靠提供)。
 */
class MathWidget extends WidgetType {
  constructor(
    readonly tex: string,
    readonly from: number,
    readonly to: number,
    /** 鼠标悬停提示('点击展开源码');由外壳按界面语言传入,默认英文兜底。 */
    readonly expandTitle: string = 'Click to show source',
    /** 阅读态:公式只展示,点击不再把光标送进源码/展开 markdown。 */
    readonly readOnly: boolean = false,
  ) {
    super()
  }

  eq(other: MathWidget): boolean {
    return (
      other.tex === this.tex &&
      other.from === this.from &&
      other.expandTitle === this.expandTitle &&
      other.readOnly === this.readOnly
    )
  }

  toDOM(view: EditorView): HTMLElement {
    const span = document.createElement('span')
    span.className = 'dsh-cm-math'
    try {
      span.innerHTML = temml.renderToString(this.tex, { throwOnError: false })
    } catch {
      span.textContent = this.tex
    }
    // 点公式任意位置 → 光标进入公式范围 → 决策层还原成 `$…$` 源码
    if (!this.readOnly) {
      span.title = this.expandTitle
      clickToReveal(span, view, this.from)
    }
    return span
  }

  ignoreEvent(): boolean {
    // widget 内部有自己的交互(输入框/复选框),不让 CM6 再处理这些事件
    return true
  }
}
