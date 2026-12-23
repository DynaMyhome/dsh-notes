/**
 * 编辑模式(模块级单例 + 三态类型)。
 *
 * - `preview`(默认):Typora 式 —— **标记一律隐藏**(`#`、`>`、`-`、`**`、`|` 都看不见),
 *   文字照样直接编辑;光标进入时还原源码标记。
 * - `source`:源码模式 —— 完全不生成装饰,看到的就是磁盘上的纯 markdown。
 * - `reading`:阅读模式 —— 同一份 CM6 文档 + 同一套预览装饰/渲染管线,但**只读**:
 *   不展开源码、不接收用户编辑,排版更安静(见 setup.ts 的阅读扩展与 styles.ts)。
 *
 * 放模块级而不是 React state:装饰层(决策层/StateField)都在编辑器的扩展里,
 * 切模式时由外壳重建编辑器,读这个标志即可。三态本身由外壳按栏持久化
 * (见 editor/tabs.ts 的 `PaneState.mode`),这里只做规范化/映射,不存用户设置。
 */

/** 每栏的编辑器模式(三态)。 */
export type EditorMode = 'reading' | 'preview' | 'source'

/** 三态(顺序 = 界面里分段按钮的顺序:阅读 / 预览 / 源码)。 */
export const EDITOR_MODES: readonly EditorMode[] = ['reading', 'preview', 'source']

/** 旧布局/旧调用方没给模式时的默认值(保持原行为 = 可编辑预览)。 */
export const DEFAULT_EDITOR_MODE: EditorMode = 'preview'

/** 模式 → 分段按钮文案键(中文/英文都在 main.tsx 的字典里)。 */
export const EDITOR_MODE_LABEL_KEYS: Record<EditorMode, string> = {
  reading: 'editor.modeReadingShort',
  preview: 'editor.modePreviewShort',
  source: 'editor.modeSourceShort',
}

/** 模式 → 标题/aria-label 键(说清楚能不能编辑)。 */
export const EDITOR_MODE_TITLE_KEYS: Record<EditorMode, string> = {
  reading: 'editor.modeReading',
  preview: 'editor.modePreview',
  source: 'editor.modeSource',
}

/**
 * 把任意外部输入(旧 localStorage、未知字符串、undefined)规范成三态之一。
 * 不认识的/缺失的一律回到 `preview` —— 老用户打开的仍是原来的可编辑预览。
 * @param value - 存储/调用方给的值。
 * @returns 合法模式。
 */
export function normalizeEditorMode(value: unknown): EditorMode {
  return value === 'reading' || value === 'preview' || value === 'source' ? value : DEFAULT_EDITOR_MODE
}

/** 是不是合法三态值(用于区分"有 mode 字段"与旧数据里的 sourceMode)。 */
export function isEditorMode(value: unknown): value is EditorMode {
  return value === 'reading' || value === 'preview' || value === 'source'
}

/**
 * 旧的两态契约(`sourceMode: boolean`)→ 三态。
 * 旧数据里没有阅读态,所以 `true → source`,`false/缺失 → preview`。
 * @param sourceMode - 旧字段。
 * @returns 三态。
 */
export function modeFromSourceMode(sourceMode: unknown): EditorMode {
  return sourceMode === true ? 'source' : 'preview'
}

/** 三态 → 旧的 `sourceMode` 布尔值(模块级回退/旧装饰构建器只认这个)。 */
export function sourceModeOf(mode: EditorMode): boolean {
  return mode === 'source'
}

/** 是不是只读阅读态。 */
export function isReadingMode(mode: EditorMode): boolean {
  return mode === 'reading'
}

/** 是不是可编辑态(预览/源码)。 */
export function isEditableMode(mode: EditorMode): boolean {
  return mode !== 'reading'
}

/** 当前是否源码模式(模块级回退:@deprecated 新代码按编辑器显式传 mode)。 */
let sourceMode = false

/** 读模式。 */
export function isSourceMode(): boolean {
  return sourceMode
}

/** 设模式(切完由外壳重建编辑器使装饰生效)。 */
export function setSourceMode(value: boolean): void {
  sourceMode = value
}
