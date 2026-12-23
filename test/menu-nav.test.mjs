import { test } from 'node:test'
import assert from 'node:assert/strict'

import { menuNavTarget } from '../src/client/menu-nav.ts'

/**
 * 编辑器动作菜单的键盘导航纯函数。
 * 方向键循环、Home/End 直达首尾;焦点还不在任何项上时(-1)从合适的一端进入。
 */

test('menuNavTarget: ArrowDown / ArrowUp 循环移动', () => {
  assert.equal(menuNavTarget(0, 3, 'ArrowDown'), 1)
  assert.equal(menuNavTarget(1, 3, 'ArrowDown'), 2)
  assert.equal(menuNavTarget(2, 3, 'ArrowDown'), 0, '到底后回到第一项')
  assert.equal(menuNavTarget(0, 3, 'ArrowUp'), 2, '第一项向上回到最后一项')
  assert.equal(menuNavTarget(2, 3, 'ArrowUp'), 1)
})

test('menuNavTarget: Home / End', () => {
  assert.equal(menuNavTarget(2, 5, 'Home'), 0)
  assert.equal(menuNavTarget(1, 5, 'End'), 4)
})

test('menuNavTarget: 焦点不在菜单项上时(-1 或越界)从端点进入', () => {
  assert.equal(menuNavTarget(-1, 4, 'ArrowDown'), 0)
  assert.equal(menuNavTarget(-1, 4, 'ArrowUp'), 3)
  assert.equal(menuNavTarget(99, 4, 'ArrowDown'), 0)
  assert.equal(menuNavTarget(-5, 4, 'ArrowUp'), 3)
  assert.equal(menuNavTarget(-1, 4, 'Home'), 0)
  assert.equal(menuNavTarget(-1, 4, 'End'), 3)
})

test('menuNavTarget: 非导航键 / 空菜单返回 null(不吞普通按键)', () => {
  assert.equal(menuNavTarget(0, 3, 'Enter'), null)
  assert.equal(menuNavTarget(0, 3, 'a'), null)
  assert.equal(menuNavTarget(0, 0, 'ArrowDown'), null)
  assert.equal(menuNavTarget(0, 0, 'End'), null)
  assert.equal(menuNavTarget(0, -1, 'ArrowUp'), null)
})

test('menuNavTarget: 单项菜单上下键原地不动', () => {
  assert.equal(menuNavTarget(0, 1, 'ArrowDown'), 0)
  assert.equal(menuNavTarget(0, 1, 'ArrowUp'), 0)
})
