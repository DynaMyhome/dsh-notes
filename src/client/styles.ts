/**
 * dsh-notes 客户端样式。
 *
 * 只用官方主题 token(`--dsw-alias-*` / `--dsw-specific-sidebar-fill`),
 * 不写死颜色 —— 明暗主题跟随宿主。
 *
 * ## 字号与缩放(改字号相关的东西前先读这段)
 *
 * 笔记区的尺寸由**两个变量**合成,都落在 `.dsh-notes-root` 上:
 *
 * - `--dsh-notes-scale` —— 本区微调系数(0.85–1.5,默认 1;由 React 用行内 style 写,
 *   见 NotesPane + src/client/scale.ts)。侧栏比正文密,有人要它更紧凑或更松。
 * - `--dsh-content-font-delta` —— 宿主的**全局「字体大小」增量**
 *   (`calc(--dsh-content-font-size - 14px)`,ui-theme 写在 `body` 上,默认 0px)。
 *   加上它,「设置 → 通用 → 字体大小」一动笔记区就跟着变大变小,不用再调一次。
 *
 * 凡是会被字号带动的长度都写成 `sc(设计值px)`(`calc(Npx × 系数 + 增量)`)。
 * **不要改成 em**:em 会逐层相乘(父级设了字号,子级再设一次就叠),
 * 而这里每个尺寸都要彼此独立、且在「系数 1 + 增量 0」时与改动前逐像素一致。
 *
 * `sc()` 只用在文字度量上(字号、承载文字的高度/最小宽度、会被字撑开的宽度上限、
 * 图标旁的分隔条)。**边框/hairline、圆角、padding、gap、阴影、浮层尺寸与
 * `position:fixed` 浮层的 JS 坐标保持 px** —— 那些是观感骨架,不跟着字走;
 * 也正因为浮层坐标是 JS 按视口 px 算的,这里**不能用 `zoom`/`transform:scale`**
 * (会把右键菜单、工作区菜单、拖拽跟随块整体推偏)。
 */

import { cssSize as sc } from './scale'

/**
 * 浮层家族规格(**只此一份**;改浮层前先读 AGENTS.md「字号缩放 → 浮层材质」)。
 *
 * 同一屏里的浮层共用一套材质(宿主菜单 token + backdrop-filter) + 1px 边框,
 * 两级圆角(菜单 9 / 面板 13)、两级阴影(菜单一层柔和 / 面板一层更散),
 * 以及一套行节奏(行高 28 / 左右 10 / 项间 2 / 容器 5)。
 *
 * 历史包袱(别再长回来):右键菜单走 `bg-layer-2` 硬底、弹层走 `bg-overlay`,
 * 圆角 8/10/14 混用、阴影三种强度、hover 有"label 9% 混合"与 `layer-2` 两套。
 * 这些都收敛到这里;`test/float-spec.test.mjs` 守着"只有一套"。
 */
const FLOAT = {
  /** 菜单族(右键 / 二级 / 工作区 / 动作菜单)圆角。 */
  rMenu: 9,
  /** 面板族(纳入管理 / 历史 / 回收站 / 目录选择器 / 快速打开)圆角。 */
  rPanel: 13,
  /** 菜单项 / 列表行 / 浮层内控件圆角。 */
  rItem: 6,
  /** 菜单容器内边距(px,不随字号变)。 */
  padMenu: 5,
  /** 菜单项之间留白(px,固定,保证 1× / 1.5× 下节奏一致)。 */
  gapItem: 2,
  /** 一行菜单项的高度(设计值,由 sc() 跟字号缩放)。 */
  rowItem: 28,
  /** 菜单项左右内边距(px)。 */
  padItemX: 10,
  /** 所有浮层里 hover / 选中的中性填充(**唯一一种**)。 */
  hover: 'color-mix(in srgb, var(--dsw-alias-label-primary) 10%, transparent)',
  /** 菜单族阴影:近距离一层柔和。 */
  shadowMenu: '0 8px 24px rgba(0,0,0,.18)',
  /** 面板族阴影:更远更散,把面板从正文里"抬"起来。 */
  shadowPanel: '0 20px 56px rgba(0,0,0,.26)',
} as const

export const CSS = [
  /* 外壳 */
  `.dsh-notes-root{--dsh-notes-scale:1;position:relative;display:flex;flex-direction:column;height:100%;min-height:0;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:${sc(13)}}`,
  // 公式(`math` 元素)**必须显式指定数学字体** —— Temml 只输出 MathML,而可拉伸定界符
  // (`\left\{` / `\begin{cases}` 的大括号、`\left(` 等)靠字体里的 MATH 表做「组装」。
  // 一旦 `math` 的有效字体落到普通字体(宿主/Electron 的字体偏好,或任何覆盖 `math` 的规则),
  // 大括号会缩成基号大小并垂直居中,只对齐某一行(2026-10-05 用户实测)。
  // 实测数字(Edge 153 headless,同一段 MathML):`math` 默认字体 mo=147.0 / table=142.8(拉伸);
  // 显式换成 `monospace` / `inherit` 后 mo=35.0 / table=133.8(**不拉伸**)。
  // 字体栈 = Temml 自带 `Temml-Local.css` 的官方建议(Windows 上 Cambria Math 必有),
  // 再补 macOS / Linux 常见数学字体;`math` 泛型与 `serif` 只作最后兜底。
  // 只写 font-family:不搬 Temml 的 line-height/font-style 归一化 —— 那些会动行内公式的
  // 行盒高度,而本插件的行高测量与点击落点耦合(见 AGENTS「点击落点」)。
  '.dsh-notes-root math{font-family:"Cambria Math","STIX Two Math","STIXTwoMath-Regular","Latin Modern Math","Noto Sans Math","DejaVu Math TeX Gyre",math,serif}',
  `.dsh-notes-header{display:flex;align-items:center;gap:4px;flex:0 0 auto;height:${sc(30)};padding:0 8px;border-bottom:1px solid var(--dsw-alias-border-l1);background:var(--dsw-specific-sidebar-fill)}`,
  `.dsh-notes-title{font-size:${sc(12)};font-weight:600;white-space:nowrap}`,
  `.dsh-notes-sub{font-size:${sc(11)};color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}`,
  '.dsh-notes-spacer{flex:1 1 auto}',
  // 按钮:无描边,hover 才浮一层底色(与 DSH 自身控件同款观感)
  `.dsh-notes-btn{appearance:none;border:1px solid transparent;background:transparent;color:var(--dsw-alias-label-secondary);border-radius:6px;padding:2px 6px;font:inherit;font-size:${sc(13)};line-height:1.5;cursor:pointer;white-space:nowrap;transition:background .12s ease,color .12s ease,opacity .12s ease}`,
  '.dsh-notes-btn:hover:not([disabled]){color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2)}',
  '.dsh-notes-btn:active:not([disabled]){background:var(--dsw-alias-bg-layer-3,var(--dsw-alias-bg-layer-2))}',
  '.dsh-notes-btn[disabled]{opacity:.4;cursor:default}',
  // 键盘焦点:统一用品牌色描边(以前没有规则 → 只看浏览器默认 / 被 outline:none 吃掉)。
  // `:focus-visible` 只在键盘/辅助技术导航时出现,鼠标点按钮不会多一圈边框。
  '.dsh-notes-root :is(button,[role="tab"],[role="treeitem"],[role="menuitem"],input,select,[tabindex]):focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}',
  // 浮层里的项(菜单项 / 工作区项 / 目录行 / 分段预设)焦点环内缩 2px:与项圆角 6 贴合,
  // 键盘焦点与 hover 都落在同一块填充上(不再"hover 有反馈、焦点只有一圈远框")。
  '.dsh-notes-root .dsh-notes-row:focus-visible,.dsh-notes-root .dsh-notes-tab:focus-visible,.dsh-notes-root .dsh-notes-menu-item:focus-visible,.dsh-notes-root .dsh-notes-actionmenu-chip:focus-visible,.dsh-notes-root .dsh-notes-wsmenu-item:focus-visible,.dsh-notes-root .dsh-notes-dirpicker-row:focus-visible,.dsh-notes-root .dsh-notes-scale-preset:focus-visible,.dsh-notes-root .dsh-notes-panel-grouph:focus-visible{outline-offset:-2px}',
  // 分段按钮组(工具栏用):首尾圆角 + 组内 hairline,比"每个按钮各自带框"干净
  '.dsh-notes-seg{display:inline-flex;align-items:center;gap:0;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:1px;background:color-mix(in srgb, var(--dsw-alias-bg-layer-1) 55%, transparent)}',
  '.dsh-notes-seg>.dsh-notes-btn{border-radius:6px}',
  '.dsh-notes-seg>.dsh-notes-btn+.dsh-notes-btn{margin-left:1px}',
  '.dsh-notes-body{display:flex;flex:1 1 auto;min-height:0}',

  /* 树列 */
  '.dsh-notes-tree{flex:0 0 auto;min-width:0;display:flex;flex-direction:column;overflow:hidden;background:var(--dsw-specific-sidebar-fill);border-right:1px solid var(--dsw-alias-border-l1)}',
  '.dsh-notes-tree-inner{display:flex;flex-direction:column;min-height:0;flex:1 1 auto}',
  `.dsh-notes-tree-head{display:flex;align-items:center;gap:4px;flex:0 0 auto;min-height:${sc(30)};padding:0 6px 0 8px;font-size:${sc(12)};color:var(--dsw-alias-label-secondary);border-bottom:1px solid var(--dsw-alias-border-l1)}`,
  '.dsh-notes-tree-title{font-weight:600;color:var(--dsw-alias-label-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
  '.dsh-notes-tree-body{flex:1 1 auto;min-height:0;overflow:auto;padding:3px 0}',
  `.dsh-notes-row{display:flex;align-items:center;gap:4px;height:${sc(26)};padding-right:6px;font-size:${sc(13)};cursor:pointer;white-space:nowrap;user-select:none}`,
  '.dsh-notes-row:hover{background:var(--dsw-alias-bg-layer-2)}',
  '.dsh-notes-row-selected{background:var(--dsw-alias-bg-layer-2);box-shadow:inset 2px 0 0 var(--dsw-alias-brand-primary)}',
  '.dsh-notes-row-ref .dsh-notes-row-label{color:var(--dsw-alias-label-secondary)}',
  /* 分类 vs 笔记:一眼可分 —— 分类加粗带文件夹;笔记常规字重、次要色 */
  '.dsh-notes-row-collection .dsh-notes-row-label{font-weight:600;color:var(--dsw-alias-label-primary)}',
  '.dsh-notes-row-note .dsh-notes-row-label,.dsh-notes-row-unfiled .dsh-notes-row-label{color:var(--dsw-alias-label-secondary)}',
  '.dsh-notes-row-note.dsh-notes-row-selected .dsh-notes-row-label{color:var(--dsw-alias-label-primary)}',
  '.dsh-notes-row-drop{background:var(--dsw-alias-bg-layer-2);box-shadow:inset 0 0 0 1px var(--dsw-alias-brand-primary)}',
  /* 拖放指示:插入线(上/下)/ 容器高亮(内部)/ 拖动源淡出 / 跟随光标的层级标签 */
  '.dsh-notes-row-ins-before{box-shadow:inset 0 2px 0 0 var(--dsw-alias-brand-primary)}',
  '.dsh-notes-row-ins-after{box-shadow:inset 0 -2px 0 0 var(--dsw-alias-brand-primary)}',
  '.dsh-notes-row-ins-inside{background:var(--dsw-alias-bg-layer-2);box-shadow:inset 0 0 0 1px var(--dsw-alias-brand-primary);border-radius:5px}',
  '.dsh-notes-row-dragging{opacity:.45}',
  `.dsh-notes-drop-chip{position:fixed;z-index:40;pointer-events:none;max-width:${sc(340)};overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:2px ${FLOAT.padItemX}px;border-radius:999px;font-size:${sc(11)};line-height:1.7;color:var(--dsw-alias-label-primary);box-shadow:${FLOAT.shadowMenu}}`,
  '.dsh-notes-tree-body-dragging{background:color-mix(in srgb, var(--dsw-alias-brand-primary) 4%, transparent)}',
  /* 拖动中把所有"可以放进去"的容器标出来,不然只有悬停到才知道哪儿能放 */
  '.dsh-notes-tree-body-dragging .dsh-notes-row-collection{box-shadow:inset 0 0 0 1px var(--dsw-alias-border-l2);border-radius:5px}',
  '.dsh-notes-drop-line{height:2px;margin:3px 8px;border-radius:2px;background:var(--dsw-alias-brand-primary)}',
  '.dsh-notes-drop-root{box-shadow:inset 0 0 0 1px var(--dsw-alias-brand-primary)}',
  `.dsh-notes-glyph{flex:0 0 auto;font-size:${sc(11)};line-height:1;opacity:.9}`,
  `.dsh-notes-caret{flex:0 0 auto;width:${sc(12)};font-size:${sc(11)};color:var(--dsw-alias-label-secondary);text-align:center}`,
  '.dsh-notes-row-label{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}',
  `.dsh-notes-count{flex:0 0 auto;font-size:${sc(11)};color:var(--dsw-alias-label-secondary)}`,
  `.dsh-notes-badge{flex:0 0 auto;max-width:${sc(120)};overflow:hidden;text-overflow:ellipsis;font-size:${sc(11)};padding:0 5px;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;color:var(--dsw-alias-label-secondary)}`,
  `.dsh-notes-hint{padding:7px 10px;font-size:${sc(12)};line-height:1.6;color:var(--dsw-alias-label-secondary);border-top:1px solid var(--dsw-alias-border-l1)}`,

  /* 输入条 / 状态 */
  '.dsh-notes-compose{display:flex;align-items:center;gap:4px;padding:4px 6px;border-bottom:1px solid var(--dsw-alias-border-l1)}',
  `.dsh-notes-input{flex:1 1 auto;min-width:0;box-sizing:border-box;padding:3px 7px;border-radius:5px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:${sc(13)}}`,
  '.dsh-notes-input:focus{outline:none;border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 1px var(--dsw-alias-brand-primary)}',
  /* 状态提示:浮层 toast —— 之前它插在正常流里,出现/消失会把下面的内容整体顶一下(用户看到"一闪一闪") */
  `.dsh-notes-status{position:absolute;top:${sc(34)};left:50%;transform:translateX(-50%);z-index:50;pointer-events:none;max-width:80%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:3px ${FLOAT.padItemX}px;border-radius:999px;font-size:${sc(11)};color:var(--dsw-alias-state-success-primary);box-shadow:${FLOAT.shadowMenu};animation:dsh-notes-status-fade 2.4s forwards}`,
  '@keyframes dsh-notes-status-fade{0%,70%{opacity:1}100%{opacity:0}}',
  `.dsh-notes-error{display:flex;align-items:flex-start;gap:6px;padding:4px 6px 4px 10px;font-size:${sc(11)};line-height:1.6;color:var(--dsw-alias-state-error-primary);white-space:pre-wrap}`,
  '.dsh-notes-error-text{flex:1 1 auto;min-width:0}',
  `.dsh-notes-error-close{flex:0 0 auto;appearance:none;border:none;background:transparent;color:inherit;font:inherit;font-size:${sc(13)};line-height:1;padding:0 4px;cursor:pointer;opacity:.7}`,
  '.dsh-notes-error-close:hover{opacity:1}',
  /* 浮层材质(**全家族唯一一条**;右键菜单 / 二级菜单 / 工作区菜单 / 动作菜单 / 表单弹层 /
     面板 / 快速打开 / 拖拽 chip / 状态 toast 都走这里)。
     本主题(open-sea-skin)把所有 `--dsw-alias-bg-*` 都做成了半透明,所以**不能**只拿
     `bg-base` 当浮层底色;宿主自己的菜单/对话框用的是 `--dsw-specific-menu` +
     `backdrop-filter: var(--dsw-menu-backdrop-filter)`(本机实测 `blur(40px) saturate(150%)`)。
     这里照抄同一套:跟随主题 token(不写死颜色)且背后内容变成不可读的模糊。
      **不要再给某个浮层单独写 background/border** —— 那正是以前"同屏两套皮肤"的来源
     (右键菜单 layer-2 硬底 vs 弹层 overlay+blur)。边框也在这里统一成 1px hairline。
     浮层尺寸与 `position:fixed` 的 JS 坐标仍是 px,不受影响。 */
  '.dsh-notes-popover,.dsh-notes-context,.dsh-notes-submenu,.dsh-notes-wsmenu,.dsh-notes-panel,.dsh-notes-quickopen,.dsh-notes-drop-chip,.dsh-notes-status{border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-specific-menu, var(--dsw-alias-bg-overlay));backdrop-filter:var(--dsw-menu-backdrop-filter, blur(24px) saturate(140%));-webkit-backdrop-filter:var(--dsw-menu-backdrop-filter, blur(24px) saturate(140%))}',
  /* 右键菜单 */

  /* 左列标签页(文件 / 大纲)+ 大纲 */
  '.dsh-notes-column{display:flex;flex-direction:column;flex:1 1 auto;min-height:0;min-width:0}',
  // 四个入口(文件 / 大纲 / 搜索 / 链接)挤在同一个左栏里:窄栏 / 大字号时**自动换行**,
  // 不靠裁切或横向滚动,也绝不把旁边的编辑区挤出去(aside 自身 overflow:hidden)。
  '.dsh-notes-panel-tabs{display:flex;align-items:center;flex-wrap:wrap;gap:2px;flex:0 0 auto;min-width:0;padding:4px 6px;border-bottom:1px solid var(--dsw-alias-border-l1)}',
  // 分段控件:整组一个浅底胶囊,选中项浮起来(现代分段的做法)
  '.dsh-notes-panel-segments{flex:0 0 auto;display:inline-flex;align-items:center;gap:2px;padding:2px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1)}',
  `.dsh-notes-panel-tab{appearance:none;border:none;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:${sc(12)};line-height:1.6;padding:2px 7px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:0 0 auto;border-radius:7px;cursor:pointer;transition:background .12s ease,color .12s ease}`,
  '.dsh-notes-panel-tab:hover{color:var(--dsw-alias-label-primary)}',
  '.dsh-notes-panel-tab-on{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-weight:600}',
  '.dsh-notes-outline{flex:1 1 auto;min-height:0;overflow:auto;padding:4px 0}',
  `.dsh-notes-outline-row{display:flex;align-items:center;gap:6px;height:${sc(24)};padding-right:8px;font-size:${sc(12.5)};color:var(--dsw-alias-label-secondary);cursor:pointer;white-space:nowrap;user-select:none}`,
  '.dsh-notes-outline-row:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}',
  '.dsh-notes-outline-active{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2);box-shadow:inset 2px 0 0 var(--dsw-alias-brand-primary)}',
  '.dsh-notes-outline-text{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}',
  `.dsh-notes-outline-h{flex:0 0 auto;font-size:${sc(9.5)};letter-spacing:.02em;color:var(--dsw-alias-label-secondary);opacity:.7}`,
  '.dsh-notes-outline-h1{color:var(--dsw-alias-brand-primary);opacity:1}',
  '.dsh-notes-outline-h2{opacity:.92}',
  '.dsh-notes-outline-h3{opacity:.8}',

  /* 搜索 / 链接(左栏第三、四个标签页):随列宽收缩,正文可滚动、长内容换行,不撑破布局 */
  '.dsh-notes-search-panel,.dsh-notes-links-panel{display:flex;flex-direction:column;flex:1 1 auto;min-height:0;min-width:0;overflow:hidden}',
  '.dsh-notes-search-bar{display:flex;align-items:center;gap:4px;flex:0 0 auto;min-width:0;padding:5px 6px;border-bottom:1px solid var(--dsw-alias-border-l1)}',
  `.dsh-notes-search-input{flex:1 1 auto;min-width:0;font-size:${sc(12)};padding:3px 7px}`,
  '.dsh-notes-search-input::-webkit-search-cancel-button,.dsh-notes-search-input::-webkit-search-decoration{-webkit-appearance:none;appearance:none}',
  `.dsh-notes-search-clear{flex:0 0 auto;min-width:${sc(22)};padding:2px 4px;font-size:${sc(14)};line-height:1.2}`,
  '.dsh-notes-search-body,.dsh-notes-links-body{flex:1 1 auto;min-height:0;min-width:0;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;padding:4px 0;scrollbar-width:thin}',
  `.dsh-notes-search-state{padding:${sc(10)} 10px;font-size:${sc(12)};line-height:1.65;color:var(--dsw-alias-label-secondary);white-space:pre-wrap;overflow-wrap:anywhere}`,
  `.dsh-notes-search-summary{padding:2px 8px 4px;font-size:${sc(11)};line-height:1.6;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}`,
  `.dsh-notes-xnotice{flex:0 0 auto;margin:4px 6px;padding:4px 7px;border-radius:6px;font-size:${sc(11)};line-height:1.6;overflow-wrap:anywhere;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1)}`,
  '.dsh-notes-xnotice-warn{color:var(--dsw-alias-label-primary);background:color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent);border-color:var(--dsw-alias-border-l2)}',
  `.dsh-notes-search-error,.dsh-notes-links-error{display:flex;align-items:flex-start;gap:6px;margin:4px 6px;padding:5px 7px;border-radius:6px;font-size:${sc(11.5)};line-height:1.6;color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent);border:1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 30%, transparent);overflow-wrap:anywhere}`,
  '.dsh-notes-search-error-text,.dsh-notes-links-error-text{flex:1 1 auto;min-width:0}',
  `.dsh-notes-search-error .dsh-notes-btn,.dsh-notes-links-error .dsh-notes-btn{flex:0 0 auto;color:inherit;font-size:${sc(11)};padding:1px 5px;text-decoration:underline}`,
  '.dsh-notes-search-group{margin:2px 0 6px;min-width:0}',
  '.dsh-notes-search-group-head{display:flex;align-items:baseline;flex-wrap:wrap;gap:1px 6px;min-width:0;padding:4px 8px 2px}',
  `.dsh-notes-search-group-title{flex:0 1 auto;min-width:0;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:${sc(12.5)};font-weight:600;color:var(--dsw-alias-label-primary)}`,
  `.dsh-notes-search-group-rel{flex:1 1 ${sc(80)};min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:${sc(10.5)};line-height:1.6;color:var(--dsw-alias-label-secondary)}`,
  `.dsh-notes-search-hit{display:flex;align-items:baseline;gap:6px;width:100%;min-width:0;box-sizing:border-box;appearance:none;border:none;background:transparent;color:inherit;font:inherit;text-align:left;padding:4px 8px 4px 10px;border-radius:6px;cursor:pointer}`,
  '.dsh-notes-search-hit:hover{background:var(--dsw-alias-bg-layer-2)}',
  `.dsh-notes-search-line{flex:0 0 auto;min-width:${sc(26)};text-align:right;font-family:var(--dsw-font-mono,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:${sc(10.5)};line-height:1.7;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}`,
  `.dsh-notes-search-snippet{flex:1 1 auto;min-width:0;font-size:${sc(12)};line-height:1.65;color:var(--dsw-alias-label-primary);white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word}`,
  '.dsh-notes-search-ellipsis,.dsh-notes-links-ellipsis{color:var(--dsw-alias-label-secondary)}',
  '.dsh-notes-search-mark{background:color-mix(in srgb, var(--dsw-alias-brand-primary) 24%, transparent);color:var(--dsw-alias-label-primary);border-radius:3px;padding:0 1px;font-weight:600}',

  '.dsh-notes-links-head{display:flex;align-items:flex-start;flex-wrap:wrap;gap:4px;flex:0 0 auto;min-width:0;padding:5px 6px 5px 8px;border-bottom:1px solid var(--dsw-alias-border-l1)}',
  `.dsh-notes-links-titlewrap{flex:1 1 ${sc(100)};min-width:0;display:flex;flex-direction:column;gap:1px}`,
  `.dsh-notes-links-kicker{font-size:${sc(10)};line-height:1.45;letter-spacing:.02em;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}`,
  `.dsh-notes-links-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:${sc(12.5)};font-weight:600;color:var(--dsw-alias-label-primary)}`,
  `.dsh-notes-links-rel{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:${sc(10.5)};line-height:1.55;color:var(--dsw-alias-label-secondary)}`,
  `.dsh-notes-links-refresh{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;min-width:${sc(24)};padding:2px 4px}`,
  `.dsh-notes-links-state{padding:5px 9px;font-size:${sc(11.5)};line-height:1.65;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}`,
  '.dsh-notes-links-section{min-width:0;padding:1px 0 5px}',
  '.dsh-notes-links-section+.dsh-notes-links-section{border-top:1px solid var(--dsw-alias-border-l1);margin-top:2px}',
  '.dsh-notes-links-section-head{display:flex;align-items:baseline;flex-wrap:wrap;gap:1px 5px;min-width:0;padding:5px 8px 2px}',
  `.dsh-notes-links-section-title{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:${sc(12)};font-weight:600;letter-spacing:.01em;color:var(--dsw-alias-label-primary)}`,
  `.dsh-notes-links-section-meta{flex:1 1 auto;min-width:0;text-align:right;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:${sc(10.5)};line-height:1.6;color:var(--dsw-alias-label-secondary)}`,
  '.dsh-notes-links-group{min-width:0}',
  '.dsh-notes-links-item{display:flex;flex-direction:column;align-items:stretch;gap:2px;width:100%;min-width:0;box-sizing:border-box;appearance:none;border:none;background:transparent;color:inherit;font:inherit;text-align:left;margin:0;padding:4px 8px;border-radius:6px;overflow-wrap:anywhere}',
  '.dsh-notes-links-item[type="button"]{cursor:pointer}',
  '.dsh-notes-links-item[type="button"]:hover{background:var(--dsw-alias-bg-layer-2)}',
  '.dsh-notes-links-item-meta{display:flex;align-items:baseline;flex-wrap:wrap;gap:1px 5px;min-width:0}',
  // 来源标题 / 出链 target 必须完整可读(尤其是"未解析"的目标名):窄栏或大字号下
  // 宁可换行也不省略;更长的 relPath 才用省略号(它只是辅助定位,title 里有全文)。
  `.dsh-notes-links-item-title{flex:0 0 auto;min-width:0;max-width:100%;overflow-wrap:anywhere;word-break:break-word;white-space:normal;line-height:1.5;font-size:${sc(12)};font-weight:600;color:var(--dsw-alias-label-primary)}`,
  `.dsh-notes-links-item-rel{flex:1 1 ${sc(70)};min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:${sc(10.5)};line-height:1.6;color:var(--dsw-alias-label-secondary)}`,
  `.dsh-notes-links-badge{flex:0 0 auto;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:${sc(10)};line-height:1.55;padding:0 5px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary)}`,
  '.dsh-notes-links-badge-ok{color:var(--dsw-alias-state-success-primary);border-color:color-mix(in srgb, var(--dsw-alias-state-success-primary) 35%, transparent)}',
  '.dsh-notes-links-badge-warn{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1)}',
  '.dsh-notes-links-badge-muted{opacity:.85}',
  `.dsh-notes-links-occ{display:flex;align-items:baseline;gap:6px;min-width:0}`,
  '.dsh-notes-links-occs{display:flex;flex-direction:column;gap:1px;min-width:0;padding:0 8px 2px 12px}',
  `.dsh-notes-links-line{flex:0 0 auto;min-width:${sc(24)};text-align:right;font-family:var(--dsw-font-mono,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:${sc(10.5)};line-height:1.7;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}`,
  `.dsh-notes-links-snippet{flex:1 1 auto;min-width:0;font-size:${sc(11.5)};line-height:1.65;color:var(--dsw-alias-label-secondary);white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word}`,
  '.dsh-notes-links-snippet-mark{background:color-mix(in srgb, var(--dsw-alias-brand-primary) 16%, transparent);color:var(--dsw-alias-label-primary);border-radius:3px;padding:0 1px;font-weight:500}',
  `.dsh-notes-links-empty{display:block;padding:2px 8px 4px;font-size:${sc(11.5)};line-height:1.65;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}`,
  `.dsh-notes-links-target>.dsh-notes-links-empty{padding:0;font-size:${sc(11)}}`,
  '.dsh-notes-links-ambiguous{min-width:0}',
  '.dsh-notes-links-ambiguous>.dsh-notes-xnotice{margin:4px 8px}',
  '.dsh-notes-links-candidates{list-style:none;margin:1px 0 3px;padding:0 0 0 8px;display:flex;flex-direction:column;gap:1px;min-width:0}',
  '.dsh-notes-links-candidates>li{list-style:none;min-width:0;margin:0;padding:0}',
  '.dsh-notes-links-candidate{padding-left:10px;border-left:1px solid var(--dsw-alias-border-l1);border-radius:0 6px 6px 0}',

  /* 分隔条 / 收起条 */
  '.dsh-notes-resizer{flex:0 0 auto;width:4px;cursor:col-resize;background:transparent}',
  '.dsh-notes-resizer:hover{background:var(--dsw-alias-border-l2)}',
  `.dsh-notes-rail{flex:0 0 auto;display:flex;flex-direction:column;align-items:center;gap:4px;width:${sc(30)};padding:4px 0;border-right:1px solid var(--dsw-alias-border-l1);background:var(--dsw-specific-sidebar-fill)}`,
  `.dsh-notes-rail .dsh-notes-btn{min-width:${sc(24)};padding:3px 0;font-size:${sc(17)};line-height:1;text-align:center}`,
  '.dsh-notes-toolbar{display:flex;align-items:center;gap:2px;flex:0 0 auto}',
  `.dsh-notes-toolbar .dsh-notes-btn{min-width:${sc(24)};padding:2px 0;font-size:${sc(16)};line-height:1.2;text-align:center}`,

  /* 分栏 + 标签栏(P6) */
  '.dsh-notes-area{flex:1 1 auto;min-width:0;min-height:0;display:flex}',
  '.dsh-notes-pane{flex:1 1 0;min-width:0;min-height:0;display:flex;flex-direction:column;overflow:hidden}',
  '.dsh-notes-area-split .dsh-notes-pane+.dsh-notes-pane{border-left:1px solid var(--dsw-alias-border-l2)}',
  '.dsh-notes-pane-body{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;overflow:hidden}',
  '.dsh-notes-tabpage{flex:1 1 auto;min-height:0;flex-direction:column}',
  '.dsh-notes-tabstrip{flex:0 0 auto;display:flex;align-items:center;gap:2px;padding:2px 4px;overflow:visible;border-bottom:1px solid var(--dsw-alias-border-l1);background:var(--dsw-specific-sidebar-fill)}',
  // 标签自己滚动;右侧的「打开 / 分屏 / 合并」永远留在可视区
  '.dsh-notes-tabstrip-tabs{flex:1 1 auto;min-width:0;display:flex;align-items:center;gap:2px;overflow-x:auto;overflow-y:hidden;scrollbar-width:thin}',
  '.dsh-notes-tabstrip-actions{flex:0 0 auto;display:flex;align-items:center;gap:2px}',
  '.dsh-notes-tabstrip .dsh-notes-open-btn{display:inline-flex;align-items:center;gap:3px;padding:1px 6px}',
  '.dsh-notes-tab-drop{flex:0 0 auto;align-self:stretch;width:2px;margin:2px 1px;border-radius:1px;background:var(--dsw-alias-brand-primary)}',
  '.dsh-notes-pane-drop{background:color-mix(in srgb, var(--dsw-alias-brand-primary) 6%, transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb, var(--dsw-alias-brand-primary) 35%, transparent)}',
  '.dsh-notes-tabstrip-on{background:var(--dsw-alias-bg-layer-1)}',
  `.dsh-notes-tabstrip .dsh-notes-btn{flex:0 0 auto;min-width:${sc(20)};padding:1px 4px;font-size:${sc(12)}}`,
  `.dsh-notes-tab{flex:0 0 auto;display:flex;align-items:center;gap:3px;max-width:${sc(150)};padding:1px 4px 1px 7px;border:1px solid transparent;border-radius:5px;font-size:${sc(11.5)};color:var(--dsw-alias-label-secondary);cursor:pointer;user-select:none}`,
  '.dsh-notes-tab:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}',
  '.dsh-notes-tab-on{background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-border-l1);color:var(--dsw-alias-label-primary);font-weight:600}',
  '.dsh-notes-tab-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
  `.dsh-notes-tab-badge{font-size:${sc(10)};opacity:.7}`,
  `.dsh-notes-tab-close{appearance:none;border:none;background:transparent;color:inherit;font:inherit;font-size:${sc(12)};line-height:1;padding:0 2px;border-radius:3px;cursor:pointer;opacity:.55}`,
  '.dsh-notes-tab-close:hover{opacity:1;background:var(--dsw-alias-bg-layer-1)}',
  /* 纳入管理面板(候选/杂项) */
  '.dsh-notes-missing{flex:0 0 auto;display:flex;flex-direction:column;gap:6px;margin:6px;padding:9px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1)}',
  `.dsh-notes-missing-title{font-size:${sc(12.5)};font-weight:600}`,
  '.dsh-notes-missing-actions{display:flex;align-items:center;gap:4px;flex-wrap:wrap}',
  `.dsh-notes-missing .dsh-notes-input{font-size:${sc(11)}}`,
  /* 右键菜单 / 菜单族:材质与边框来自上面那条唯一规则,这里只管几何与节奏。 */
  // 宽度跟文字走(`fit-content`,下限 184):以前的固定 260px 让"插入链接"这种短文案
  // 右边空一大片,看着像很旧的系统菜单。
  // ⚠️ 下限必须写成 `min(设计值, 可用宽度)`:CSS 里 **min-width 会压过 max-width**,
  // 而 sc() 的下限在 1.5× 会翻 1.5 倍 —— 单写 `min-width:${sc(184)}` 时窄栏(210px)+大字
  // 会撑出侧栏(实测 282px 的下限压过 202px 的上限,菜单整整溢出 91px)。
  // 同时给 `box-sizing:border-box`:否则 min/max-width 只约束**内容盒**,再加上 padding 与
  // 1px 边框,窄栏里会多出约 12px(实测 210px 栏 + 1.5× 时菜单右缘压出侧栏 11.8px)。
  `.dsh-notes-context{position:fixed;z-index:80;box-sizing:border-box;width:fit-content;min-width:min(${sc(184)},calc(100vw - 16px));max-width:min(300px,calc(100vw - 16px));padding:${FLOAT.padMenu}px;border-radius:${FLOAT.rMenu}px;box-shadow:${FLOAT.shadowMenu}}`,
  `.dsh-notes-menu{display:flex;flex-direction:column;gap:${FLOAT.gapItem}px;min-width:0}`,
  '.dsh-notes-menu-row{position:relative}',
  // 行高 28(设计值,随字号缩放)+ 固定项间 2 + 左右 10:1× 与 1.5× 下都是同一种节奏,
  // 不会出现"某一行更高 / 空隙忽大忽小"(旧版 line-height 1.65 + padding 5 会让行高
  // 跟着字体度量走)。hover / 焦点填充统一走下面那条 hover 规则(FLOAT.hover)。
  `.dsh-notes-menu-item{display:flex;align-items:center;gap:8px;width:100%;min-height:${sc(FLOAT.rowItem)};appearance:none;border:none;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:${sc(12)};line-height:1.35;text-align:left;padding:0 ${FLOAT.padItemX}px;border-radius:${FLOAT.rItem}px;cursor:pointer;transition:background .1s ease}`,
  '.dsh-notes-menu-item[disabled]{opacity:.55;cursor:default}',
  // 图标列(只在"插入"这类纯动作清单里给,帮扫读;颜色是 secondary 单色,不新画一套图形)
  '.dsh-notes-menu-icon{flex:0 0 auto;display:flex;align-items:center;color:var(--dsw-alias-label-secondary);opacity:.9;transition:color .1s ease,opacity .1s ease}',
  '.dsh-notes-menu-item:hover:not([disabled]) .dsh-notes-menu-icon{color:var(--dsw-alias-label-primary);opacity:1}',
  '.dsh-notes-menu-label{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
  `.dsh-notes-menu-key{flex:0 0 auto;font-size:${sc(11)};color:var(--dsw-alias-label-secondary)}`,
  '.dsh-notes-menu-arrow{flex:0 0 auto;color:var(--dsw-alias-label-secondary)}',
  // 分组之间只用一条 1px 极淡分隔(整族一致;不另用大留白当分隔)
  // `flex:0 0 auto` 不能省:动作菜单本身是 `overflow-y:auto` 的 flex 列,内容超过
  // max-height 时 flex 会把 1px 分隔条**压成 0**(实测:菜单滚起来后分组线整条消失)。
  '.dsh-notes-menu-sep{flex:0 0 auto;height:1px;margin:3px 5px;background:var(--dsw-alias-border-l1)}',
  `.dsh-notes-submenu{position:absolute;left:100%;top:-6px;margin-left:4px;z-index:81;box-sizing:border-box;width:fit-content;min-width:min(${sc(168)},calc(100vw - 24px));max-width:min(300px,calc(100vw - 24px));max-height:min(70vh,420px);overflow:auto;padding:${FLOAT.padMenu}px;border-radius:${FLOAT.rMenu}px;box-shadow:${FLOAT.shadowMenu}}`,
  // 悬停桥:父项与子菜单之间那 4px 也算子菜单的命中区,指针跨缝不会"掉落"
  '.dsh-notes-submenu::before{content:"";position:absolute;left:-6px;top:0;bottom:0;width:6px}',
  '.dsh-notes-chip{display:inline-flex;align-items:center;gap:6px;min-width:0}',
  '.dsh-notes-chip>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
  `.dsh-notes-ws{appearance:none;border:none;background:transparent;color:inherit;font:inherit;font-size:${sc(11)};padding:0 2px;margin-right:4px;cursor:pointer;border-radius:4px;max-width:${sc(150)};overflow:hidden;text-overflow:ellipsis;white-space:nowrap}`,
  '.dsh-notes-ws:hover{background:var(--dsw-alias-bg-layer-2)}',
  // 工作区菜单与右键菜单同一套(FLOAT):同一个 header 里点开的两类浮层不该换皮肤
  `.dsh-notes-wsmenu{position:absolute;z-index:60;top:${sc(29)};left:8px;box-sizing:border-box;width:fit-content;min-width:min(${sc(200)},calc(100% - 16px));max-width:min(320px,calc(100% - 16px));max-height:60%;overflow:auto;display:flex;flex-direction:column;gap:${FLOAT.gapItem}px;padding:${FLOAT.padMenu}px;border-radius:${FLOAT.rMenu}px;box-shadow:${FLOAT.shadowMenu}}`,
  `.dsh-notes-wsmenu-item{display:flex;align-items:center;gap:8px;width:100%;min-height:${sc(FLOAT.rowItem)};appearance:none;border:none;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:${sc(12)};line-height:1.35;text-align:left;padding:0 ${FLOAT.padItemX}px;border-radius:${FLOAT.rItem}px;cursor:pointer;transition:background .1s ease}`,
  '.dsh-notes-wsmenu-on{font-weight:600}',
  '.dsh-notes-wsmenu-name{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
  '.dsh-notes-wsmenu-add{flex:0 0 auto;padding:4px 0 0;margin-top:2px;border-top:1px solid var(--dsw-alias-border-l1)}',
  `.dsh-notes-panel-overlay{position:absolute;inset:0;z-index:70;display:flex;align-items:flex-start;justify-content:center;padding-top:${sc(34)};background:color-mix(in srgb, var(--dsw-alias-bg-base) 55%, transparent)}`,
  // 面板族:比菜单更松的一级(圆角 13 / 更散的阴影),材质与 1px 边框同样来自唯一那条规则。
  // 面板里**只有一种内边距节奏**:头 8 / 条 6 / 行 3,横向一律 10。
  `.dsh-notes-panel{width:96%;max-width:760px;height:80%;display:flex;flex-direction:column;border-radius:${FLOAT.rPanel}px;box-shadow:${FLOAT.shadowPanel};overflow:hidden}`,
  `.dsh-notes-panel .dsh-notes-btn{border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);border-radius:${FLOAT.rItem}px;padding:3px ${FLOAT.padItemX}px;font-size:${sc(12)}}`,
  '.dsh-notes-panel .dsh-notes-btn:hover:not([disabled]){border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1)}',
  `.dsh-notes-panel-sm{max-width:520px;height:auto;max-height:72%;margin-top:${sc(34)}}`,
  `.dsh-notes-panel-note{flex:0 0 auto;padding:6px 10px;font-size:${sc(11)};line-height:1.6;color:var(--dsw-alias-label-secondary);border-bottom:1px solid var(--dsw-alias-border-l1)}`,
  '.dsh-notes-panel-pad{padding:10px}',
  '.dsh-notes-panel-head{flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:8px 10px;border-bottom:1px solid var(--dsw-alias-border-l1)}',
  `.dsh-notes-panel-title{font-size:${sc(12.5)};font-weight:600;white-space:nowrap;letter-spacing:.01em}`,
  `.dsh-notes-panel-stats{font-size:${sc(11)};color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}`,
  '.dsh-notes-panel-bar{flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:6px 10px;border-bottom:1px solid var(--dsw-alias-border-l1)}',
  '.dsh-notes-panel-search{flex:1 1 auto}',
  '.dsh-notes-panel-segments{flex:0 0 auto;display:flex;align-items:center;gap:2px}',
  `.dsh-notes-panel-scope{flex:0 0 auto;display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:6px 10px;font-size:${sc(11)};border-bottom:1px solid var(--dsw-alias-border-l1)}`,
  `.dsh-notes-scope-chip{display:inline-flex;align-items:center;gap:2px;padding:1px 3px 1px 7px;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;font-size:${sc(11)}}`,
  `.dsh-notes-scope-chip .dsh-notes-btn{font-size:${sc(11)};padding:0 3px;line-height:1.3}`,
  `.dsh-notes-scope-input{flex:0 1 ${sc(130)};min-width:${sc(90)};font-size:${sc(11)};padding:2px 6px}`,
  `.dsh-notes-panel-crumb{flex:0 0 auto;display:flex;align-items:center;gap:6px;padding:6px 10px;font-size:${sc(11)};color:var(--dsw-alias-label-secondary);border-bottom:1px solid var(--dsw-alias-border-l1)}`,
  `.dsh-notes-panel-error{flex:0 0 auto;display:flex;align-items:center;gap:6px;padding:5px 10px;font-size:${sc(12)};color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent)}`,
  '.dsh-notes-panel-body{flex:1 1 auto;min-height:0;overflow:auto;padding:4px 0}',
  // 排序:「最近」段默认按修改时间倒序,主键 4 选 1 + 一个方向按钮
  `.dsh-notes-panel-sort{flex:0 0 auto;display:flex;align-items:center;gap:6px;padding:6px 10px;font-size:${sc(11)};border-bottom:1px solid var(--dsw-alias-border-l1)}`,
  `.dsh-notes-sort-select{flex:0 1 ${sc(120)};min-width:${sc(88)};font-size:${sc(11)};padding:2px 6px}`,
  `.dsh-notes-sort-dir{min-width:${sc(24)};padding:2px 0;text-align:center;font-size:${sc(12)}}`,
  // 每行的修改时间(认不出时间的文件不显示这一列 —— 别拿假时间骗人)
  `.dsh-notes-panel-stamp{flex:0 0 auto;font-size:${sc(11)};font-variant-numeric:tabular-nums;white-space:nowrap}`,
  // 目录选择器:压在纳入管理面板**上面**(它自己是一个 overlay,套在同一个绝对定位祖先里)
  '.dsh-notes-panel-overlay-top{z-index:80}',
  `.dsh-notes-dirpicker-crumbs{flex:0 0 auto;display:flex;align-items:center;gap:4px;flex-wrap:wrap;padding:6px 10px;border-bottom:1px solid var(--dsw-alias-border-l1)}`,
  `.dsh-notes-dirpicker-crumb{max-width:${sc(150)};overflow:hidden;text-overflow:ellipsis;white-space:nowrap}`,
  '.dsh-notes-dirpicker-body{display:flex;flex-direction:column;padding:4px 6px}',
  `.dsh-notes-dirpicker-row{display:flex;align-items:center;gap:8px;width:100%;min-height:${sc(FLOAT.rowItem)};appearance:none;border:none;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:${sc(12.5)};text-align:left;padding:0 ${FLOAT.padItemX}px;border-radius:${FLOAT.rItem}px;cursor:pointer;transition:background .1s ease}`,
  '.dsh-notes-dirpicker-row>svg{flex:0 0 auto;color:var(--dsw-alias-label-secondary)}',
  '.dsh-notes-dirpicker-name{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
  `.dsh-notes-dirpicker-go{flex:0 0 auto;font-size:${sc(11)};opacity:0;transition:opacity .12s ease}`,
  '.dsh-notes-dirpicker-row:hover .dsh-notes-dirpicker-go{opacity:1}',
  `.dsh-notes-dirpicker-more{padding:4px 8px;font-size:${sc(11)}}`,
  `.dsh-notes-panel-row{display:flex;align-items:center;gap:8px;min-height:${sc(FLOAT.rowItem)};padding:3px 10px;border-radius:${FLOAT.rItem}px;transition:background .1s ease}`,
  '.dsh-notes-panel-name{flex:1 1 auto;min-width:0;display:flex;align-items:baseline;gap:8px;appearance:none;border:none;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;overflow:hidden}',
  `.dsh-notes-panel-title2{font-size:${sc(12.5)};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:45%}`,
  `.dsh-notes-panel-name .dsh-notes-mono{font-size:${sc(11)};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1 1 auto;min-width:0}`,
  '.dsh-notes-panel-group{margin:2px 0 6px}',
  `.dsh-notes-panel-grouph{width:100%;display:flex;align-items:center;gap:8px;min-height:${sc(FLOAT.rowItem)};appearance:none;border:none;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:${sc(12)};font-weight:600;text-align:left;padding:0 10px;border-radius:${FLOAT.rItem}px;cursor:pointer}`,
  '.dsh-notes-panel-grouplist{padding-left:10px}',
  `.dsh-notes-panel-more{appearance:none;border:none;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:${sc(11)};padding:2px 10px;cursor:pointer}`,
  '.dsh-notes-panel-globs{margin-top:8px;border-top:1px solid var(--dsw-alias-border-l1);padding-top:6px}',
  `.dsh-notes-panel-rule{display:flex;align-items:center;gap:8px;padding:3px 10px;font-size:${sc(12)}}`,
  '.dsh-notes-panel-rule .dsh-notes-mono{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
  '.dsh-notes-trash-list{flex:1 1 auto;min-height:0;overflow:auto;padding:6px 8px}',
  `.dsh-notes-trash-row{display:flex;align-items:center;gap:8px;min-height:${sc(30)};padding:0 8px;border-radius:${FLOAT.rItem}px;transition:background .1s ease}`,
  '.dsh-notes-trash-row>svg{flex:0 0 auto;color:var(--dsw-alias-label-secondary)}',
  `.dsh-notes-trash-empty{display:flex;flex-direction:column;align-items:center;gap:6px;padding:${sc(26)} 10px;color:var(--dsw-alias-label-secondary);font-size:${sc(12)}}`,
  '.dsh-notes-trash-empty svg{opacity:.5}',
  `.dsh-notes-trash-name{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:${sc(12.5)}}`,
  `.dsh-notes-trash-meta{flex:0 0 auto;font-size:${sc(11)};color:var(--dsw-alias-label-secondary)}`,
  '.dsh-notes-trash-danger{color:var(--dsw-alias-state-error-primary)}',
  `.dsh-notes-panel-foot{flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:6px 10px;border-top:1px solid var(--dsw-alias-border-l1);font-size:${sc(11)}}`,
  '.dsh-notes-panel-foot .dsh-notes-dim{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',

  /* 编辑区 */
  '.dsh-notes-editor{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;overflow:auto}',
  // 编辑器栏自己是尺寸查询容器:按**实际可用宽度**决定哪些工具直接露出、哪些收进菜单
  // (见文件末尾的 @container 规则)。不是按视口宽度 —— 右侧栏 / 分屏后各栏宽度各不相同。
  '.dsh-notes-editor-pane{display:flex;flex-direction:column;height:100%;min-height:0;flex:1 1 auto;container-type:inline-size;container-name:dsh-notes-editor}',
  `.dsh-notes-editor-bar{position:relative;display:flex;align-items:center;gap:4px;flex:0 0 auto;min-height:${sc(32)};padding:2px 8px;border-bottom:1px solid var(--dsw-alias-border-l1)}`,
  /* 工具栏是**一行**命令。不再靠横向滚动塞满 22 个图标:核心动作直接露出,其余
     收进有文字的「插入 / 更多」菜单(容器查询 + 纯模型 toolbar-model.ts)。
     `overflow-x:auto` 只留作极端字号/超窄的兜底,正常宽度下不会出现滚动条。 */
  '.dsh-notes-editor-tools{flex:1 1 auto;min-width:0;overflow-x:auto;overflow-y:hidden;flex-wrap:nowrap;scrollbar-width:thin;padding-right:2px}',
  '.dsh-notes-tool-group{display:inline-flex;align-items:center;gap:2px;flex:0 0 auto}',
  // 带文字的菜单按钮:12px 字号 + caret;比图标宽一点,但比 22 个图标省得多,也不用猜图标
  `.dsh-notes-editor-tools .dsh-notes-menu-btn{display:inline-flex;align-items:center;justify-content:center;gap:2px;min-width:0;padding:2px 6px;font-size:${sc(12)};font-weight:500;line-height:1.4;color:var(--dsw-alias-label-primary)}`,
  '.dsh-notes-menu-btn .dsh-notes-caret-mark{opacity:.65}',
  /* 整篇动作(预览/源码 + 保存):固定在右侧,**不参与横向滚动**。
     以前它们排在工具栏末尾,默认侧栏宽度下被挤出可视区(用户审计:工具栏 662/334)。 */
  '.dsh-notes-editor-actions{flex:0 0 auto;display:flex;align-items:center;gap:2px;margin-left:2px}',
  /* 每栏的三态模式按钮组(阅读 / 预览 / 源码):固定右簇里,紧凑分段 + aria-pressed 高亮。
     按钮比普通工具按钮小一号,尽量不挤压既有的撤销/标题/插入/更多分组。 */
  '.dsh-notes-mode-seg{flex:0 0 auto;display:inline-flex;align-items:center;gap:0;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:1px;background:color-mix(in srgb, var(--dsw-alias-bg-layer-1) 55%, transparent)}',
  `.dsh-notes-toolbar .dsh-notes-mode-seg .dsh-notes-btn{min-width:0;min-height:0;padding:2px 5px;font-size:${sc(11)};line-height:1.45;border-radius:6px}`,
  '.dsh-notes-toolbar .dsh-notes-mode-seg .dsh-notes-btn+.dsh-notes-btn{margin-left:1px}',
  '.dsh-notes-toolbar .dsh-notes-mode-seg .dsh-notes-btn[aria-pressed="true"]{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-weight:600}',
  /* 阅读态编辑条左侧的安静标识("阅读 · 只读");模式按钮在右侧。 */
  `.dsh-notes-reading-label{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:${sc(11.5)};font-weight:600;line-height:1.6;letter-spacing:.02em;color:var(--dsw-alias-label-secondary)}`,
  /* 阅读正文是一个可聚焦的只读 textbox(为了 Ctrl/Cmd+F 与键盘滚动),但不该整块套上
     按钮式的蓝色焦点框 —— 去掉聚焦描边,保留其内部文本选区高亮。 */
  '.dsh-notes-root .dsh-notes-reading .cm-content:focus-visible{outline:none}',
  '.dsh-notes-editor-tools::-webkit-scrollbar{height:6px}',
  '.dsh-notes-editor-tools::-webkit-scrollbar-thumb{background:var(--dsw-alias-border-l2);border-radius:3px}',
  `.dsh-notes-editor-tools .dsh-notes-btn{min-width:${sc(24)};min-height:${sc(24)};padding:2px 4px;display:inline-flex;align-items:center;justify-content:center;gap:1px}`,
  /* 分组之间的细分隔线(不参与收缩,免得被挤没) */
  `.dsh-notes-sep{flex:0 0 auto;align-self:center;width:1px;height:${sc(15)};margin:0 4px;background:var(--dsw-alias-border-l1);opacity:.75}`,
  `.dsh-notes-h-mark{font-size:${sc(12)};font-weight:700;line-height:1}`,
  `.dsh-notes-caret-mark{font-size:${sc(8)};line-height:1;opacity:.75}`,
  /* 弹出面板:挂在编辑器条上(不是工具栏里)—— 工具栏是 overflow:auto,放里面会被裁掉 */
  // 弹层(菜单族):与右键菜单同一套材质 / 圆角 / 阴影 / 行节奏;宽度跟内容走。
  `.dsh-notes-popover{position:absolute;top:100%;z-index:80;display:flex;flex-direction:column;gap:${FLOAT.gapItem}px;box-sizing:border-box;width:fit-content;min-width:min(${sc(164)},calc(100% - 8px));max-width:min(300px,92%);padding:${FLOAT.padMenu}px;border-radius:${FLOAT.rMenu}px;box-shadow:${FLOAT.shadowMenu}}`,
  // 表单式弹层(链接 / 公式):同一套控件高度与圆角,只是内边距松一档
  `.dsh-notes-popover-form{gap:6px;padding:8px;min-width:min(${sc(236)},calc(100% - 8px))}`,
  `.dsh-notes-popover .dsh-notes-input{border-radius:${FLOAT.rItem}px;min-height:${sc(28)};padding:3px 9px;font-size:${sc(12.5)}}`,
  `.dsh-notes-popover .dsh-notes-btn{border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);border-radius:${FLOAT.rItem}px;padding:3px ${FLOAT.padItemX}px;min-height:${sc(26)};font-size:${sc(12)}}`,
  '.dsh-notes-popover .dsh-notes-btn:hover:not([disabled]){border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary)}',
  '.dsh-notes-popover-input{width:100%;box-sizing:border-box}',
  '.dsh-notes-popover-row{display:flex;align-items:center;gap:6px}',
  `.dsh-notes-popover-label{font-size:${sc(11)};line-height:1.6;color:var(--dsw-alias-label-secondary);white-space:nowrap;padding:0 2px}`,
  /* 工具栏动作菜单(插入 / 更多):复用 popover 的材质与定位;宽度跟着侧栏自适应,
     高度受视口限制可滚动。每一项都是带文字的 menuitem(方向键/Home/End 由 ActionMenu 管)。 */
  `.dsh-notes-popover.dsh-notes-actionmenu{box-sizing:border-box;width:fit-content;min-width:min(${sc(188)},calc(100% - 8px));max-width:min(300px,calc(100% - 8px));max-height:min(62vh,460px);overflow-y:auto;overscroll-behavior:contain;gap:${FLOAT.gapItem}px;padding:${FLOAT.padMenu}px;margin-top:2px}`,
  // 分组标题:11px、正常字距(旧的 .03em 是为全大写服务的,中文/小写时代显得"老派")
  `.dsh-notes-actionmenu-title{flex:0 0 auto;padding:6px ${FLOAT.padItemX}px 3px;font-size:${sc(11)};font-weight:600;line-height:1.4;letter-spacing:0;color:var(--dsw-alias-label-secondary)}`,
  '.dsh-notes-actionmenu-chips{flex:0 0 auto;display:flex;flex-wrap:wrap;gap:4px;padding:2px 0 4px}',
  `.dsh-notes-actionmenu-chip{appearance:none;min-width:${sc(28)};flex:0 0 auto;border:1px solid var(--dsw-alias-border-l1);border-radius:${FLOAT.rItem}px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:${sc(11.5)};line-height:1.5;padding:2px 6px;cursor:pointer;text-align:center}`,
  '.dsh-notes-actionmenu-chip:hover:not([disabled]){border-color:var(--dsw-alias-brand-primary)}',
  '.dsh-notes-actionmenu-chip[disabled]{opacity:.55;cursor:default}',
  /* 表格选择网格:悬停高亮已选的行×列 */
  '.dsh-notes-grid{display:flex;flex-direction:column;gap:2px;padding:2px}',
  '.dsh-notes-grid-row{display:flex;gap:2px}',
  `.dsh-notes-grid-cell{appearance:none;width:${sc(14)};height:${sc(14)};padding:0;border:1px solid var(--dsw-alias-border-l2);border-radius:2px;background:var(--dsw-alias-bg-layer-1);cursor:pointer}`,
  '.dsh-notes-grid-cell-on{background:color-mix(in srgb, var(--dsw-alias-brand-primary) 22%, transparent);border-color:var(--dsw-alias-brand-primary)}',
  // 状态条:固定一行,不折行;宽度不够时先挤掉字符数与路径(省略号 + title 看全文)
  `.dsh-notes-editor-status{flex:0 0 auto;display:flex;align-items:center;gap:10px;height:${sc(22)};padding:0 8px;font-size:${sc(11)};color:var(--dsw-alias-label-secondary);border-top:1px solid var(--dsw-alias-border-l1);white-space:nowrap;overflow:hidden}`,
  '.dsh-notes-status-state{flex:0 0 auto}',
  '.dsh-notes-status-chars{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}',
  '.dsh-notes-status-path{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;text-align:right}',
  '.dsh-notes-editor-host{flex:1 1 auto;min-height:0;overflow:hidden;display:flex}',
  '.dsh-notes-editor-host .cm-editor{flex:1 1 auto;min-width:0}',
  `.dsh-notes-editor-status{display:flex;align-items:center;gap:8px;flex:0 0 auto;padding:3px 10px;font-size:${sc(11)};color:var(--dsw-alias-label-secondary);border-top:1px solid var(--dsw-alias-border-l1)}`,
  `.dsh-notes-crash{flex:1 1 auto;min-height:0;overflow:auto;margin:0;padding:10px;font-family:var(--dsw-font-mono,ui-monospace,monospace);font-size:${sc(11)};line-height:1.5;white-space:pre-wrap;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1)}`,
  `.dsh-notes-notice{flex:0 0 auto;padding:4px 10px;font-size:${sc(12)};color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2);border-bottom:1px solid var(--dsw-alias-border-l1)}`,
  `.dsh-notes-conflict{display:flex;align-items:center;gap:8px;flex:0 0 auto;padding:5px 10px;font-size:${sc(12)};color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent);border-bottom:1px solid var(--dsw-alias-border-l1)}`,
  '.dsh-notes-conflict-text{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
  `.dsh-notes-empty{display:flex;align-items:center;justify-content:center;flex:1 1 auto;padding:${sc(16)};text-align:center;font-size:${sc(13)};line-height:1.7;color:var(--dsw-alias-label-secondary)}`,
  `.dsh-notes-placeholder{display:flex;flex-direction:column;gap:6px;padding:${sc(14)} ${sc(16)}}`,
  `.dsh-notes-placeholder-title{font-size:${sc(15)};font-weight:600}`,
  // 占位块里的路径用 mono(没有自己的字号,不给就会继承根字号 —— 根字号是设计基准 13px,
  // 而这里要的是"次要信息"的 11px)
  `.dsh-notes-placeholder .dsh-notes-mono{font-size:${sc(11)}}`,
  `.dsh-notes-dim{font-size:${sc(11)};line-height:1.6;color:var(--dsw-alias-label-secondary)}`,
  '.dsh-notes-mono{font-family:var(--dsw-font-mono,ui-monospace,SFMono-Regular,Menlo,monospace);word-break:break-all}',

  /* 字号 / 图标大小控件(标题栏上的 Aa + 浮层)
     挂在 `.dsh-notes-scale-wrap`(position:relative)上,所以浮层定位相对按钮;
     靠右所以 left:auto + right:0,不越出面板。 */
  '.dsh-notes-scale-wrap{position:relative;display:inline-flex;align-items:center}',
  '.dsh-notes-scale-btn{font-weight:600;letter-spacing:.02em}',
  `.dsh-notes-popover.dsh-notes-scale-pop{gap:8px;padding:8px;min-width:${sc(228)};left:auto;right:0;margin-top:4px;white-space:normal}`,
  '.dsh-notes-scale-head{display:flex;align-items:center;gap:6px;padding:0 2px}',
  `.dsh-notes-scale-value{flex:1 1 auto;text-align:right;font-size:${sc(11)};color:var(--dsw-alias-label-secondary)}`,
  // 五档预设 = 现代分段控件:整组一个浅底胶囊,选中项**只用底色 + 字重**浮起来
  // (旧的"描边 + 底色 + 加粗"三重叠加是它显旧的主因)。
  '.dsh-notes-scale-presets{display:flex;align-items:center;gap:2px;padding:2px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:color-mix(in srgb, var(--dsw-alias-bg-layer-1) 60%, transparent)}',
  `.dsh-notes-scale-preset{flex:1 1 0;appearance:none;border:none;border-radius:${FLOAT.rItem}px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:${sc(11)};line-height:1.5;min-height:${sc(24)};padding:0;text-align:center;cursor:pointer;transition:background .1s ease,color .1s ease}`,
  `.dsh-notes-scale-preset-on{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-weight:600}`,
  '.dsh-notes-scale-range{width:100%;margin:0;accent-color:var(--dsw-alias-brand-primary)}',
  `.dsh-notes-scale-hint{font-size:${sc(11)};line-height:1.6;color:var(--dsw-alias-label-secondary);white-space:normal;padding:0 2px}`,
  '.dsh-notes-scale-actions{display:flex;align-items:center;justify-content:flex-end;gap:4px}',

  /* 快速打开(Ctrl/Cmd+P):面板族的一员(圆角 13 / 面板阴影 / 同一材质)。
     以前它的框、阴影、圆角全写在组件行内样式里,和浮层家族各走各的;现在与面板共用一套。 */
  '.dsh-notes-quickopen-overlay{position:absolute;inset:0;z-index:70;display:flex;align-items:flex-start;justify-content:center;padding-top:48px;background:color-mix(in srgb, var(--dsw-alias-bg-base) 55%, transparent)}',
  `.dsh-notes-quickopen{width:88%;max-width:${sc(460)};max-height:62%;display:flex;flex-direction:column;border-radius:${FLOAT.rPanel}px;box-shadow:${FLOAT.shadowPanel};overflow:hidden}`,
  `.dsh-notes-quickopen-input{flex:0 0 auto;border:none;padding:${sc(9)} 12px;font:inherit;font-size:${sc(13)};color:var(--dsw-alias-label-primary);background:transparent;border-bottom:1px solid var(--dsw-alias-border-l1)}`,
  '.dsh-notes-quickopen-list{flex:1 1 auto;min-height:0;overflow:auto;padding:5px}',
  `.dsh-notes-quickopen-empty{padding:${sc(10)} 10px;font-size:${sc(12)};color:var(--dsw-alias-label-secondary)}`,
  `.dsh-notes-quickopen-row{display:flex;align-items:baseline;gap:8px;min-height:${sc(FLOAT.rowItem)};padding:0 ${FLOAT.padItemX}px;border-radius:${FLOAT.rItem}px;cursor:pointer}`,
  `.dsh-notes-quickopen-title{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:${sc(12.5)};color:var(--dsw-alias-label-primary)}`,
  `.dsh-notes-quickopen-rel{flex:0 0 auto;max-width:45%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:${sc(10.5)};color:var(--dsw-alias-label-secondary)}`,

  /* 浮层里 hover / 选中的**唯一**中性填充(菜单项 / 工作区项 / 面板行 / 目录行 / 回收站行 /
     标题胶囊 / 快速打开行)。以前是"label 9% 混合 + bg-layer-2"两套并存;统一放在最后,
     靠源码顺序压过各处的单独声明 —— `test/float-spec.test.mjs` 守着这一点。 */
  '.dsh-notes-menu-item:hover:not([disabled]),.dsh-notes-menu-item:focus-visible,.dsh-notes-wsmenu-item:hover,.dsh-notes-actionmenu-chip:hover:not([disabled]),.dsh-notes-panel-row:hover,.dsh-notes-panel-grouph:hover,.dsh-notes-dirpicker-row:hover,.dsh-notes-trash-row:hover,.dsh-notes-scale-preset:hover:not([aria-pressed="true"]),.dsh-notes-quickopen-row:hover,.dsh-notes-quickopen-row[aria-selected="true"]{background:' + FLOAT.hover + '}',

  /* 工具栏的按宽收起(容器 = `.dsh-notes-editor-pane` 的实际宽度,含分屏后的单栏)。
     三档阈值按 1.5× 字号预留余量;被收起的动作并没有消失 —— 它们在「插入 / 更多」菜单里:
       <540px:标题 H▾、历史版本图标 → 更多菜单;
       <480px:粗体/斜体 → 更多 → 文本格式;
       <360px:「插入」按钮 → 更多 → 插入(「更多」是完整的编辑命令面板)。 */
  '@container dsh-notes-editor (max-width:539px){.dsh-notes-tool-group.dsh-notes-tool-wide,.dsh-notes-tool-wide{display:none}}',
  '@container dsh-notes-editor (max-width:479px){.dsh-notes-tool-group.dsh-notes-tool-text{display:none}}',
  // 「插入」按钮的阈值用 em(跟容器字号走):1× 下约 254px 才收起、1.5× 下约 380px 才收起,
  // 这样常规窄栏(≈326px)在默认字号下仍看得到「插入」,放大字号时也不会挤到溢出。
  '@container dsh-notes-editor (max-width:19.5em){.dsh-notes-tool-group.dsh-notes-tool-insert{display:none}}',
  // 超窄编辑器栏(<260px):撤销/重做也收进「更多」(键盘 Ctrl/Cmd+Z 不变)
  '@container dsh-notes-editor (max-width:259px){.dsh-notes-tool-group.dsh-notes-tool-essentials{display:none}}',

  // 窄到 229px 以下时(通常是分屏后的单栏 + 1.5× 字号)「插入」菜单里那列图标会挤掉最长
  // 标签的字符(实测 210px + 1.5×:图标 21 + 间距 8 + 左右 20 = 49px 抢走了 202px 菜单的
  // 四分之一)。图标只是扫读辅助 —— 这种宽度下先保文字完整。
  '@container dsh-notes-editor (max-width:229px){.dsh-notes-menu-icon{display:none}}',
].join('\n')
