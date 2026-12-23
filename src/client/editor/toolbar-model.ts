/**
 * 工具栏菜单模型(纯数据,无 React/DOM)。
 *
 * 窄侧栏里工具栏不能靠横向滚动塞下 22 个按钮:
 *   - **常显**:撤销/重做、粗体/斜体(容器够宽时还会露出标题 H▾;浮动由 styles.ts 的容器查询决定);
 *   - **插入 ▾**:链接、图片、网页演示、表格、公式、双链、代码块、分隔线;
 *   - **更多 ▾**:文本格式、标题、段落、插入(窄到没有「插入」按钮时的完整入口)、历史版本。
 *
 * 这里只列「有哪些动作、进哪个菜单」;具体执行(apply / openPopover)由 EditorPane 提供。
 * 单测(`test/editor-toolbar-model.test.mjs`)守着:**旧工具栏 22 个动作一个都不能丢**,
 * 且两个菜单在任何宽度下都仍然覆盖所有插入类动作。
 */

/** 工具栏上的写作动作 id(与旧工具栏的 22 键一一对应;heading 另有 H▾ 按钮 + 菜单胶囊)。 */
export type EditorActionId =
  | 'undo'
  | 'redo'
  | 'bold'
  | 'italic'
  | 'strike'
  | 'highlight'
  | 'code'
  | 'list'
  | 'orderedList'
  | 'taskList'
  | 'indent'
  | 'outdent'
  | 'quote'
  | 'codeBlock'
  | 'hr'
  | 'link'
  | 'image'
  | 'embed'
  | 'table'
  | 'math'
  | 'wiki'

/** 菜单里的动作 id:工具栏动作 + 「历史版本」(文档级动作,只在「更多」里)。 */
export type ToolbarMenuActionId = EditorActionId | 'history'

/** 菜单分组 id。 */
export type ToolbarMenuGroupId = 'format' | 'heading' | 'paragraph' | 'insert' | 'document'

/** 一个菜单分组。`heading` 分组的 actions 为空:由 H1–H6 + 正文的紧 capsules 渲染。 */
export interface ToolbarMenuGroup {
  id: ToolbarMenuGroupId
  actions: ToolbarMenuActionId[]
}

/** 始终直接显示的图标动作(窄到放不下时由容器查询把整组收进「更多」)。 */
export const PRIMARY_TOOLBAR_ACTIONS: readonly EditorActionId[] = ['undo', 'redo', 'bold', 'italic']

/** 标题级别胶囊的顺序:正文在前,再 H1–H6。 */
export const HEADING_LEVELS: readonly number[] = [0, 1, 2, 3, 4, 5, 6]

/** 「插入」菜单:只放插入类动作(窄到「插入」按钮隐藏时,「更多」里也有同一组)。 */
export const INSERT_MENU_GROUPS: readonly ToolbarMenuGroup[] = [
  { id: 'insert', actions: ['link', 'image', 'embed', 'table', 'math', 'wiki', 'codeBlock', 'hr'] },
]

/** 「更多」菜单:完整的编辑命令面板(分组清楚、每项都有文字标签)。 */
export const MORE_MENU_GROUPS: readonly ToolbarMenuGroup[] = [
  // 撤销/重做也在「更多」里:超窄栏(<260px,连大字号的 1.5× 也放得下)会收起直接按钮。
  { id: 'format', actions: ['undo', 'redo', 'bold', 'italic', 'strike', 'highlight', 'code'] },
  { id: 'heading', actions: [] },
  {
    id: 'paragraph',
    actions: ['list', 'orderedList', 'taskList', 'indent', 'outdent', 'quote', 'codeBlock', 'hr'],
  },
  { id: 'insert', actions: ['link', 'image', 'embed', 'table', 'math', 'wiki'] },
  { id: 'document', actions: ['history'] },
]
