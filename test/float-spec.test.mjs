/**
 * 浮层家族契约守卫(读源码字符串,与 `math-font.test.mjs` 同一类写法)。
 *
 * 守的是 v0.9.1 收敛出来的那套"浮层语言"(见 styles.ts 顶部的 FLOAT 常量与
 * AGENTS.md「字号缩放 → 浮层材质」)。历史包袱是**同一屏两套皮肤**:右键菜单/二级菜单
 * 走 `bg-layer-2` 硬底、弹层走 `bg-overlay`,圆角 8/10/14 混用、阴影三种强度,
 * hover 有"label 9% 混合"与 `layer-2` 两套。这些都不该再长回来。
 *
 * 改浮层样式前先想清楚:这些断言是为了让"新加一个浮层"时**必须**进同一套材质/圆角/节奏,
 * 而不是再开第三套。放宽任何一条,请在提交说明里写清为什么。
 */

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

const STYLES = 'src/client/styles.ts'
const QUICKOPEN = 'src/client/QuickOpen.tsx'
const ACTIONMENU = 'src/client/ActionMenu.tsx'

const styles = await readFile(STYLES, 'utf8')
const quickopen = await readFile(QUICKOPEN, 'utf8')
const actionmenu = await readFile(ACTIONMENU, 'utf8')
const lines = styles.split('\n')

/** 浮层家族(材质 + 1px 边框的唯一归属)。 */
const FAMILY = [
  'dsh-notes-popover',
  'dsh-notes-context',
  'dsh-notes-submenu',
  'dsh-notes-wsmenu',
  'dsh-notes-panel',
  'dsh-notes-quickopen',
  'dsh-notes-drop-chip',
  'dsh-notes-status',
]

/** 找到一条以某选择器开头的规则行(styles.ts 每条规则是一行字符串)。 */
function ruleLine(selector) {
  const pattern = new RegExp('^\\s*[`\']?\\.' + selector.replace(/\./g, '\\.') + '\\{')
  const found = lines.find((line) => pattern.test(line))
  assert.ok(found !== undefined, `样式表里找不到 ${selector} 的规则`)
  return found
}

/** 菜单族的底座(自己声明圆角 9 / 阴影 shadowMenu)。 */
const MENU_SURFACES = ['dsh-notes-context', 'dsh-notes-submenu', 'dsh-notes-wsmenu', 'dsh-notes-popover']
/** 菜单族的修饰类(同一元素上叠加,圆角/阴影/材质都继承底座,不许另写)。 */
const MENU_MODIFIERS = ['dsh-notes-popover.dsh-notes-actionmenu', 'dsh-notes-popover.dsh-notes-scale-pop']
/** 面板族(圆角 13 / 阴影 shadowPanel)。 */
const PANEL_SURFACES = ['dsh-notes-panel', 'dsh-notes-quickopen']

/** 行节奏必须一致的列表行。 */
const ROW_CLASSES = [
  'dsh-notes-menu-item',
  'dsh-notes-wsmenu-item',
  'dsh-notes-dirpicker-row',
  'dsh-notes-panel-row',
  'dsh-notes-quickopen-row',
  'dsh-notes-panel-grouph',
]

test('浮层只有一套材质:一根 background + backdrop-filter 规则,覆盖全家族', () => {
  const material = lines.filter((line) => line.includes('background:var(--dsw-specific-menu'))
  assert.equal(material.length, 1, '浮层材质的 background 必须只有一处')
  const rule = material[0]
  assert.match(rule, /backdrop-filter:var\(--dsw-menu-backdrop-filter/)
  assert.match(rule, /-webkit-backdrop-filter:var\(--dsw-menu-backdrop-filter/)
  // 边框也在这条规则里统一成 1px hairline(不许各写 border:1px solid border-l1/l2)
  assert.match(rule, /border:1px solid var\(--dsw-alias-border-l2\)/)
  for (const cls of FAMILY) {
    assert.ok(rule.includes(`.${cls}`), `浮层材质规则必须覆盖 .${cls}`)
  }
})

test('没有任何浮层自带 background/border(两套皮肤的根因)', () => {
  for (const selector of [...MENU_SURFACES, ...MENU_MODIFIERS, ...PANEL_SURFACES]) {
    const rule = ruleLine(selector)
    assert.ok(!rule.includes('background:'), `${selector} 不许自带 background(材质走唯一那条规则)`)
    assert.ok(!rule.includes('border:'), `${selector} 不许自带 border(材质走唯一那条规则)`)
  }
  for (const cls of ['dsh-notes-drop-chip', 'dsh-notes-status']) {
    const rule = ruleLine(cls)
    assert.ok(!rule.includes('background:'), `.${cls} 不许自带 background`)
    assert.ok(!rule.includes('border:'), `.${cls} 不许自带 border`)
  }
})

test('圆角与阴影只有两级(菜单 9 / 面板 13),没有 8/10/14 混用', () => {
  for (const selector of MENU_SURFACES) {
    const rule = ruleLine(selector)
    assert.ok(rule.includes('${FLOAT.rMenu}px'), `${selector} 必须用 FLOAT.rMenu`)
    assert.ok(rule.includes('${FLOAT.shadowMenu}'), `${selector} 必须用 FLOAT.shadowMenu`)
  }
  for (const selector of MENU_MODIFIERS) {
    const rule = ruleLine(selector)
    assert.ok(!rule.includes('border-radius:'), `${selector} 不许另写圆角(继承底座)`)
    assert.ok(!rule.includes('box-shadow:'), `${selector} 不许另写阴影(继承底座)`)
  }
  for (const selector of PANEL_SURFACES) {
    const rule = ruleLine(selector)
    assert.ok(rule.includes('${FLOAT.rPanel}px'), `${selector} 必须用 FLOAT.rPanel`)
    assert.ok(rule.includes('${FLOAT.shadowPanel}'), `${selector} 必须用 FLOAT.shadowPanel`)
  }
  // 阴影字面量只允许出现在 FLOAT 常量里(浮层面板不许再各自写 rgba 阴影)
  assert.equal(styles.split('rgba(0,0,0,').length - 1, 2, 'rgba 阴影字面量只允许 FLOAT 的两级')
  for (const old of ['0 6px 20px', '0 10px 28px', '0 12px 30px', '0 18px 60px', '0 16px 40px']) {
    assert.ok(!styles.includes(old), `旧阴影强度 ${old} 必须已收敛掉`)
  }
  // 旧的圆角 8 / 10 / 14 在浮层规则里不许再出现(8 只留给分段控件容器)
  for (const old of ['border-radius:10px', 'border-radius:14px']) {
    assert.ok(!styles.includes(old), `旧圆角 ${old} 必须已收敛掉`)
  }
})

test('浮层规格常量就是文档里那一套(改数值要同步改 AGENTS)', () => {
  for (const [key, value] of [
    ['rMenu: 9', '菜单圆角'],
    ['rPanel: 13', '面板圆角'],
    ['rItem: 6', '项/控件圆角'],
    ['padMenu: 5', '菜单容器内边距'],
    ['gapItem: 2', '项间留白'],
    ['rowItem: 28', '行高设计值'],
    ['padItemX: 10', '项左右内边距'],
  ]) {
    assert.ok(styles.includes(key), `FLOAT 常量必须保留 ${key}(${value})`)
  }
})

test('菜单行节奏一致且不随字体度量漂移', () => {
  for (const cls of ROW_CLASSES) {
    const rule = ruleLine(cls)
    assert.ok(rule.includes('${sc(FLOAT.rowItem)}'), `.${cls} 的行高必须走 sc(FLOAT.rowItem)`)
    assert.ok(rule.includes('${FLOAT.rItem}px'), `.${cls} 的圆角必须走 FLOAT.rItem`)
  }
  for (const cls of ['dsh-notes-menu-item', 'dsh-notes-wsmenu-item', 'dsh-notes-quickopen-row']) {
    const rule = ruleLine(cls)
    assert.match(rule, new RegExp(`padding:0 \\$\\{FLOAT.padItemX\\}px`), `.${cls} 左右内边距必须固定 10px`)
    // 不许用 em 行高/内边距:em 会逐层相乘,1.5× 下就会出现"某些行更高"
    assert.ok(!rule.includes('padding:0 0.') && !rule.includes('line-height:1.6'), `.${cls} 不许用会倍增的行高`)
  }
})

test('hover / 选中只有一种中性填充,菜单项与列表行同源', () => {
  const declared = lines.filter((line) => line.includes('background:') && line.includes('FLOAT.hover'))
  assert.equal(declared.length, 1, 'FLOAT.hover 只能被一条**声明**引用')
  const hover = declared[0]
  assert.ok(hover !== undefined)
  for (const cls of ['dsh-notes-menu-item:hover', 'dsh-notes-wsmenu-item:hover', 'dsh-notes-panel-row:hover', 'dsh-notes-dirpicker-row:hover', 'dsh-notes-trash-row:hover', 'dsh-notes-quickopen-row:hover']) {
    assert.ok(hover.includes(`.${cls}`), `统一 hover 规则必须覆盖 .${cls}`)
  }
  // 键盘焦点与 hover 同强:焦点项也吃同一块填充
  assert.ok(hover.includes('.dsh-notes-menu-item:focus-visible'), '菜单项 :focus-visible 必须有同强反馈')
  // 旧的 9% 混合只允许还留在注释里(说明历史),不许再出现在声明里
  const ninePercentRules = lines.filter((line) => line.includes('9%') && line.includes('{'))
  assert.equal(ninePercentRules.length, 0, `不应再有 9% 混合声明:${ninePercentRules.join(' | ')}`)
})

test('1px 分组分隔条不会被 flex 压成 0(实测过)', () => {
  const sep = ruleLine('dsh-notes-menu-sep')
  assert.ok(sep.includes('flex:0 0 auto'), '分隔条必须 flex:0 0 auto(动作菜单滚起来时会被压掉)')
  assert.ok(sep.includes('height:1px'))
})

test('动作菜单分组有分隔 + 插入清单有图标列', () => {
  assert.ok(actionmenu.includes('role="separator"'), 'ActionMenu 分组之间必须有分隔条')
  assert.ok(actionmenu.includes('dsh-notes-menu-icon'), 'ActionMenu 必须渲染图标列')
})

test('快速打开不再自带一套浮层行内样式', () => {
  for (const token of ['boxShadow', 'borderRadius', 'backdropFilter', 'WebkitBackdropFilter', 'cssSize']) {
    assert.ok(!quickopen.includes(token), `QuickOpen.tsx 不许再写 ${token}(浮层规格在 styles.ts)`)
  }
  for (const cls of ['dsh-notes-quickopen-overlay', 'dsh-notes-quickopen', 'dsh-notes-quickopen-list']) {
    assert.ok(quickopen.includes(cls), `QuickOpen 必须使用 ${cls}`)
  }
})

test('构建产物已同步(浮层新规则真的进了 lib/client.js)', async () => {
  const bundle = await readFile('lib/client.js', 'utf8')
  for (const needle of [
    '.dsh-notes-quickopen{',
    '.dsh-notes-quickopen,.dsh-notes-drop-chip,.dsh-notes-status{',
    '.dsh-notes-menu-icon{',
    '.dsh-notes-menu-sep{flex:0 0 auto;height:1px',
  ]) {
    assert.ok(bundle.includes(needle), `lib/client.js 缺少 ${needle} —— 先跑 npm run build`)
  }
})

test('窄栏不溢出:border-box + min(设计值, 可用宽度)', () => {
  // CSS 里 min-width 压过 max-width,而 sc() 的下限在 1.5× 会翻 1.5 倍 —— 单写
  // `min-width:sc(188)` 时 210px 栏 + 1.5× 会把菜单撑出去 ~90px(实测过)。
  // `box-sizing:border-box` 再保证 min/max 约束的是**整个盒子**(含 padding + 1px 边框)。
  for (const selector of [...MENU_SURFACES, 'dsh-notes-popover.dsh-notes-actionmenu']) {
    const rule = ruleLine(selector)
    assert.ok(rule.includes('box-sizing:border-box'), `${selector} 必须 border-box(min/max 要管整个盒子)`)
  }
  for (const selector of ['dsh-notes-context', 'dsh-notes-submenu', 'dsh-notes-wsmenu', 'dsh-notes-popover', 'dsh-notes-popover.dsh-notes-actionmenu']) {
    const rule = ruleLine(selector)
    assert.match(rule, /min-width:min\(/, `${selector} 的 min-width 必须 min(设计值, 可用宽度)`)
  }
  // Aa 弹层的百分比相对的是 30px 宽的 `.dsh-notes-scale-wrap`,所以这里只能留固定下限
  // (与弹层宽度无关);换成 min() 反而会让它缩到几十像素。
  assert.ok(ruleLine('dsh-notes-popover.dsh-notes-scale-pop').includes('min-width:${sc(228)}'))
})
