import { test } from 'node:test'
import assert from 'node:assert/strict'

/**
 * 阅读态的三态纯模型 + 布局持久化(向后兼容)。
 *
 * 模型是 `.ts`,依赖 Node 的类型剥离(`--experimental-strip-types`);不支持就跳过,
 * `npm test` 已经带上这个参数(与 tabs.test.mjs 同一套路)。
 */
let mode = null
let tabs = null
try {
  mode = await import('../src/client/editor/mode.ts')
  tabs = await import('../src/client/editor/tabs.ts')
} catch {
  mode = null
  tabs = null
}
const maybe = mode === null || tabs === null ? test.skip : test

const note = (id, workspaceKey = 'ws') => ({
  key: `${workspaceKey}:${id}`,
  workspaceKey,
  noteId: id,
  path: `/ws/notes/${id}.md`,
  relPath: `notes/${id}.md`,
  title: id,
})

/** 内存版 localStorage(只实现 tabs.ts 用到的三件事)。 */
function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    get: (key) => (map.has(key) ? map.get(key) : undefined),
    set: (key, value) => map.set(key, String(value)),
  }
}

/** 在 Node 里临时挂一个 window.localStorage(loadLayout/saveLayout 读全局 window)。 */
function withStorage(storage, run) {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'window')
  const previous = had ? globalThis.window : undefined
  Object.defineProperty(globalThis, 'window', { value: { localStorage: storage }, configurable: true, writable: true })
  try {
    return run()
  } finally {
    if (had) Object.defineProperty(globalThis, 'window', { value: previous, configurable: true, writable: true })
    else delete globalThis.window
  }
}

maybe('三态:有效值原样保留,未知/缺失/旧布尔一律规范成可编辑预览或源码', () => {
  assert.deepEqual([...mode.EDITOR_MODES], ['reading', 'preview', 'source'])
  assert.equal(mode.DEFAULT_EDITOR_MODE, 'preview')
  for (const value of ['reading', 'preview', 'source']) {
    assert.equal(mode.normalizeEditorMode(value), value)
    assert.equal(mode.isEditorMode(value), true)
  }
  for (const bad of [undefined, null, '', 'edit', 'READING', true, false, 0, {}, []]) {
    assert.equal(mode.normalizeEditorMode(bad), 'preview', `未知值 ${String(bad)} 应回退到原默认预览`)
    assert.equal(mode.isEditorMode(bad), false)
  }
  assert.equal(mode.modeFromSourceMode(true), 'source')
  assert.equal(mode.modeFromSourceMode(false), 'preview')
  assert.equal(mode.modeFromSourceMode(undefined), 'preview')
  assert.equal(mode.sourceModeOf('source'), true)
  assert.equal(mode.sourceModeOf('preview'), false)
  assert.equal(mode.sourceModeOf('reading'), false)
  assert.equal(mode.isReadingMode('reading'), true)
  assert.equal(mode.isReadingMode('preview'), false)
  assert.equal(mode.isReadingMode('source'), false)
  assert.equal(mode.isEditableMode('reading'), false)
  assert.equal(mode.isEditableMode('preview'), true)
  assert.equal(mode.isEditableMode('source'), true)
})

maybe('模式映射:三态都有文案键,且互不相同', () => {
  assert.deepEqual(Object.keys(mode.EDITOR_MODE_LABEL_KEYS).sort(), ['preview', 'reading', 'source'])
  assert.deepEqual(Object.keys(mode.EDITOR_MODE_TITLE_KEYS).sort(), ['preview', 'reading', 'source'])
  const labels = new Set(Object.values(mode.EDITOR_MODE_LABEL_KEYS))
  const titles = new Set(Object.values(mode.EDITOR_MODE_TITLE_KEYS))
  assert.equal(labels.size, 3)
  assert.equal(titles.size, 3)
  assert.equal(labels.has('editor.modePreviewShort'), true)
  assert.equal(labels.has('editor.modeSourceShort'), true)
  assert.equal(labels.has('editor.modeReadingShort'), true)
})

maybe('布局:新栏默认预览;setPaneMode 只改目标栏(逐栏独立、不可变、同值空操作)', () => {
  let layout = tabs.emptyLayout()
  assert.equal(layout.panes[0].mode, 'preview', '默认必须是旧行为:可编辑预览')

  layout = tabs.openTab(layout, note('a'))
  layout = tabs.openTab(layout, note('b'), { mode: 'split' })
  assert.equal(layout.panes.length, 2)
  assert.equal(layout.panes[1].mode, 'preview', '新分出来的第二栏默认预览')

  const reading = tabs.setPaneMode(layout, 'p1', 'reading')
  assert.equal(reading.panes[0].mode, 'reading')
  assert.equal(reading.panes[1].mode, 'preview', 'p2 不受 p1 影响')
  assert.equal(layout.panes[0].mode, 'preview', '原布局不被就地修改')

  const source = tabs.setPaneMode(reading, 'p2', 'source')
  assert.equal(source.panes[0].mode, 'reading')
  assert.equal(source.panes[1].mode, 'source')
  assert.equal(tabs.paneMode(source.panes[0]), 'reading')
  assert.equal(tabs.paneMode(source.panes[1]), 'source')
  assert.equal(tabs.paneMode(undefined), 'preview')

  assert.equal(tabs.setPaneMode(source, 'p1', 'reading'), source, '模式没变 → 原引用(不写盘/不重渲染)')
  assert.equal(tabs.setPaneMode(source, 'p2', 'reading').panes[0].mode, 'reading', '另一栏仍有自己的阅读态')
  assert.equal(tabs.setPaneMode(source, 'p2', 'reading').panes[1].mode, 'reading')
  assert.equal(tabs.setPaneMode(source, 'p1', 'weird').panes[0].mode, 'preview', '运行时坏值归一成预览')
})

maybe('布局:切标签/打开/移动/关闭分屏不改变各栏模式', () => {
  let layout = tabs.emptyLayout()
  layout = tabs.openTab(layout, note('a'), { mode: 'tab' })
  layout = tabs.setPaneMode(layout, 'p1', 'reading')
  layout = tabs.openTab(layout, note('b'), { mode: 'tab' })
  layout = tabs.activateTab(layout, 'ws:a')
  assert.equal(layout.panes[0].mode, 'reading', '切标签保留这一栏的阅读态')
  assert.equal(layout.panes[0].active, 'ws:a')

  layout = tabs.openTab(layout, note('c'), { mode: 'split' })
  layout = tabs.setPaneMode(layout, 'p2', 'source')
  layout = tabs.moveTab(layout, 'ws:a', { pane: 'p2', index: 0 })
  assert.equal(layout.panes[0].mode, 'reading')
  assert.equal(layout.panes[1].mode, 'source', '跨栏拖动只搬标签,两栏模式各管各的')

  layout = tabs.openTab(layout, note('b'), { mode: 'reuse' })
  assert.equal(layout.panes[0].mode, 'reading', '替换当前标签不重置栏模式')

  const merged = tabs.closeSecondPane(tabs.setPaneMode(layout, 'p1', 'source'))
  assert.equal(merged.panes.length, 1)
  assert.equal(merged.panes[0].mode, 'source', '收分屏保留第 1 栏模式')

  // 旧调用方没有 mode 的手工布局(模拟升级前内存里遗留形状):paneMode 兜底为预览
  assert.equal(tabs.paneMode({ id: 'p2', tabs: [], active: null }), 'preview')
})

maybe('持久化兼容:旧布局无 mode → 预览;旧 sourceMode(栏级/顶层) → 源码;新 mode 优先', () => {
  const store = memoryStorage()
  withStorage(store, () => {
    // 1) 典型旧数据:完全没有任何模式字段
    const old = {
      activePane: 'p2',
      panes: [
        { id: 'p1', tabs: [note('a')], active: 'ws:a' },
        { id: 'p2', tabs: [{ ...note('b'), relPath: 'notes/b.md' }], active: 'ws:b' },
      ],
    }
    store.set(tabs.layoutStorageKey('ws'), JSON.stringify(old))
    const loadedOld = tabs.loadLayout('ws')
    assert.equal(loadedOld.panes.length, 2)
    assert.equal(loadedOld.activePane, 'p2')
    assert.equal(loadedOld.panes[0].mode, 'preview')
    assert.equal(loadedOld.panes[1].mode, 'preview')
    assert.deepEqual(loadedOld.panes[0].tabs, [note('a')], '旧标签字段原样保留')
    assert.equal(loadedOld.panes[1].tabs[0].relPath, 'notes/b.md')
    assert.equal(loadedOld.panes[1].tabs[0].title, 'b')

    // 2) 旧两态:栏上 sourceMode
    store.set(
      tabs.layoutStorageKey('ws'),
      JSON.stringify({
        activePane: 'p1',
        panes: [
          { id: 'p1', tabs: [note('a')], active: 'ws:a', sourceMode: true },
          { id: 'p2', tabs: [note('b')], active: 'ws:b', sourceMode: false },
        ],
      }),
    )
    const legacyPane = tabs.loadLayout('ws')
    assert.equal(legacyPane.panes[0].mode, 'source', '旧 sourceMode:true 映射成源码(不是阅读)')
    assert.equal(legacyPane.panes[1].mode, 'preview')

    // 3) 旧两态:只有顶层 sourceMode,栏上没有字段
    store.set(
      tabs.layoutStorageKey('ws'),
      JSON.stringify({
        sourceMode: true,
        activePane: 'p1',
        panes: [
          { id: 'p1', tabs: [note('a')], active: 'ws:a' },
          { id: 'p2', tabs: [note('b')], active: 'ws:b', sourceMode: false },
        ],
      }),
    )
    const legacyRoot = tabs.loadLayout('ws')
    assert.equal(legacyRoot.panes[0].mode, 'source', '顶层旧 sourceMode 作为无字段栏的回退')
    assert.equal(legacyRoot.panes[1].mode, 'preview', '栏级 sourceMode:false 优先于顶层 true')

    // 4) 新字段与旧字段同时存在:新 mode 优先;坏 mode 不当成合法值
    store.set(
      tabs.layoutStorageKey('ws'),
      JSON.stringify({
        panes: [
          { id: 'p1', tabs: [note('a')], active: 'ws:a', mode: 'reading', sourceMode: true },
          { id: 'p2', tabs: [note('b')], active: 'ws:b', mode: 'garbage' },
        ],
      }),
    )
    const mixed = tabs.loadLayout('ws')
    assert.equal(mixed.panes[0].mode, 'reading', '新 mode 优先于旧 sourceMode')
    assert.equal(mixed.panes[1].mode, 'preview', '坏 mode 回退到默认预览')
  })
})

maybe('持久化:两栏三态独立往返;原有字段契约不丢;工作区之间互不污染', () => {
  const store = memoryStorage()
  withStorage(store, () => {
    let layout = tabs.emptyLayout()
    layout = tabs.openTab(layout, note('a', 'wsA'))
    layout = tabs.openTab(layout, note('b', 'wsA'), { mode: 'split' })
    layout = tabs.setPaneMode(layout, 'p1', 'reading')
    layout = tabs.setPaneMode(layout, 'p2', 'source')
    tabs.saveLayout('wsA', layout)

    // 直接看落盘的 JSON:老字段都还在,新字段只是加法
    const raw = JSON.parse(store.getItem(tabs.layoutStorageKey('wsA')))
    assert.equal(raw.panes[0].mode, 'reading')
    assert.equal(raw.panes[1].mode, 'source')
    assert.equal(raw.activePane, 'p2')
    assert.deepEqual(Object.keys(raw.panes[0]).sort(), ['active', 'id', 'mode', 'tabs'])
    assert.deepEqual(Object.keys(raw.panes[0].tabs[0]).sort(), ['key', 'noteId', 'path', 'relPath', 'title', 'workspaceKey'])
    assert.equal(raw.panes[0].tabs[0].key, 'wsA:a')
    assert.equal(raw.panes[1].active, 'wsA:b')

    const again = tabs.loadLayout('wsA')
    assert.equal(again.panes[0].mode, 'reading')
    assert.equal(again.panes[1].mode, 'source')
    assert.equal(again.activePane, 'p2')
    assert.deepEqual(again.panes[0].tabs.map((tab) => tab.noteId), ['a'])
    assert.deepEqual(again.panes[1].tabs.map((tab) => tab.noteId), ['b'])

    // 另一个工作区:没有存过 → 空布局预览;存过 → 自己的模式
    assert.equal(tabs.loadLayout('wsB').panes[0].mode, 'preview')
    tabs.saveLayout('wsB', tabs.setPaneMode(tabs.emptyLayout(), 'p1', 'reading'))
    assert.equal(tabs.loadLayout('wsB').panes[0].mode, 'reading')
    assert.equal(tabs.loadLayout('wsA').panes[0].mode, 'reading')
    assert.equal(tabs.loadLayout('wsA').panes[1].mode, 'source')

    // 旧迁移只是原样搬运整份布局(新字段跟着走)
    const migratedStore = memoryStorage({ [tabs.layoutStorageKey('session')]: store.getItem(tabs.layoutStorageKey('wsA')) })
    assert.equal(tabs.migrateLayout('session', 'wsC', migratedStore), true)
    assert.equal(tabs.loadLayout('wsC').panes[1], undefined, '当前存储(wsA)里还没有 wsC')
    const migrated = withStorage(migratedStore, () => tabs.loadLayout('wsC'))
    assert.equal(migrated.panes[1].mode, 'source', '迁移过去的布局保留阅读/源码三态')
  })
})
