import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  HEADING_LEVELS,
  INSERT_MENU_GROUPS,
  MORE_MENU_GROUPS,
  PRIMARY_TOOLBAR_ACTIONS,
} from '../src/client/editor/toolbar-model.ts'

/**
 * 工具栏纯模型(编辑区工具栏的「插入 / 更多」菜单由它生成)。
 *
 * 这是保留式优化的守卫:旧工具栏 22 个动作必须全部仍可达,两个菜单覆盖所有
 * 插入类动作(窄到「插入」按钮收起时「更多」仍是完整入口),同组不重复。
 */

/** 旧工具栏的 22 个动作(README v0.8.0:其余整篇动作另算)。 */
const LEGACY_TOOLBAR_ACTIONS = [
  'undo', 'redo', 'heading', 'bold', 'italic', 'strike', 'highlight', 'code',
  'list', 'orderedList', 'taskList', 'indent', 'outdent', 'quote', 'codeBlock',
  'hr', 'link', 'image', 'embed', 'table', 'math', 'wiki',
]

const INSERT_ACTIONS = ['link', 'image', 'embed', 'table', 'math', 'wiki']

const menuActions = (groups) => groups.flatMap((group) => group.actions)
const allMenuActions = () => [...menuActions(INSERT_MENU_GROUPS), ...menuActions(MORE_MENU_GROUPS)]

test('旧工具栏 22 个动作一个都不丢', () => {
  assert.equal(LEGACY_TOOLBAR_ACTIONS.length, 22)
  const covered = new Set([...PRIMARY_TOOLBAR_ACTIONS, ...allMenuActions().filter((id) => id !== 'history'), 'heading'])
  for (const id of LEGACY_TOOLBAR_ACTIONS) {
    assert.equal(covered.has(id), true, `动作 ${id} 既不在常显按钮里,也不在任何菜单里`)
  }
  // 反向:模型里不要混进不存在的旧动作(history 是文档级动作,单独放行)
  const known = new Set(LEGACY_TOOLBAR_ACTIONS)
  for (const id of covered) assert.equal(known.has(id), true, `模型多出了动作 ${id}`)
  assert.equal(covered.size, 22, '22 个动作刚好全覆盖,没有遗漏')
})

test('标题级别:正文 + H1–H6 共 7 档,正文在前', () => {
  assert.deepEqual([...HEADING_LEVELS], [0, 1, 2, 3, 4, 5, 6])
})

test('「插入」与「更多」都覆盖所有插入类动作', () => {
  const insert = new Set(menuActions(INSERT_MENU_GROUPS))
  const more = new Set(menuActions(MORE_MENU_GROUPS))
  for (const id of INSERT_ACTIONS) {
    assert.equal(insert.has(id), true, `插入菜单缺 ${id}`)
    assert.equal(more.has(id), true, `更多菜单缺 ${id}(窄栏收起「插入」按钮后就没入口了)`)
  }
  // 代码块 / 分隔线属于插入类,窄栏也能在「更多」的段落分组找到
  assert.equal(more.has('codeBlock'), true)
  assert.equal(more.has('hr'), true)
})

test('「更多」是完整命令面板:包含格式 / 标题 / 段落 / 插入 / 历史版本,且同组无重复', () => {
  assert.deepEqual(MORE_MENU_GROUPS.map((group) => group.id), ['format', 'heading', 'paragraph', 'insert', 'document'])
  assert.equal(menuActions(MORE_MENU_GROUPS).includes('history'), true)
  // 超窄栏会把撤销/重做直接按钮收起,它们也必须在「更多」里
  assert.equal(menuActions(MORE_MENU_GROUPS).includes('undo'), true)
  assert.equal(menuActions(MORE_MENU_GROUPS).includes('redo'), true)
  for (const group of [...INSERT_MENU_GROUPS, ...MORE_MENU_GROUPS]) {
    assert.equal(new Set(group.actions).size, group.actions.length, `分组 ${group.id} 里有重复动作`)
  }
})

test('常显按钮只放高频核心动作(窄栏里其余靠菜单,不靠横向滚动)', () => {
  assert.deepEqual([...PRIMARY_TOOLBAR_ACTIONS], ['undo', 'redo', 'bold', 'italic'])
})
