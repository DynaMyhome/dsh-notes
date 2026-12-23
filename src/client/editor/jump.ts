/**
 * 「打开笔记并跳到某一行」的请求模型(纯类型/纯判定,无 React/DOM)。
 *
 * `noteId` 是必需的:大纲跳转、搜索命中、反链跳转都点明目标笔记。这样旧请求
 * **不会**被新打开的其它笔记误消费,也不会在切工作区后落到新工作区的同名位置。
 */

/** 跳转请求(`nonce` 单调递增,一次请求只消费一次)。 */
export interface JumpRequest {
  line: number
  nonce: number
  noteId: string
}

/**
 * 这个跳转此刻该不该交给某个编辑器执行。
 * @param jump - 请求(可为 null)。
 * @param noteId - 该编辑器承载的笔记 id。
 * @param active - 该编辑器是不是它所在栏的活动标签。
 * @param ready - 笔记是否已载入并可操作(`editorRef` 已挂上)。
 * @returns 是否执行。
 */
export function jumpApplies(
  jump: JumpRequest | null | undefined,
  noteId: string,
  active: boolean,
  ready: boolean,
): boolean {
  return jump !== null && jump !== undefined && active === true && ready === true && jump.noteId === noteId
}
