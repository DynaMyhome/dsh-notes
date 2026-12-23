import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from '../scripts/node_modules/esbuild/lib/main.js'

/**
 * 阅读态的**可执行行为测试**(直接跑生产装配,不是另写一份假实现)。
 *
 * 没有 jsdom/Playwright:用 esbuild 把 `src/client/editor/setup.ts` 等打包到 OS 临时目录,
 * 在 Node 里调用导出的 `createEditorState` 得到**真实的 CM6 状态**(含生产扩展:
 * readOnly / editable(false) / transactionFilter / 装饰管线),然后:
 *   1. 直接 update 文档事务,验证阅读态拒绝 typing/paste/drop/IME/undo/redo/格式化/替换;
 *   2. 验证纯选区事务仍放行、带 `externalSync` 标注的磁盘写入仍放行(外部同步不被卡死);
 *   3. 验证预览/源码态仍可编辑、默认仍是预览(旧行为);
 *   4. 调用真实的 `decorateFromTree` / `buildTableDecorations`,验证选区不还原源码、
 *      widget 在阅读态带 readOnly(复选框禁用/图片公式不点开/代码卡不点进/表格不建输入框)。
 *
 * 局限(如实记录):EditorView 的 DOM 事件(真实键盘/鼠标/IME)需要浏览器,不在本测试里;
 * 它们由 CM6 的 contenteditable=false + state.readOnly 拦截,无标注 dispatch 再由
 * transactionFilter 兜底。DOM 级验证见交付报告里的隔离 fixture/live 范围。
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const dir = await mkdtemp(join(tmpdir(), 'dsh-notes-reading-state-'))
const outfile = join(dir, 'probe.mjs')
await build({
  absWorkingDir: root,
  stdin: {
    resolveDir: root,
    loader: 'ts',
    contents: [
      "export { createEditorState, allowEditorTransaction, externalSync } from './src/client/editor/setup.ts'",
      "export { decorateFromTree } from './src/client/editor/decorate.ts'",
      "export { buildTableDecorations, DEFAULT_WIDGET_STRINGS } from './src/client/editor/table.ts'",
      "export { EditorState } from '@codemirror/state'",
      "export { EditorView } from '@codemirror/view'",
    ].join('\n'),
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  nodePaths: [join(root, 'scripts/node_modules')],
  outfile,
  logLevel: 'silent',
})
const probe = await import(pathToFileURL(outfile).href)
after(() => rm(dir, { recursive: true, force: true }))

const { createEditorState, allowEditorTransaction, externalSync, decorateFromTree, buildTableDecorations, DEFAULT_WIDGET_STRINGS, EditorState, EditorView } = probe

/** 最小生产配置(无 React、无 DOM)。 */
function stateFor(doc, mode, extra = {}) {
  return createEditorState({
    doc,
    documentPath: extra.documentPath ?? null,
    onChange: extra.onChange ?? (() => {}),
    onSave: extra.onSave ?? (() => {}),
    onImageFile: extra.onImageFile,
    onWikiLink: () => {},
    mode,
    ...(extra.sourceMode === undefined ? {} : { sourceMode: extra.sourceMode }),
    ...(extra.sessionId === undefined ? {} : { sessionId: extra.sessionId }),
    ...(extra.workspaceKey === undefined ? {} : { workspaceKey: extra.workspaceKey }),
  })
}

/** 取出 DecorationSet 所有 range(from/to/装饰值)。 */
function rangesOf(set, length) {
  const out = []
  set.between(0, Math.max(1, length), (from, to, value) => out.push({ from, to, value }))
  return out
}

const DOC = [
  '# Title',
  '',
  '**bold** and [link](https://example.com) and `code`',
  '',
  '- [ ] task item',
  '',
  '![alt](https://example.com/a.png)',
  '',
  'Inline math $a^2+b^2$ here.',
  '',
  '```js',
  'const a = 1',
  '```',
  '',
  '| Col A | Col B |',
  '| --- | --- |',
  '| 1 | 2 |',
  '',
].join('\n')

test('阅读态是真实只读的 CM6 状态:readOnly=true 且 editable=false', () => {
  const state = stateFor(DOC, 'reading')
  assert.equal(state.readOnly, true, 'EditorState.readOnly 必须为 true(搜索面板据此隐藏替换、内置输入处理器据此拒绝)')
  assert.equal(state.facet(EditorView.editable), false, 'EditorView.editable=false(contenteditable=false,不是可写编辑器)')
  assert.equal(state.doc.toString(), DOC)
})

test('阅读态:typing / paste / drop / IME / undo / redo / 格式快捷键 / 表格末格追加 / 整篇替换改不了文档', () => {
  const state = stateFor(DOC, 'reading')
  const attempts = [
    ['typing', { changes: { from: 0, insert: 'TYPED' }, userEvent: 'input.type' }],
    ['paste', { changes: { from: 0, to: 5, insert: 'PASTED' }, userEvent: 'input.paste' }],
    ['drop', { changes: { from: 0, insert: 'DROPPED' }, userEvent: 'input.drop' }],
    ['IME composition', { changes: { from: 8, to: 13, insert: '输入' }, userEvent: 'input.type.compose' }],
    ['undo', { changes: { from: 0, to: 6, insert: '' }, userEvent: 'undo' }],
    ['redo', { changes: { from: 0, insert: 'redo' }, userEvent: 'redo' }],
    ['format bold (Mod-b)', { changes: { from: 2, to: 7, insert: '**bold**' }, userEvent: 'input.format' }],
    ['heading (Mod-1)', { changes: { from: lineStart(DOC, '# Title'), to: lineStart(DOC, '# Title') + 7, insert: '# Title' } }],
    ['table Tab append row', { changes: { from: DOC.length, insert: '\n|  |  |' }, userEvent: 'input.type' }],
    ['search replace all', { changes: { from: 0, to: DOC.length, insert: 'replaced' }, userEvent: 'input.replace.all' }],
    ['plain dispatch', { changes: { from: DOC.length, insert: 'x' } }],
  ]
  for (const [label, spec] of attempts) {
    const result = state.update(spec).state
    assert.equal(result.doc.toString(), DOC, `${label} 不得改文档`)
    assert.equal(result.readOnly, true, `${label} 之后仍是阅读态`)
    assert.equal(result.facet(EditorView.editable), false)
  }
  assert.equal(DOC.length > 0, true)
})

test('阅读态:纯选区(点击/查找命中/大纲跳转)和滚动类事务仍放行,不要求 externalSync', () => {
  const state = stateFor(DOC, 'reading')
  const moved = state.update({ selection: { anchor: 9, head: 4 } }).state
  assert.equal(moved.doc.toString(), DOC, '选区事务不改文档')
  assert.equal(moved.selection.main.anchor, 9)
  assert.equal(moved.selection.main.head, 4)
  assert.equal(moved.readOnly, true)
  // 纯选择事务不会把文档标脏(没有 docChanged)
  let changes = 0
  const counted = stateFor(DOC, 'reading', { onChange: () => { changes += 1 } })
  counted.update({ selection: { anchor: 3 } })
  assert.equal(changes, 0)
})

test('阅读态:带外部同步标注的写入仍被放行(外部重载/历史恢复不被只读卡死),且不会变成可编辑', () => {
  const state = stateFor(DOC, 'reading')
  const newDoc = '# External\n\nchanged on disk\n'
  const applied = state.update({ changes: { from: 0, to: DOC.length, insert: newDoc }, annotations: externalSync.of(true) }).state
  assert.equal(applied.doc.toString(), newDoc, '外部写入应成功')
  assert.equal(applied.readOnly, true, '外部载入之后仍是只读阅读态')
  assert.equal(applied.facet(EditorView.editable), false)
  // 外部标注必须是真的 true;明确标注 false 仍被挡
  const forged = state.update({ changes: { from: 0, insert: 'x' }, annotations: externalSync.of(false) }).state
  assert.equal(forged.doc.toString(), DOC, 'externalSync=false 不算外部写入')
  // 从外部状态继续尝试用户编辑 → 仍被挡
  const afterEdit = applied.update({ changes: { from: 0, insert: 'USER' }, userEvent: 'input.type' }).state
  assert.equal(afterEdit.doc.toString(), newDoc)
})

test('三态映射:默认(不传 mode)= 预览可编辑;preview/source 可编辑;仅 reading 只读', () => {
  const preview = stateFor('abc', undefined)
  assert.equal(preview.readOnly, false)
  assert.equal(preview.facet(EditorView.editable), true)
  assert.equal(preview.update({ changes: { from: 0, insert: 'X' }, userEvent: 'input.type' }).state.doc.toString(), 'Xabc')

  const explicitPreview = stateFor('abc', 'preview')
  assert.equal(explicitPreview.readOnly, false)
  assert.equal(explicitPreview.update({ changes: { from: 3, insert: '!' } }).state.doc.toString(), 'abc!')

  const source = stateFor('**abc**', 'source')
  assert.equal(source.readOnly, false)
  assert.equal(source.facet(EditorView.editable), true)
  assert.equal(source.update({ changes: { from: 0, insert: '#' } }).state.doc.toString(), '#**abc**', '源码态保持可编辑(旧行为)')

  // 旧 sourceMode 布尔回退映射:true → source,false → preview;都不会变成只读
  assert.equal(stateFor('abc', undefined, { sourceMode: true }).readOnly, false)
  assert.equal(stateFor('abc', undefined, { sourceMode: false }).readOnly, false)

  assert.equal(allowEditorTransaction(true, true, false), false)
  assert.equal(allowEditorTransaction(true, true, true), true)
  assert.equal(allowEditorTransaction(true, false, false), true)
  assert.equal(allowEditorTransaction(false, true, false), true)
})

test('装饰决策:阅读态下选区不再还原源码(加粗/链接/图片/公式保持渲染态),预览态旧行为不变', () => {
  // 选区落在 **bold** 内部
  const boldAt = DOC.indexOf('bold')
  const readingState = stateFor(DOC, 'reading').update({ selection: { anchor: boldAt + 1 } }).state
  const previewState = stateFor(DOC, 'preview').update({ selection: { anchor: boldAt + 1 } }).state
  const known = () => new Set(['Title'])

  const readDeco = decorateFromTree({ state: readingState }, null, known, false, undefined, true)
  const readRanges = rangesOf(readDeco, DOC.length)
  const previewDeco = decorateFromTree({ state: previewState }, null, known, false, undefined, false)
  const previewRanges = rangesOf(previewDeco, DOC.length)

  // 加粗标记 `**` 在阅读态仍隐藏(有 replace 装饰覆盖标记位置);预览态因为选区内要编辑 → 还原,不隐藏
  const markerStart = boldAt - 2
  const atMarker = (ranges) => ranges.filter((r) => r.from === markerStart && r.to === markerStart + 2 && r.value.widget == null && !r.value.spec?.class)
  assert.ok(atMarker(readRanges).length >= 1, '阅读态选区在加粗文字里时 `**` 仍应隐藏(不还原源码)')
  assert.equal(atMarker(previewRanges).length, 0, '预览态选区在加粗里时应还原 `**`(旧行为)')
  // 加粗的 mark 装饰两边都在
  assert.ok(readRanges.some((r) => r.value.spec?.class === 'dsh-cm-strong'))
  assert.ok(previewRanges.some((r) => r.value.spec?.class === 'dsh-cm-strong'))

  // 图片:选区落在图片语法内,阅读态仍是图片 widget(只读),预览态还原成 markdown 源码(无 widget)
  const imageAt = DOC.indexOf('![alt]')
  const imageLen = '![alt](https://example.com/a.png)'.length
  const readImageState = stateFor(DOC, 'reading').update({ selection: { anchor: imageAt + 3 } }).state
  const previewImageState = stateFor(DOC, 'preview').update({ selection: { anchor: imageAt + 3 } }).state
  const readImageRanges = rangesOf(decorateFromTree({ state: readImageState }, null, known, false, undefined, true), DOC.length)
  const previewImageRanges = rangesOf(decorateFromTree({ state: previewImageState }, null, known, false, undefined, false), DOC.length)
  const imageWidget = (ranges) => ranges.find((r) => r.from === imageAt && r.to === imageAt + imageLen && r.value.widget != null)
  assert.ok(imageWidget(readImageRanges), '阅读态图片保持为 widget')
  assert.equal(imageWidget(readImageRanges).value.widget.readOnly, true, '阅读态图片 widget 标记 readOnly')
  assert.equal(imageWidget(previewImageRanges), undefined, '预览态选区进入图片时还原成源码(旧行为)')

  // 行内公式:同样选区不展开源码;阅读态 MathWidget 只读
  const mathAt = DOC.indexOf('$a^2+b^2$')
  const mathLen = '$a^2+b^2$'.length
  const readMathState = stateFor(DOC, 'reading').update({ selection: { anchor: mathAt + 2 } }).state
  const previewMathState = stateFor(DOC, 'preview').update({ selection: { anchor: mathAt + 2 } }).state
  const readMathRanges = rangesOf(decorateFromTree({ state: readMathState }, null, known, false, undefined, true), DOC.length)
  const previewMathRanges = rangesOf(decorateFromTree({ state: previewMathState }, null, known, false, undefined, false), DOC.length)
  const mathWidget = (ranges) => ranges.find((r) => r.from === mathAt && r.to === mathAt + mathLen && r.value.widget != null)
  assert.ok(mathWidget(readMathRanges), '阅读态公式保持为 widget')
  assert.equal(mathWidget(readMathRanges).value.widget.readOnly, true)
  assert.equal(mathWidget(previewMathRanges), undefined, '预览态选区进入公式时展开源码(旧行为)')

  // 任务复选框:widget 在阅读态 readOnly=true、预览态=false(点击切换只在可编辑态)
  const taskAt = DOC.indexOf('[ ]')
  const taskWidgetOf = (ranges) => ranges.find((r) => r.from === taskAt && r.to === taskAt + 3 && r.value.widget != null)
  assert.equal(taskWidgetOf(readRanges).value.widget.readOnly, true, '阅读态复选框禁用')
  assert.equal(taskWidgetOf(previewRanges).value.widget.readOnly, false, '预览态复选框仍可点')
  assert.equal(taskWidgetOf(readRanges).value.widget.checked, false)
})

test('块级 widget(表格/代码卡/公式/元数据):阅读态选区不展开源码、widget.readOnly=true;预览态原行为', () => {
  const doc = [
    '---',
    'dsh-note-id: n_demo',
    '---',
    '',
    '```js',
    'const a = 1',
    '```',
    '',
    '$$',
    'x^2 + y^2',
    '$$',
    '',
    '| Col A | Col B |',
    '| --- | --- |',
    '| 1 | 2 |',
    '',
  ].join('\n')
  const known = () => new Set()

  // 选区落进 frontmatter:预览态会展开源码(不生成 FrontmatterWidget);阅读态仍收成只读 chip
  const frontState = (mode) => stateFor(doc, mode).update({ selection: { anchor: 3 } }).state
  const frontWidget = (ranges) => ranges.find((r) => r.from === 0 && r.value.widget != null)
  const readFront = rangesOf(buildTableDecorations(frontState('reading'), false, DEFAULT_WIDGET_STRINGS, known, undefined, true), doc.length)
  const prevFront = rangesOf(buildTableDecorations(frontState('preview'), false, DEFAULT_WIDGET_STRINGS, known, undefined, false), doc.length)
  assert.ok(frontWidget(readFront), '阅读态元数据始终是 chip')
  assert.equal(frontWidget(readFront).value.widget.readOnly, true)
  assert.equal(frontWidget(prevFront), undefined, '预览态选区进入 frontmatter 时展开源码(旧行为)')

  // 选区落进代码块:预览态收起卡片显示源码;阅读态仍是只读代码卡(复制保留、不能改语言/不能点进正文)
  const codeStart = doc.indexOf('```js')
  const codeEnd = doc.indexOf('\n\n', codeStart)
  const codeState = (mode) => stateFor(doc, mode).update({ selection: { anchor: codeStart + 5 } }).state
  const codeWidget = (ranges) => ranges.find((r) => r.from === codeStart && r.to === codeEnd && r.value.widget != null)
  const readCode = rangesOf(buildTableDecorations(codeState('reading'), false, DEFAULT_WIDGET_STRINGS, known, undefined, true), doc.length)
  const prevCode = rangesOf(buildTableDecorations(codeState('preview'), false, DEFAULT_WIDGET_STRINGS, known, undefined, false), doc.length)
  assert.ok(codeWidget(readCode), '阅读态代码块始终是卡片')
  assert.equal(codeWidget(readCode).value.widget.readOnly, true)
  assert.equal(codeWidget(prevCode), undefined, '预览态光标进代码块时展开源码(旧行为)')

  // 选区落进块级公式:预览态展开 `$$…$$`;阅读态仍是只读公式 widget
  const mathStart = doc.indexOf('$$\nx^2')
  const mathEnd = doc.indexOf('\n\n', mathStart)
  const blockMathState = (mode) => stateFor(doc, mode).update({ selection: { anchor: mathStart + 4 } }).state
  const mathWidget = (ranges) => ranges.find((r) => r.from === mathStart && r.to === mathEnd && r.value.widget != null)
  const readMath = rangesOf(buildTableDecorations(blockMathState('reading'), false, DEFAULT_WIDGET_STRINGS, known, undefined, true), doc.length)
  const prevMath = rangesOf(buildTableDecorations(blockMathState('preview'), false, DEFAULT_WIDGET_STRINGS, known, undefined, false), doc.length)
  assert.ok(mathWidget(readMath), '阅读态块级公式始终渲染')
  assert.equal(mathWidget(readMath).value.widget.readOnly, true)
  assert.equal(mathWidget(prevMath), undefined, '预览态选区进入块级公式时展开源码(旧行为)')

  // 表格:选区落进单元格;阅读态 widget readOnly=true(不创建 input);预览态 false(可编辑旧行为)
  const tableStart = doc.indexOf('| Col A |')
  const tableState = { state: stateFor(doc, 'reading').update({ selection: { anchor: tableStart + 3 } }).state }
  const tableWidgetOf = (ranges) => ranges.find((r) => r.from === tableStart && r.value.widget != null)
  const readTable = rangesOf(buildTableDecorations(tableState.state, false, DEFAULT_WIDGET_STRINGS, known, undefined, true), doc.length)
  const prevTable = rangesOf(buildTableDecorations(stateFor(doc, 'preview').update({ selection: { anchor: tableStart + 3 } }).state, false, DEFAULT_WIDGET_STRINGS, known, undefined, false), doc.length)
  assert.ok(tableWidgetOf(readTable), '阅读态表格仍然是真 <table> widget')
  assert.equal(tableWidgetOf(readTable).value.widget.readOnly, true)
  assert.equal(tableWidgetOf(prevTable).value.widget.readOnly, false)

  // 源码态:块级装饰一个都不加(旧行为;按编辑器模式)
  const sourceState = stateFor(doc, 'source')
  assert.equal(buildTableDecorations(sourceState, true, DEFAULT_WIDGET_STRINGS, known, undefined, false).size, 0)

  // 网页演示(embed):阅读态仍渲染沙箱 iframe 的 widget(readOnly=true → 无「源码」按钮,
  // 刷新/新标签/拖高保留);选区进入围栏也不会展开源码(旧预览态会)。
  const embedDoc = ['```embed', 'C:/work/ws/demo.html', 'height: 160', '```', ''].join('\n')
  const embedCtx = { sessionId: 'fixture', workspaceKey: 'ws', documentPath: 'C:/work/ws/notes/a.md' }
  const embedWidgetOf = (ranges) => ranges.find((r) => r.from === 0 && r.to === embedDoc.length - 1 && r.value.widget != null)
  const readEmbed = rangesOf(
    buildTableDecorations(stateFor(embedDoc, 'reading'), false, DEFAULT_WIDGET_STRINGS, known, embedCtx, true),
    embedDoc.length,
  )
  const prevEmbed = rangesOf(
    buildTableDecorations(
      stateFor(embedDoc, 'preview').update({ selection: { anchor: 10 } }).state,
      false,
      DEFAULT_WIDGET_STRINGS,
      known,
      embedCtx,
      false,
    ),
    embedDoc.length,
  )
  assert.ok(embedWidgetOf(readEmbed), '阅读态 embed 围栏仍渲染为演示 widget')
  assert.equal(embedWidgetOf(readEmbed).value.widget.readOnly, true)
  assert.equal(embedWidgetOf(prevEmbed), undefined, '预览态选区进入 embed 围栏时展开源码(旧行为)')
})

/** 某一行在文档里的起始偏移。 */
function lineStart(text, needle) {
  const at = text.indexOf(needle)
  return at < 0 ? 0 : text.lastIndexOf('\n', at - 1) + 1
}
