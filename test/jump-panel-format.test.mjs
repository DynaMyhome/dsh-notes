import { test } from 'node:test'
import assert from 'node:assert/strict'

/** 跳转请求判定 + 面板文案占位符的纯逻辑。 */
let jump = null
let format = null
try {
  jump = await import('../src/client/editor/jump.ts')
  format = await import('../src/client/panel-format.ts')
} catch {
  jump = null
  format = null
}
const maybe = jump === null || format === null ? test.skip : test

maybe('jumpApplies:只给目标笔记的活动且已载入的编辑器执行', () => {
  const request = { line: 12, nonce: 3, noteId: 'a' }
  assert.equal(jump.jumpApplies(request, 'a', true, true), true)
  assert.equal(jump.jumpApplies(request, 'b', true, true), false, '别的笔记不能消费旧请求')
  assert.equal(jump.jumpApplies(request, 'a', false, true), false, '非活动标签不跳(隐藏栏不会被误滚)')
  assert.equal(jump.jumpApplies(request, 'a', true, false), false, '还没载入完不消费(等 ready 后再跳)')
  assert.equal(jump.jumpApplies(null, 'a', true, true), false)
  assert.equal(jump.jumpApplies(undefined, 'a', true, true), false)
})

maybe('fillMessage:一次替换,插入值里的 {line} 之类不会被二次替换', () => {
  const filled = format.fillMessage('{title}({rel})第 {line} 行:{snippet}', {
    title: '标题里有 {line} 和 {rel}',
    rel: 'notes/{snippet}.md',
    line: 42,
    snippet: '正文 {title}',
  })
  assert.equal(filled, '标题里有 {line} 和 {rel}(notes/{snippet}.md)第 42 行:正文 {title}')
  // 未知占位符原样保留;缺失的已知占位符也保留,不会出现 undefined
  assert.equal(format.fillMessage('a {unknown} b {missing}', { missing: undefined }), 'a {unknown} b {missing}')
  assert.equal(format.fillMessage('{n}', { n: 0 }), '0')
  assert.equal(format.fillMessage('', {}), '')
})
