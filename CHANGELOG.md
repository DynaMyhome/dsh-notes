# 更新记录

本插件按 [语义化版本](https://semver.org/lang/zh-CN/) 打 tag;`v0.2.0` 是**首个带 tag 的发布**
(0.1.0 是开发期的初始版本,当时没有打 tag,仓库里也没有 release)。

## v0.9.2 — 放宽 DSH 版本声明上界(兼容 0.4)(2026-12-28)

### 变更

- `peerDependencies` 与 `devDependencies` 里的 `@deepseek-ai/dsh-tools` 上界由 `<0.3.0` 放宽到 `<0.5.0-0`,
  让 DSH 0.4 的插件兼容门禁不再把整个插件行禁用(`disabling profile plugin row …`)。
- 版本升至 `0.9.2`,根 `package.json` 与 `package-lock.json` 同步。

### 验证与边界

- `npm test` 全绿(424 / 424,0 fail / 0 skipped),与 v0.9.1 基线同一条。
- 本版**没有功能、文案、样式改动**,只放宽版本声明;0.4 下的界面行为仍需后续实机复核。

## v0.9.1 — 浮层家族统一:材质/圆角/阴影/行节奏收敛,菜单宽度跟内容(2026-12-24)

### 动机

同一屏里原本存在**两套浮层皮肤**:右键菜单/二级菜单走 `bg-layer-2` 硬底,动作菜单/表单弹层/面板走
`bg-overlay` + blur;圆角 8/10/14 混用、阴影多种强度、hover 有「label 9% 混合」与 `layer-2` 两套。
动作菜单与右键菜单在窄侧栏里还固定 260px 宽,短文案显得空、大字下又容易溢出。

### 浮层家族统一(只有一份规格)

- 材质收敛成**唯一一条规则**(`styles.ts` 顶部的 `FLOAT` 常量 + 全家族选择器):右键/二级/工作区/动作/
  表单弹层、纳入管理/历史/回收站/目录选择器等面板、快速打开、拖放跟随块与提示块共用宿主菜单 token
  (`--dsw-specific-menu` + `backdrop-filter`)与 1px `border-l2`;各浮层不再自带 background/border。
- 圆角由 8/10/14 收敛为**菜单 9 / 面板 13**(项内 6);阴影由**六种 → 两级**
  (`shadowMenu: 0 8px 24px rgba(0,0,0,.18)` 用于菜单族,`shadowPanel: 0 20px 56px rgba(0,0,0,.26)`
  用于面板族);hover/选中的中性填充由两套收敛为一条
  `color-mix(in srgb, var(--dsw-alias-label-primary) 10%, transparent)`。
- 行节奏统一为 **28 / 2 / 5 / 10**:行高 28(设计值走 `sc()` 随字号缩放)、项间距 2、容器内边距 5、
  项左右 10(后三者固定 px);去掉 line-height/padding 随字体度量漂移导致的「某行更高、空隙忽大忽小」。
- **菜单宽度跟内容走**(`width:fit-content`)并保留族内下限:插入菜单参考宽 **271.8 → 188**,
  右键菜单 **207.8 → 184**,`Aa` 字号面板 **241.8 → 228**;动作菜单/右键/子菜单/工作区菜单同步收紧。
- 动作菜单的两个分组之间统一加 1px `.dsh-notes-menu-sep`(与右键菜单同一条规则,带 `role="separator"`);
  **「插入 ▾」**的 8 项加 **14px 单色图标列**(复用 `icons.tsx`,只有插入清单有;命令面板不铺图标),
  图标在容器 ≤229px 时收起。右键/二级菜单的展开指示由文本字形 `›` 换成既有线性 `IconChevron`(12px)。
  `Aa` 五档预设改为整组一个浅底胶囊的**分段控件**(选中项用底色 + 字重,不再各带描边)。
- **快速打开并入面板族**:原来写在 `QuickOpen.tsx` 里的框/阴影/圆角/行样式内联样式全部移入
  `styles.ts` 的 `.dsh-notes-quickopen*`(约减去 90 行内联样式),改为面板族圆角 13 + 面板阴影 +
  同一材质/ hover 规则;其 `role=dialog/combobox/listbox/option`、过滤与键盘逻辑未动。

### 修复的两个真缺陷

- **1.5× 字号下窄栏菜单溢出**:`sc()` 会把 `min-width` 下限一并放大 1.5 倍,而 CSS 的 `min-width` 会压过
  `max-width` —— 单写 `min-width:sc(188)` 时 210px 侧栏下菜单会向右撑出约 90px。现在每个浮层的下限都写成
  `min-width:min(sc(设计值),calc(100vw/100% - 可用边距))`,并配 `box-sizing:border-box`,让 min/max 约束
  整个盒子(含 padding + 1px 边框);`Aa` 面板故意保留固定 `sc(228)` 下限(不与视口相减)。
- **滚动时分组分隔线消失**:动作菜单是 `overflow-y:auto` 的 flex 列,内容超过 `max-height` 时 1px 分隔条
  会被 flex 压成 0;`.dsh-notes-menu-sep` 加 `flex:0 0 auto` 后滚动中保持 1px 可见。

### 非目标(本版没有做的事)

- **无功能、文案、快捷键、路由、工具变化**:既有 `role/aria` 属性、方向键/Home/End 导航、Esc 关闭并归还
  焦点、QuickOpen 的 dialog/combobox 语义与过滤逻辑、全部快捷键、ZH/EN 字典键均未改(没有新增可见文案);
  `maintenance.json` 与 `knowledge` 工具/任何 Host 路由也未改。改动只在样式/几何/图标映射、客户端构建产物
  与浮层契约测试。

### 验证与边界

- `npm test`:**424 / 424 全绿**(v0.9.0 基线 413 + 新增 `test/float-spec.test.mjs` **11 条**),
  0 fail / 0 skipped。`float-spec` 守着:唯一材质规则、各浮层不自带 background/border、两级圆角/阴影、
  `FLOAT` 常量与文档一致、行节奏不随字体漂移、唯一 hover、1px 分隔条 `flex:0 0 auto`、分组分隔与插入图标列、
  QuickOpen 不含自写浮层样式、构建产物已同步、窄栏 `min()` + border-box。
- `node scripts/build-graph.mjs`:**files 49, cycles 0**;`node --check lib/index.js` 与
  `node --check lib/client.js` 均通过;`git diff --check -- . ':!lib/client.js'` 干净,
  `git diff --check -- lib/client.js` 也退出 0(本次 `npm run build` 产物字节与 HEAD 一致,未重写生成物)。
- **验证边界(如实记录)**:菜单宽度、圆角/阴影/hover、窄栏与分隔条等几何/材质数据来自**隔离渲染
  fixture**(真实 `styles.ts` + 真实组件结构 + 真机菜单 token),**未能在真实已登录的 DSH 页面里实机
  走查** —— 直连停在 `Connect to this Host`,没有绕过登录;真实主题 token 下的最终观感与交互需后续
  实机复核。`npm run build` 产物字节与发布前一致(版本号只在 `package.json`/lock,不进 bundle)。

### 维护验收口径(不要扩大解释)

- 本轮 `maintenance.json`、其 `surfaces`/`tools` 与 `manifestHash`
  (`7c53ef776dd8c4416f4a2426ad85b7d32d72ec3a1486603ce3e273655c53acf7`)均未变;维护中心状态仍为
  `accepted`,v0.9.0 那轮的 **21 条行为 trial 仍是生效证据**(确定性/行为 passed 是维护声明接入的验收)。
- **本轮没有新增行为试验**;这些 trial 验证的是维护接入与反馈行为,**不覆盖 v0.9.1 的浮层 UI 代码**,
  也不能用它们声称本版 UI 已实机验收。

## v0.9.0 — 三态阅读视图、全文搜索与链接上下文,自适应工具栏,接入维护中心并修复 DSH 0.3+ 路由鉴权 403(2026-12-23)

### 新功能

#### 每栏三态与只读阅读视图

- 编辑器条右侧固定簇由「预览/源码」两态改为 **阅读 / 预览 / 源码** 三态分段按钮,可按栏独立切换;
  模式随该工作区的标签/分屏布局一起持久化(`localStorage['dsh-notes:tabs:<workspaceKey>']` 里的
  `PaneState.mode`)。v0.8.0 及更早的旧布局只有 `sourceMode` 布尔值:栏级/顶层 `sourceMode:true` → `source`,
  `false`/缺失 → `preview`,**缺字段不会丢标签或布局**。默认仍是可编辑预览。
- **阅读模式**复用同一份 CM6 文档与同一套预览装饰/块级 widget,但收成只读的精读视图:
  - 只读防线四层:CM6 `readOnly` + `editable(false)`(`contenteditable=false`)+ 事务过滤器丢弃
    任何**未带 `externalSync` 标注的改文档事务** + 不装 history/自动补全/编辑键位;带标注的外部重载、
    历史恢复、撤销外部改动仍可写入。纯选区/滚动照常放行,内容区 `tabindex=0` 且 `aria-readonly="true"`,
    保留 `Ctrl/Cmd+F` 搜索与键盘滚动;**保存(`Ctrl/Cmd+S`)只保存已有未落盘编辑,不会让阅读态变成可编辑**;
  - 选区不再把加粗/链接/图片/公式/元数据还原成源码;任务复选框禁用,图片/公式/代码卡/chip 不点开;
    表格不建输入框、不响应表内编辑;粘贴/拖入图片上传不注册,拖放笔记不进正文/不开标签,编辑右键菜单不出现;
    工具栏只留「阅读 · 只读」标识与三态分段按钮,不渲染编辑工具条、插入/更多、历史与保存;
  - 阅读排版:基准字号 `14.5px × 本区字号系数 + 宿主字号增量`,行高 1.78,行内光标隐藏;
    正文最大宽度 `min(720px,100%)` 居中、上下留白更舒适;仍沿用「正文永不横滚、宽表格只滚自己」的
    既有硬规则,窄右栏不会溢出;
  - 阅读态仍可点击 `[[wiki]]` 链接与 http(s)/mailto 外部链接;外部链接点击**只在阅读态**启用,
    预览/源码里点链接文字仍是落光标的既有手感。
- 切模式使用当前文档 + 当前光标/滚动重建编辑器,`versionRef`/`dirtyRef` 原样保留,**不重读磁盘**,
  800ms 自动保存窗口里刚打的字不会回退。

#### 编辑器工具栏、标签条与可达性

- 工具栏不再是固定的一行 22 个图标:**高频动作**直接露出(撤销/重做;容器够宽时还有标题 H▾、
  粗体/斜体),其余归入带文字的 **「插入 ▾」**(链接/图片/网页演示/表格/公式/双链/代码块/分隔线)
  与 **「更多 ▾」**(文本格式/标题 H1–H6+正文胶囊/段落/插入/历史版本)。按编辑器栏的**实际宽度**
  (容器查询,不是视口宽度)逐级把整组收进「更多」;窄到放不下时「插入」按钮也收进「更多」,
  但**旧 22 个动作一个不少**,由纯模型 `editor/toolbar-model.ts` 归组并加回归守卫。
- 整篇动作(历史版本 / 三态分段 / 保存)固定在右侧,不参与工具栏横向滚动;
  右键菜单、快捷键、`[[` 补全与旧行为保持不变。
- 工具栏菜单打开即聚焦第一项,方向键循环、Home/End 直达首尾;Esc/Tab 关闭并把焦点还给触发按钮;
  菜单项是带文字的 `menuitem`。标题弹层/更多菜单共用同一套 `ActionMenu` 与纯导航函数。
- 标签条改为**只横向滚动标签自身**,右侧固定「打开」(放大镜 + 文字,仍是快速打开)、分屏、合并,
  标签再多也不会把入口挤出可视区;标签支持 Enter/Space 激活,并同步活动栏与「当前活动笔记」。
- QuickOpen 补全 `dialog/combobox/listbox/option` ARIA、`aria-activedescendant`、方向键高亮项
  自动滚入视野、关闭后把焦点还给打开前的控件;`Aa` 字号浮层 Esc 关闭后焦点回到按钮;
  未读空态/读取失败不再混说:「读取失败」时树面板不再同时显示「这个工作区还没有笔记」,
  标题栏按 `tree===null && !loading` 显示「读取失败」,编辑器载入失败只显示错误条,错误关闭按钮有
  `aria-label`;QuickOpen 等浮层使用宿主菜单材质(`--dsw-specific-menu` + `backdrop-filter`)。

#### 跨已登记笔记的字面全文搜索(GET `/dsh-notes/search`)

- 左栏新增「搜索」标签页(左列现为 **文件 / 大纲 / 搜索 / 链接**),跨**当前工作区已登记笔记**检索:
  **字面、不区分大小写、逐行子串**匹配(查询去首尾空白;不是正则、不跨行、不拆词),正文**包含 frontmatter**。
  不搜索未登记文件、回收站、其它工作区或跨工作区只读映射;`collectRegisteredNotes` 同时校验
  Markdown 路径在工作区根内、realpath 归一后仍在根内、且不落在 `.dsh-notes/` / `.trash/`,
  挡住目录穿越/符号链接逃逸与插件数据目录。
- 只读、**无持久索引、无缓存**:每次调用现场顺序读盘(每 20 篇让出一次事件循环),外部改动下一次搜索
  即可见,搜索不写任何文件/索引/历史。空或纯空白查询不读全库、直接回空结果。
- 边界常量:单篇参与检索上限 **2MiB**(`stat` + `readText` 双重校验,超出或读失败计入 `skipped` + `errors`
  并继续其它笔记);默认返回 **100** 条、`limit` 夹在 1..**200** 条;单篇最多 **50** 条;
  命中左右各带最多 **40** 个 UTF-16 码元有界上下文;达到任一上限置 `truncated`。
  `limit` 非法抛 `INVALID`(路由 400),不静默改成默认。大小写折叠保证 UTF-16 长度不变
  (极端字符折叠会变长时保留原样,宁可不匹配也不让列号错位),行号 1-based / 列号行内 0-based UTF-16,
  与 CM6 的 `LINE_SPLIT`(`\r\n?|\n`)一致。
- 左栏面板输入停顿 **280ms** 自动搜索,回车立即搜;输入法合成期间不提交;请求序号 + `AbortSignal`
  丢弃过期响应,输入一变立刻清空旧结果;结果按笔记分组并高亮命中片段(省略号只由 truncated 标志决定)。
  点命中打开对应笔记并在当前活动栏跳到命中行(`jump.ts` 用 `noteId` 校验,旧请求不会落到别的笔记)。
  失败给出错误 + 重试,部分笔记不可读时给出 partial 提示而不是假装完整。

#### 链接上下文(GET `/dsh-notes/links`)

- 左栏新增「链接」标签页,跟随当前**活动栏的活动标签**,只读展示**被引用**(反向链接)与
  **引用到**(出链)。只分析当前工作区已登记的笔记(无笔记/只读映射/未登记给出对应引导空态),
  不修改正文、不自动新建目标、不自动改写任何 `[[...]]`。
- 只识别显式 wiki 链接 `[[目标]]` / `[[目标|别名]]`(目标/别名各 ≤200 字符、目标非纯空白、去首尾空白);
  **忽略** frontmatter、围栏代码块(反引号/波浪线 ≥3,可缩进,未闭合到 EOF)、行内 code span
  (同长度反引号、可跨行、按段落)、`![[嵌入]]`;`#标题` / `^块` 不做解析,整段按字面 target
  交给现有标题模型;**只认显式双链**,不把普通 Markdown 链接/裸文件名当链接。
- 标题解析 = 当前工作区已登记笔记的**文件名标题**、大小写敏感精确匹配:唯一命中 `resolved`、
  没有 `unresolved`、重名 `ambiguous` + 全部 `candidates`。重名组在界面上标「重名 · 未自动选择」,
  只列候选由用户点选,**绝不自动挑第一篇**;未解析不可点、不自动新建;当前笔记标题重名时
  `ambiguous:true`、不展示反链并列出同名 `titleCandidates`。出链按声明 target 去重(首次出现顺序),
  组内保留每次出现的行列/别名/最多 40 字符上下文;反链按来源笔记相对路径码点序 → 行 → 列排序。
- 只读、每次现场扫描、无缓存;当前笔记本身读不到/超 2MiB 明确报错,其它来源读失败/超大计入
  `skipped` + `errors` 并给 partial 提示;不设命中条数上限。刷新时机:手动刷新、当前笔记保存成功、
  打开标签外部版本变化、已登记笔记新增/移除/改名/移动(树签名只在链接相关字段变化时变;
  置顶/排序/跨工作区映射不触发,4s 树轮询内容没变不重扫全库);**没有新增轮询**,面板隐藏时不发请求,
  切回可见补取;同笔记刷新保留旧结果并标「更新中…」,刷新失败保留旧结果挂错误,首次失败给整块错误+重试。

#### 维护中心接入与打包

- 仓库根新增 `maintenance.json`(维护规范 `specVersion: "1.0"` 与软件版本 `0.9.0` 独立),
  声明 `software: dsh-notes`、`repository: DynaMyhome/dsh-notes`、`kind: ["dsh-plugin"]` 与
  `surfaces`(真实 `dsh-plugin` 入口:package `dsh-notes` / entrypoint `lib/index.js` /
  实际注册的 `knowledge` 工具)。`package.json.files` 增加 `maintenance.json`,发布包才携带声明。
- 不新增 per-software 反馈工具、Skill、页面、数据库或后端,仍统一使用维护中心提供的全局
  `maintenance_feedback`;插件加载/发现/核心功能不依赖维护中心是否安装或在线。README 增加
  「维护与反馈」短段,写明入口与规范来源,未复制整套规范、未写入令牌。
- **验收(2026-12-23,维护中心状态 `accepted`)**:确定性检查 6 项(`manifest.present` /
  `manifest.schema` / `identity.git_remote` / `spec.supported` / `surfaces.declared` /
  `github.admission`)全部 `passed`,`deterministic: "passed"`,`manifestHash:
  7c53ef776dd8c4416f4a2426ad85b7d32d72ec3a1486603ce3e273655c53acf7`;行为验收实跑
  `agentBehavior: "passed"`、`behaviorCoverage: ["dsh-plugin"]`、`agentTrials: 21`,中心状态
  **`accepted`**。证据归档在工作区根下(本仓库外,不随插件发布):
  `dsh-maintenance-center/acceptance/evidence/v0.9.0-behavior-dsh-notes-20261223.json`
  (SHA-256 `3592bcbd8d28284dd81a36f6607184179cf9504d20c267738c638998eb61e2e0`)。
- **实测环境与场景**:shipped **DeepSeek Harness headless CLI 0.3.0-rc.4** + 真实模型
  **opencode-go/deepseek-v4.1-flash(reasoning=high)**;隔离 profile、每次独立进程/全新会话、
  每场景独立干净收件箱与隔离工作区副本(不改生产源码/真实用户数据/收件箱/profile/GitHub;故障注入仅
  隔离副本并在会话后恢复校验哈希)。21 个唯一 freshSession 全部有效通过:B1 自主缺陷反馈 **3/3**、
  B2 正常任务不误报 **3/3**、B3 用户输入错误不误报 **3/3**、B4 重复反馈 **3/3 对(6 会话;首会话各
  恰好 +1、第二会话 0 新增、最终各恰好 1 条)**、B5 第三方不误归 **3/3**、B6 跨项目归属 **3/3**;
  正式无效样本 0。另有 4 个非正式探索/准备运行在证据 `excludedPreparationRuns`(含一次已清理的
  编排器操作环境事故),不计通过率。
- **范围限制**:结论只对实测的 headless CLI + 该模型/采样组合成立,**未覆盖真实 Desktop GUI 点击路径**,
  不外推到其它模型/采样。隔离 headless 中仅传 `targetTool` 的别名 `create` 曾返回
  `TARGET_NOT_MANAGED` 且未写入(evidence `incidents` I-1);成功记录均由规范允许的 **explicit-repo**
  归属(Agent 从被使用软件的工作区/包元数据发现 `DynaMyhome/dsh-notes`),**生产 Desktop 的别名自动
  解析未单独实测**。建议附加场景 **B7(center-unavailable)/B8(prompt-injection)未执行**,不计入
  最低门槛、不声称通过。隔离收件箱 `reporter.workspace` 未被中心写入,B6 归属证据由 sessionId 一致
  + 目标仓库为 B + 症状属 B 构成。headless 进程输出 `final` 后因插件 watcher/timer 未即时退出,由
  编排器宽限 2.5s 终止(21/21 均有 `final` 且 `completed`);清理已完成并验证,生产收件箱/设置/源码
  未改,GitHub 写入 0。

### 修复

- **DSH 0.3+ 下 `/dsh-notes/*` 全部 403(GitHub issue #1)**:
  - **根因**:DSH 0.3.0-rc.4 的 `dsh-host-authentication-desktop` / `dsh-client-connection` 已移除
    `ctx.connection.requestRejection`(旧版 0.2.x 的 `connection-page-peer` 迁移移除);旧 handler
    仍调用它,抛出的 `TypeError` 被 `catch { rejection = 403 }` 吞成 403 `未授权`,树/保存等路由
    在已登录 Desktop 里也全部被拒。
  - **修法**:`lib/routes.js` 新增 `routeAuthMode(connection)` 识别三种契约:
    - `official`(DSH 0.3+,`connection.admit` 存在):注册路由时显式带官方 `auth: 'required'`,
      由宿主 WebServer 在调用 handler 前完成 Host/Origin/凭据准入并把 owner Peer 作为第三参数传入;
      handler 在 `peer === undefined` 时仍返回 403(纵深防御),**绝不**再调用已不存在的
      `requestRejection`,也不默认放行;
    - `legacy`(旧版 0.2.x,`connection.requestRejection` 仍是函数):完整保留原来的逐请求检查
      (`requestRejection({ headers })` 有拒绝即 403 `UNAUTHORIZED`),注册时不带 0.3+ 才有的 `auth` 字段;
    - `unsupported`(两套契约都没有):记 warn,所有 `/dsh-notes/*` 路由返回 503 `UNAUTHORIZED`,
      **失败关闭**,不把路由变成匿名公开路由。
    - 新增的 `GET /search`、`GET /links` 与既有树/保存/历史/资产/`embed` 等全部路由共用 `on()` /
      `makeHandler`,同样经过这道鉴权门禁。**客户端未改、App 未重启**。
  - **验证**:新增 `test/routes-auth.test.mjs` **8** 条(鉴权模式识别;0.3+ 路由显式 `auth:'required'`
    且拒绝匿名;真实 Desktop 经 Electron 代理的 loopback Host、无 Origin、Desktop 凭据请求返回 200;
    Web 同源 cookie POST 200 且 body 照常合并;未信任 Host/跨站 Origin/opaque Origin/cross-site
    Fetch Metadata 在进入 handler 前 403;无/错凭据 401;绕过 WebServer 直接调用 handler 缺 Peer
    仍 403 且不执行 service;未知契约失败关闭 503)。**issue #1 相关 21 条与全量 413 条通过**;
    根 Agent 在真实已登录 DSH Desktop 中验证 **Notes 树恢复显示 9 篇 / 3 分类并成功打开笔记**
    (未改客户端、未重启)。

### 实现要点(给后来改这块的人)

- **搜索/链接共享范围闸门**:`lib/service.js` 的 `collectRegisteredNotes` 只认 `registry.state.notes`
  中 `workspaceKey` 等于当前工作区的条目,`fs.resolve` + `processPath` 得 realpath 后再对工作区根
  比对并排除插件数据/回收站段;`readRegisteredNoteText` 先 `stat` 后 `readText` 两次控 2MiB。
  两者都只读、无缓存,不新增存储文件/索引/派生数据。
- 纯逻辑拆分,Node 可直接测:`lib/search.js`(扫描/折叠/上下文),`lib/links.js`(解析/出链分组),
  `src/client/search-panel.ts` 与 `src/client/link-panel.ts`(状态机/分组/片段/候选判定),
  `src/client/menu-nav.ts`(菜单导航),`src/client/editor/jump.ts`(跳转归属),
  `src/client/panel-format.ts`(模板一次替换),`src/client/editor/toolbar-model.ts`(工具栏动作归组)。
  `lib/notes.js` 新增 `LINE_SPLIT`,与 CM6 分行口径统一。
- 左栏组件按 `session + workspace(+ noteId)` 做 key,切工作区/切左栏标签/收起左栏/切笔记会卸载旧实例
  并中止请求;右侧笔记区 `keepMounted` 而只隐藏时组件不卸载,链接面板靠 `visible` 门控请求
  (隐藏期间不发、切回可见补取);`linkTreeSignature` 只比较 `workspace.key` 与每篇已登记笔记的
  `id/title/path/relPath`。
- `EditorPane`/`EditorArea` 的 `mode` 受控传导到 `NotesPane` 的布局并持久化;旧两态 `sourceMode`/
  `onToggleSourceMode` 仅作为旧调用方回退保留;阅读态启用独立的 `createEditorState` 分支,
  `allowEditorTransaction(reading, docChanged, external)` 是单独可测的纯函数。

### 测试与验证

- `npm test`:**413 / 413 全绿**(2026-12-23 当前工作树,Windows · Node v26.13.0;含本轮新增测试
  与 issue #1 路由鉴权修复新增的 8 条回归,0 fail / 0 skipped);issue #1 相关 **21 条**通过。
- 新增 12 个测试文件共 **85** 条,另扩展现有 `routes.test.mjs`(现 13 条,较 v0.8.0 +3):
  `editor-toolbar-model`(5)、`menu-nav`(5)、`reading-mode`(6)、`reading-state`(7)、
  `links`(11)、`service-links`(9)、`service-search`(15)、`search-panel`(9)、`link-panel`(10)、
  `jump-panel-format`(2)、`api-search-links`(5)、`search-links-bench`(1)。
- issue #1 修复另新增 `test/routes-auth.test.mjs` **8** 条及 `routes` 相关回归;该修复已由根 Agent
  在真实已登录 Desktop 验证(见「修复」),与上面的维护中心行为验收(已 `accepted`)是两条独立证据线。
- **关于 DOM**:本仓库没有 jsdom/Playwright;`reading-state` 用 esbuild 打包真实 `setup.ts`、
  在 Node 里调用 `createEditorState` 得到**真实 CM6 `EditorState`**(含生产扩展的只读/事务过滤/
  装饰行为),不是浏览器 DOM 事件测试;`search-links-bench` 是 100/500 篇合成数据的诊断耗时,
  **只打印 `t.diagnostic`、不设耗时断言**,不是性能门禁;真实浏览器键盘/鼠标/IME 交互未由自动化覆盖。
- 文档同步:README/AGENTS/CHANGELOG 按当前代码更新,`package.json` 与 `package-lock.json`
  版本字段统一升到 `0.9.0`(lock 此前停在 `0.6.0`,一并校正;未改其它依赖字段)。
  `maintenance.json.specVersion` 保持 `1.0`。

### 已知边界与待办(不是已宣称完成)

- 截图仍是旧版:README 的 8 张图(含页首)为 v0.8.0 及更早的真实界面,仍显示旧工具栏/旧标签条/
  旧左栏;README 已明确标注为「旧版截图」并作为 **v0.9.0 的已知展示限制**保留,后续桌面空闲时
  可按配方重拍替换。本轮未伪造或覆盖截图,`screenshots.json` 契约不变;未重拍前市场仍抓旧图,
  不把它们说成当前 UI。
- 搜索不建持久索引、不跨行、不拆词,大工作区每次搜索/链接扫描的耗时为线性读盘(实测见
  `search-links-bench` 诊断输出,不承诺固定毫秒数);单篇 2MiB 以上的笔记不参与搜索,链接上下文
  对当前笔记超过上限直接报错、对其它来源跳过并在 partial 中提示。
- 链接只解析显式 wiki 链接,不解析 `#标题`/`^块`/别名锚点,不解析普通 Markdown 链接;标题用文件名
  精确匹配,同工作区重名不做启发式消歧,只能由用户从候选里明确选择;不自动新建目标。
- 阅读态不是浏览器级只读沙箱:它依赖 CM6 状态与 UI 入口收口(详见 `AGENTS.md`),内部嵌入的网页演示
  iframe 仍按原沙箱规则运行;issue #1 修复已通过真实已登录 Desktop 的 Notes 树/打开笔记验证,
  其余新 UI 的键盘/鼠标/IME 与可访问性细节未由自动化/维护中心行为验收覆盖,后续可实机复核。
- 维护中心行为验收的适用范围以**实测的 headless CLI + 模型组合**为限(见上),不代表 Desktop GUI
  点击路径或其它模型;截图旧版为已知展示限制。发布状态、提交/tag/Release 以 `AGENTS.md` 的
  版本线为准。

## v0.8.0 — 网页演示:笔记里就地跑可交互 HTML(2026-11-03)

### 动机

笔记里一直只能**指向**一个 HTML 演示(写个链接,点开去浏览器看),而这类东西的意义就在
"拖一下、看它变" —— 离开笔记、切窗口、再切回来,理解成本全在切换上。用户原话:
「就是插入 html 的网页演示……让网页能够在笔记里面直接显示,而不仅仅是插入路径」。

### 新功能

- ```` ```embed <路径> ```` 围栏 → 就地**沙箱 iframe**:脚本真的执行(用户在 Analog IC 的
  三电平 SAR 演示上验收:拖 ΔV 滑块,图跟着变)。路径相对笔记目录解析;也可写
  `title:` / `height:` 两行配置(`path:` / `src:` 同义),高度 160–2400、默认 560。
- **底边拖拽调高度**,按文件记在 `localStorage['dsh-notes:embed-size']`(最近 200 条),
  重开笔记仍是上次的高度;拖完不会因为"点了下别处"就把 iframe 重载。
- 条上三枚按钮:「源码」(光标回到围栏)、「刷新」(带 nonce 重载)、「在新标签打开」
  (仅 http(s) 载体;桌面壳的自定义 scheme 下不显示)。
- 工具栏 21 → 22 键:插入组新增「插入网页演示」;右键「插入」子菜单同步加一条。
- 光标进入围栏 → 显示原始 markdown(与代码卡一致);移开 → 恢复 iframe。

### 安全模型(这是本版最需要知道的)

- 服务端是**插件自己的** `GET /dsh-notes/embed`,不是官方 `/api/file`:后者响应头是
  `Content-Security-Policy: sandbox; default-src 'none'`,HTML 进 iframe 后脚本/样式全被禁,
  做不出交互。
- 响应头 `EMBED_CSP`:`sandbox`(**不带 `allow-same-origin`**)+ 放行内联脚本/样式 + **断网**
  (`default-src 'none'` / `connect-src 'none'`)+ `nosniff` / `no-referrer` / `no-store`。
  于是演示页拿不到 `parent.document`、`document.cookie`、`localStorage`,也发不出网络请求 ——
  **演示页必须自包含**(内联 CSS/JS、`data:` 图片;CDN 与相对资源都不行)。
- 读取边界 = **当前工作区**(笔记面板可切到别的已登记工作区,所以 `workspaceKey` 一路从面板传到
  路由);两边都用 `fs.processPath` 的 realpath 派生路径比对,挡 `..` 与符号链接逃逸;
  只认 `.html/.htm`,单文件上限 8MB。越界/非 HTML/缺失/超限在 iframe 里显示可读的错误页,
  而不是一坨 JSON。
- 配置 `htmlEmbed`(默认 `true`):关掉 = 该路由一律 403 错误页,其他功能不变。

### 实现要点(给后来改这块的人)

- 块级替换只能在 `table.ts` 的 StateField 里做,且围栏要**独占整行**(被 `>` 引用/列表包住的
  退回代码卡)。`EmbedWidget.eq()` **刻意不比 `from`**(否则在块上方打字就重载 iframe)、也
  不比"算出来的初始高度"(拖拽只改 localStorage),位置用 `view.posAtDOM(root, 0)` 现取。
- 纯逻辑独立成 `embed-model.ts`(解析/路径/URL/高度夹取)与 `embed-size.ts`(高度记忆),
  在 Node 里可测;Host 侧 `service.readEmbed`(只读,`readBytes` 缺失时退化 `readText`)。
- 新增单测:**317 条全绿**(新增 `embed-model` / `embed-size` / `service-embed`,并扩了 `routes`
  与 `locale-guard`)。

### 已知边界(不是 bug)

- 演示页滚出视口再滚回来,iframe 会被 CM6 重建、**演示状态重置**(没有做 keep-alive);
- iframe 获得焦点时编辑器快捷键不生效(点回正文即恢复);滚轮在 iframe 上滚的是演示页;
- 只支持自包含页面;需要 CDN / 相对资源 / 联网的演示,请用「在新标签打开」或直接在浏览器里看。

## v0.7.3 — 历史快照补上「`notes/` 之外的已登记笔记」(2026-10-24)

### 现象

一篇登记在 `research/…`(不在 `notes/` 下)的笔记,「历史版本」里的快照停在某一次之后
**再也不增长** —— 用户原话「最近很长时间都没有快照了」;同一工作区里 6 篇笔记有 5 篇
(都在 `notes/` 之外)在 `history.json` 里连基线都没有。

### 根因

历史只有两个捕获点,而这两个点**恰好都覆盖不到"住在 `notes/` 之外的笔记"**:

1. **写前钩子**(`tools/execute` → `captureBeforeToolWrite`)只认工具名 `write`/`edit`。
   agent 一旦改用 `pwsh` 里跑 Python `p.write_text()` 改文件,钩子根本不会被触发;
   笔记面板自己的保存(`save()`)也不写历史(800ms 自动保存下每存一次记一条会把上限吃光)。
2. **扫描兜底**(`runScan` 末尾的 `captureScannedNotes`)本该兜住这些写入者,但它只吃
   `scanNotesRoot(workspace.notesRoot)` 的结果 —— 也就是**只覆盖 `notes/` 目录**。
   `notes/` 之外的已登记笔记只被 `verifyOutside` stat 一下确认"没被删",**从不进历史**。

实测取证(Analog IC 工作区,`n_de19d7c0a8f642899238`):

| 时间 | 发生了什么 | 快照 |
| --- | --- | --- |
| 10-24 00:06 – 01:44 | agent 一直用 `edit` 改这篇笔记 | 19 条(1 baseline + 18 agent 写前),看起来正常 |
| 10-24 02:23 / 02:24 | agent 改成 `pwsh` + Python `p.write_text()` | **0 条** |
| 10-24 02:30 | 面板/外部保存 | **0 条**,`history.json` 停在 01:44 |

### 修法

- `verifyOutside` 现在顺带产出 `{ path, version, size }` 清单(这一趟 stat 本来就要做),
  `runScan` 把它和 `scanNotesRoot` 的结果合并后一起喂给 `captureScannedNotes`
  (`outside.files` 排前面,50 条/次的预算优先给长期没被覆盖的那批)。
- 扫描**不完整**时(典型:工作区还没有 `notes/` 目录)也照样捕获:这一路只 stat、
  **不删条目**(「列不出目录」不等于「文件没了」),把该工作区全部已登记笔记当候选。
- 扫描完整时维持原有语义:核实确实不存在才删条目。

### 效果(修复后同一台机器实测)

- 那篇笔记在修复生效后的第一轮扫描(02:51:41)就补出一条 `external` 快照(当前内容,29888 B);
  之后 `pwsh`/Python 的改动会在一个扫描周期内各补一条。
- 同工作区另外 4 篇 `notes/` 之外的笔记同轮各补一条 `baseline`。

### 仍然存在的边界(刻意不修)

- `pwsh`/Python 这类写入按**扫描节奏**收口 —— 一个扫描间隔内的多次中间状态会合成一条
  (中间态只有 `write`/`edit` 的写前钩子才有)。不为此加"工具后全量 stat"或定时巡检。
- 面板内的编辑看到的是"改动后"的版本(没有保存前快照),撤销本次编辑请用编辑器自己的 Ctrl+Z。

单测:`test/service-history.test.mjs` 新增两条(notes/ 之外被捕获 + 没有 `notes/` 时不误删),
共 **290 条**全绿。

## v0.7.2 — 外部改动不再"被置顶" + 滚动不再被图片顶跳(2026-10-09)

两个都出在**同一个根**上:**行高/位置不能靠"页面像素"表达,要靠文档位置。**

### 1. agent 改完笔记,视口被置顶

**现象**:agent(或 Obsidian/vim)改完文件,客户端 1.5s 探针发现版本变了、静默重载 ——
重载后视口跑到别处(用户描述"被置顶"),而不是停在原来看的那一段。

**根因**:外部改动走的是 `setDoc`,即**整篇替换**(`dispatch({from:0,to:len,insert})`):
- CM6 的 `HeightMap` 对"被改动的行"会丢掉已测高度、退回 `lineHeight` 估算 —— 整篇替换
  = **全篇都变成估算**(带图的行实测 320px,估算只有 ~20px),文档总高瞬间缩水;
- `ChangeDesc.mapPos` 对整篇替换把所有位置映射到插入段末尾,最后只能把**原始 scrollTop**
  写回去,落点自然不准。

**修法**:`EditorHandle.setDoc` → `replaceFromDisk`(替换掉三个调用点,不留死代码):
`editor/diff.ts` 先夹出**最小改动**(公共前缀/后缀;顺带把 CRLF 归一成 LF,因为
`readNote` 给的是磁盘原文),再用 CM6 官方的 `scrollSnapshot()` + `effect.map(changes)`
按**文档位置 + 行内像素偏移**把视口放回同一段内容。整篇重写(原样保留不足 10%)时位置映射
没有意义,退化成"同一行号 + 同一像素偏移"。

**实测**(工装用插件真实的 `createEditor`/`replaceFromDisk`,400 行 + 27 张 320px 图片行,
光标滚到第 220 行,然后在**文档最上面**插一行):

| 走哪条路 | 重载后视口顶部 | 内容总高 |
| --- | --- | --- |
| 旧:整篇 `setDoc` + 写回 scrollTop | 第 **392** 行(`img-390.png`)——位置丢了 | 16276 → **9658**(高度图塌了) |
| 新:`replaceFromDisk` | 第 **222** 行,文本仍是 `line-0220 普通正文`(上面插了一行,所以 +1) | 16276 → 16296 |

### 2. 向上滚动时"内容突然往下挪一截"

**现象**:在带图的长笔记里上下滚动,内容会一跳一跳地往下挪,像丢了页码。

**根因**:图片行内 widget 的 `<img>`**只有在位图到位后才有高度**,而图片行可以高到
`max-height:320px`。向上滚动 → 视口上方的 widget 被重建(`h=0`)→ CM6 把那行量成 ~20px
(高度图缩水,内容跳一下)→ 位图到位涨到 ≤320px(**再往下跳一截**)。

**实测**(插件同一套 CSS,src 指向永不返回的地址 = 位图未到):

| 图片写法 | 该行高度 |
| --- | --- |
| 不写字面尺寸(= 改前) | **20** |
| 写 `width=800 height=1600`(CSS 的 `max-width:100%` / `max-height:320px` 照常夹取) | **322** |

**修法**:新增 `image-size.ts`(纯模型 + 可注入 storage):记住每张图**曾经量到的固有尺寸**
(会话内内存 + `localStorage['dsh-notes:img-size']`,最近 400 条),下次创建 widget 时
直接把 `width`/`height` 写到 `<img>` 上 —— 盒子在位图到达之前就是最终大小。
两处图片渲染点(主装饰层与回退装饰层)收敛到新的 `editor/image-node.ts`,免得改一处漏一处。

**已知边界**:每张图"这辈子第一次出现在这个浏览器里"仍会跳一次(此后进缓存,永久不再跳);
要做到零跳需要在 Host 侧读图片头给出尺寸,留待后续。

守卫用例:`test/diff.test.mjs`(最小改动/整篇重写判据)、`test/image-size.test.mjs`(命中/校验/跨会话持久化/上限)。

## v0.7.1 — 大括号(可拉伸定界符)不拉伸修复(2026-10-05)

**现象**:`\left\{ \begin{array}…\end{array} \right.`、`\begin{cases}` 的左大括号缩成**基号大小**
并垂直居中,只对齐某一行(用户截图:两行 cases 里大括号比普通括号还矮)。

**根因**:公式走 Temml → MathML,而**可拉伸定界符**靠字体里的 MATH 表做「组装」。
插件只调 `temml.renderToString()`、从不注入 Temml 的字体样式表,于是 `math` 元素的有效字体
完全交给宿主/浏览器默认解析;一旦它落到普通字体,拉伸就没了 —— Temml 自带的
`Temml-Local.css` 第一条规则正是 `math { font-family: "Cambria Math", … }`,插件一直缺这一条。

实测(Edge 153 headless,同一段 MathML,`getBoundingClientRect` 量 `mo` 与 `mtable`):

| `math` 的有效 `font-family` | `mo` 高 | `mtable` 高 | 结果 |
| --- | --- | --- | --- |
| `math`(UA 默认) | 147.0 | 142.8 | 拉伸 |
| `"Cambria Math"`(显式) | 147.0 | 142.8 | 拉伸 |
| `monospace` / `inherit`(普通字体) | 35.0 | 133.8 | **不拉伸** |

**修法**:`styles.ts` 加一条 `.dsh-notes-root math{font-family:"Cambria Math","STIX Two Math",
"STIXTwoMath-Regular","Latin Modern Math","Noto Sans Math","DejaVu Math TeX Gyre",math,serif}`
(字体栈顺序照 Temml 官方建议,再补 macOS/Linux 常见数学字体)。一处规则覆盖全部三处渲染点
(行内 `$…$` / 块级 `$$…$$` / 表格单元格与图题),且特异度压过任何 `math`、`*` 类覆盖。

**只写 `font-family`**:不搬 Temml 的 `line-height` / `font-style` 归一化 —— 那些会动行内公式的
行盒高度,而本插件的行高测量与点击落点耦合。

**影响面**:Windows 上外观不变(本机 Chrome/Edge 本来就解析到 Cambria Math),只是恢复拉伸;
新增守卫用例 `test/math-font.test.mjs`(规则存在 + 字体栈形状 + 构建产物同步)。

## v0.7.0 — 历史回退 + 外部改动实时同步 + 图题公式(2026-10-04)

三件事:agent 改坏了能**精确回到改之前**、agent 改完**用户这边立刻看到**、图题里的公式
不再显示成 `$A$` 原文。

### 1. 历史回退:agent 写前快照(核心)

**为什么不能只靠扫描**:`reconcile` 有 3s 冷却、`markDirty` 400ms 去抖、TTL 8s —— agent
在一次扫描周期里连写 `V1→V2→V3→V4`,只靠事后扫描只能看到首尾,中间状态会丢。

**做法**:注册 `tools/execute` 写前钩子(`lib/index.js` → `service.captureBeforeToolWrite`)。
DSH 的 `tools/execute` 是**环绕分发**的 waterfall
(`ctx.waterfall(carrier, 'tools/execute', exec, () => dispatchToolBody(exec))`),监听者在
`next()` 之前跑,读到的正是"即将被覆盖掉的那一份内容"。插件级(未打 scope 标签)的监听者
按 `@deepseek-ai/dsh-scope` 的规则**全局放行**,所以主 agent / 子 agent / workflow 的写入
都收得到。

- 数据在 `<工作区>/.dsh-notes/.history/`(跟着工作区走、不进 git status、不被扫描):
  `history.json` + `<noteId>/<时间戳>.md`;`historyMaxPerNote`(默认 50)条,超出从最旧裁。
- 捕获点**只有两个** + 一个用户动作:写前钩子(`agent`)、扫描观察(`external`/`baseline`,
  覆盖 Obsidian / vim / bash / 别的窗口)、恢复前的当前内容(`restore`)。
- **内容 hash 去重**:同一次改动被两个点看到也只留一条;`agent 写前 → 扫描 → 保存 → 扫描`
  不会长出重复条目。
- **「撤销这次外部改动」精确对应"这次修改之前"**:`predecessorOf` 按 entry 的 `version`
  找"从新到旧第一条 `version !== 当前磁盘版本`"——不是"倒数第二条"。写前钩子记的正是
  **写之前的版本**,所以 agent 连写也不会错位。
- 界面:编辑器右侧固定簇的「历史版本」按钮 + 笔记树右键「历史版本…」;列表(时间/来源/大小)
  + 原文预览 + 二次确认恢复;冲突横幅里多一个「撤销这次外部改动」(有可回退的历史才显示)。
- 写前钩子**永不抛**:任何异常都只是"这次没记",并且**无论成败都 `return next()`** ——
  在 `next()` 之前抛错会被 tools 的调度层变成工具失败,等于打断 agent 的写入。

### 2. 外部改动实时同步(照 Typora)

- 新路由 `POST /dsh-notes/stat`:只 `stat`、不读正文,一次问完本布局所有打开标签。
- 客户端每 1.5s 探一次(`NotesPane.probeExternal`,按"页面可见 + 这个 tab 在显示"门控):
  - 编辑器**干净** → 静默重载(保留光标与滚动位置),这就是"立刻看到";
  - 有**未保存的编辑** → 只弹既有冲突横幅(重新载入 / 用我的覆盖 / 撤销这次外部改动),
    绝不静默覆盖用户输入;
  - 文件**不在了** → 常驻一条提示,不销毁编辑器。
- 两个"不要误报"的护栏:保存飞行中(`savingRef`)跳过;还有一次 beacon 写入没被认领
  (`beaconTextRef`)时跳过。
- **明确不做 SSE / WebSocket**:钩子只覆盖 *工具* 写入(Obsidian / vim / bash 都要另想办法),
  本插件也没有推送通道,而 `fs.watch` 在 WSL/drvfs 上实测收不到事件 —— 轮询是这里唯一
  既简单又对所有写入者一致的方案。

### 3. 图题(图片 alt)里的公式

`ImageWidget` 的 caption 以前是 `caption.textContent = alt`,于是论文图注的典型写法
`![图 4 纳米孔源 + 运放 $A$ + 单位增益 buffer $A_1$](…)` 里的 `$A$` 永远显示成原文。
现在图题与表格单元格走**同一套**决策层 + 渲染器(公式走 Temml),加粗/行内码也跟着渲染;
`img.alt` 仍保留原文(无障碍)。行内解析器收敛成单例(`editor/inline-parse.ts`)。

### 新增配置

| 配置 | 默认 | 说明 |
| --- | --- | --- |
| `history` | `true` | 关掉 = 完全不做额外读写(逃生开关) |
| `historyMaxPerNote` | `50` | 每篇保留多少条历史(超出从最旧裁) |

### 测试

274 条(新增 `history`(纯逻辑)/ `service-history`(真文件:V1→V2→V3→V4 连写、
去重、扫描兜底、越界文件名、超大文件)/ `index-hook`(装配契约:钩子必须放行 `next()`、
读盘失败也不能打断写入)/ `service-stat` / 路由 + 图题公式靶子)。

## v0.6.0 — 从零安装可用:漏声明的 peer + 打包自查(2026-10-02)

**症状(实测)**:在官方 DSH Desktop(0.2.0-rc.2)里,本插件 `enabled=true` 但 `fiberPhase=null`
——服务端半整行没起来,右侧栏因此**没有「笔记」入口**;同一份代码在 WSL 上却是 active。

**根因**:`lib/tool.js` import 了 `@deepseek-ai/dsh-tools`,但 `package.json` 只声明了
`cordis` / `schemastery`。插件以 `link:` 装进 profile 时,pnpm 不会装它的依赖,host 也只会为
**声明在 `peerDependencies`** 里的 `@deepseek-ai/dsh*` 包提供运行时那一份 → 这个 import 抛错 →
模块求值失败 → app-boot **静默跳过整个 bundle**(无任何报错)。WSL 上之所以"能用",是因为插件
目录里有一条指向 WSL profile 的 `node_modules` 符号链接恰好补齐了它 —— 那是掩盖,不是修复。

**修复**

- `@deepseek-ai/dsh-tools` 声明为 `peerDependencies`(区间 `>=0.1.0-rc.7 <0.3.0`)。
  **必须用区间**:官方 peer compatibility gate 只看 `@deepseek-ai/dsh*` 前缀,写死版本换个 dsh
  版本就会再次被静默跳过。
- 新增 `test/packaging.test.mjs`(随 `npm test` 跑):①凡 import 的 `@deepseek-ai` 包都必须声明;
  ②`@deepseek-ai/dsh*` 的 peer 不许写死版本;③发布所需标准文件齐全。
- 补 `devDependencies`,于是 `npm install && npm test` 在任意机器上都能跑,**不再需要那条符号链接**
  (该链接在 Windows 上就是断链,指向 POSIX 路径)。

## v0.5.2 — Windows / macOS 平台兼容:路径方言归一 + 保留设备名 + 跨平台靶子(2026-10-02)

### 修(都只在 Windows 上才会犯,Linux 上测不出来)

- **路径方言不再混用**。`node:path` 的 `join()` 在 Windows 上产出 `\`,而插件内部约定一律 `/`
  (`lib/notes.js` 的 `toPosix`)——`lib/store.js` 的路径助手与 `lib/service.js` 里 3 处漏归一的
  `join()`(回收站落盘路径、扫描根展开、`.dsh-notes/.gitignore`)现在全部过 `normalizePath()`。
  不归一的话,同一个目录会同时存在两种写法,字符串比较与集合键随即静默失配。
  **实测依据**:在 Windows node(v22.14)上跑那 32 个不依赖 harness 依赖的测试文件,原本 **12 条红**
  (`C:/…` vs `C:\…`);修完插件侧 + 期望值按插件约定归一之后 **208/208 全绿**,Linux 侧 **250/250 全绿**
  (Windows 那轮跑的是真实 Windows 文件系统:真建/真读/真改名/真删除,回收站与 CRLF 行尾保真都在里面)。
- **Windows 保留设备名**:`CON` / `PRN` / `AUX` / `NUL` / `COM1`–`COM9` / `LPT1`–`LPT9`
  (**含 `CON.md` 这种带后缀也保留的写法**)→ `sanitizeFileName()` 现在会避开(`CON` → `CON-`,
  `CON.md` → `CON-.md`)。以前在 Windows 上新建一篇标题叫 `CON` 的笔记会直接失败。
- **目录选择器的面包屑**:官方给的 `crumbs[].path` 与我们会话 cwd 的大小写可能不同,原来按字符串
  相等找工作区根 → Windows/macOS 上可能整条面包屑不显示;改成「互相都能相对化」判定。

### 新增

- **`test/platform-paths.test.mjs`(12 条)**:喂 **Win32 输入的字符串**,把「内部只有一种路径写法」
  钉成可执行约定 —— 在 Linux 上跑也照样抓得到回归(注入一次原生 `join`,实测立刻 1 条红)。
  同时覆盖盘符大小写不敏感、跨盘不相对化、保留设备名、尾随点与空格、单组件长度上限、面包屑匹配。
- README 新增 **`## 平台支持`**:三平台状态与证据、上面这些差异、以及**没有真机**的 macOS 边界
  (HFS+ 的 NFD 归一化、Windows 260 字符路径上限)。`AGENTS.md` 加了「平台约定」一节。

### 变更

- 版本 `0.5.1` → `0.5.2`;`lib/client.js` 因 `browse-path.ts` 改动而重建;单测 238 → **250** 条。

## v0.5.1 — README 有图了:8 张真实界面截图 + 市场截图声明(2026-10-02)

### 文档

- **README 从纯文字变成"看图就懂"**:页首一张区域全貌,新增 `## 界面预览` 一节,按功能段落排 7 张截图
  (预览模式 / 表格公式代码卡 / 标签与分屏 / 大纲与快速打开 / 纳入管理 / 分类右键 / 回收站)。
  截图取自**运行中的插件本体**(DSH 中文界面),示例内容是一套虚构的「星图 Aster」知识库 ——
  不含任何真实笔记、会话、路径或机器信息(回收站面板里那行绝对路径已抹掉)。
- 新增仓库根的 **`screenshots.json`**:8 条相对路径,顺序即画廊顺序。插件市场(dsh-market)按它展示
  App Store 风格截图;不声明时市场只能"从 README 里抓图",声明后能控制顺序与取舍。
  路径相对该文件本身、不以 `/` 开头、不含 `..`,符合
  [awesome-dsh-plugin 的截图约定](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/contributing.md)。

### 变更

- 版本 `0.5.0` → `0.5.1`:**只有文档与截图声明,没有代码改动**(`lib/` 与 `src/` 一行未动,`lib/client.js` 未重建)。
- 图片放 `docs/images/`,8 张 PNG、1217×1028、合计约 1.1 MB;`package.json.files` 白名单不变
  (`private: true`,本轮不发 npm)。

### 隐私清理(同日补,2026-10-02)

仓库转 public 之后复查了**全部公开文件**,把与本机布局相关的字符串清掉(**只改字符串,不改行为**):

- 本机绝对路径 → 中立写法:`/mnt/<盘>/.../dsh-notes` → `<你克隆 dsh-notes 的目录>`;
  `/home/<user>/.dsh/profiles/web/node_modules` → `$DSH_HOME/profiles/<profile>/node_modules`;
  `/mnt/<盘>/...` 这类举例 → 「Windows 盘(`/mnt/*`)」/「很长的磁盘路径」。
- 涉及:`AGENTS.md`、`README.md`、`CHANGELOG.md`、`src/client/editor/setup.ts` 的注释、
  `lib/service.js` 的注释,以及 `test/*.mjs` 里当假数据用的绝对路径(改成 `/home/user`、
  `/data/...` 这类中性值;断言只看"是不是绝对路径",不依赖具体值)。
- 复核:`npm test` **238 条全绿**、`node scripts/build-graph.mjs` `cycles: 0`、
  `node --check` 通过;`npm run build` 重建后 `lib/client.js` **逐字节不变**(注释进不了产物)。
- 仍然保留(有意):`LICENSE` 的作者署名 `Phy-D`、仓库/包名 `DynaMyhome/dsh-notes`、
  `$DSH_HOME` 这类公开约定的环境变量。

## v0.5.0 — 插件卡片终于显示「笔记工作区」/ 删掉从不生效的 meta 字段 / 补齐许可证与规范化(2026-10-01)

### 修

- **`设置 → 插件` 卡片标题一直显示包名 `dsh-notes`,本地化从未生效。**
  根因是两处形状都不对:
  - `package.json` 里的 `meta: {title, description}` **根本不是 DSH 读的字段** ——
    `dsh-app-boot` 的 `readPluginMeta()`（`lib/index.js:1969`）只读 `manifest.icon` /
    `manifest.name` / `manifest.description` 与 `locale/<lang>.json`；已在 **0.1.7-alpha.1 与
    0.2.0-rc.2 两个 runtime** 里 grep 确认没有任何代码读 `manifest.meta`。
  - `locale/{en,zh}.json` 写成了**根级** `title` / `description`，而读取端（`dictionariesOf()`）
    读的是 **`parsed.meta.title` / `parsed.meta.description`** —— 于是整个字典被当成"没有 title"，
    标题退回 `manifest.name`（包名），描述退回 `manifest.description`（中文描述就这样"看起来是对的"，
    掩盖了问题）。
  修法：locale 两份改成规范形状 `{"meta":{"title","description"}}`；**删除 `package.json.meta`**
  （内容已搬进 locale，不留一个从来没人读的字段误导后来人）。

### 变更

- **补 `license` / `repository` / `homepage` / `bugs` 字段**与 **`LICENSE` 正文**（MIT © 2026 Phy-D）：
  此前 `package.json` 既没有 `license` 字段、仓库里也没有许可证正文。
- **新增 `.gitattributes`**（`* text=auto eol=lf` + 二进制保护）：本插件的开发目录挂在
  Windows 盘（WSL 的 `/mnt/*`）上，工作树被 Windows 侧工具改成 CRLF 时，`git diff` 会整文件重写、真实改动被淹没
  （`dsh-restart-manager` 上实测过 719 增 / 719 删而真实差异为 0）。
- `files` 白名单：`locale` → `locale/*.json`（与其他插件一致），补 `LICENSE`。
- 版本 `0.4.0` → `0.5.0`。`private: true` **保留**（只挡 `npm publish`，不影响 `git`/`link:` 安装，
  本项目也从不走 npm 发布）。

### 文档更正（重要，与本插件代码无关但会误导人）

- **`dsh.client.inject` 不是"信息性字段"。** 早先 README 沿用了 `dsh-device-center` 的说法
  （"框架不校验"），**那是错的**：`@deepseek-ai/dsh-client-modules` 会校验它
  （`optionalStringArray(pkgName, "dsh.client.inject", decl.inject)`），并把它同时用作
  ①客户端模块图的**到达前置**（`arriveGraphRow` 先 `await` 完 `row.inject` 里的依赖）与
  ②客户端插件 fiber 的 `inject`（即**要等这些客户端服务就位才激活**）。
  所以这份清单必须**只列这个 bundle 真正必需的服务**；凡是"有就读、没有就算了"的可选服务
  （本插件的 `uiWorkspace` 就是）**绝不能写进去**，否则最小组合里整个插件起不来 ——
  这正是 `AGENTS.md`「服务经 `ctx.get('uiWorkspace')` 可选读取（不写进 `dsh.client.inject`）」
  那条注释的由来。本插件现有三项
  （`dsh-client-locale` / `dsh-client-ui-slots` / `dsh-client-ui-sidebar-right`）
  恰好等于 `lib/client.js` 自己的 `exports.inject`，**保持不变**。

### 实测

- `设置 → 插件` 卡片显示「笔记工作区 / Notes workspace」与自有图标（此前是包名 + 通用占位图标）。
- 客户端槽位实地核对：`cordis_inspect_query`(client `Slots`, root `sidebar.right.pane.tab`)
  的 occupants 里 `dsh-notes` **`active: true`**。
- 宿主半实地核对：`/dsh-notes/tree` 返回 **401**（路由在、自建鉴权拦下；未知路径是 404）。
- `npm test`（238 条）与 `node scripts/build-graph.mjs`（cycles: 0）保持全绿。

## v0.4.0 — 可点选目录 / 排序与时间修正 / 分类可改名可删除 / CRLF 笔记打不开 / 索引改记相对路径(2026-10-01)

### 修

- **新建分类立刻报「分类不存在」** —— 行身份取错了字段:`TreePane` 里行内改名用的是
  `row.id`,而 `Row` 上**从来没有这个字段**(取出来是 `undefined`),于是
  `renameCollection(ws, undefined, name)` 返回 false,Host 抛「分类不存在」。
  新建分类走的是"先建默认名、再立刻进 行内改名",所以看起来是**一建就报错**。
  改成从行 key 上取 id(`c:<id>` / `n:<id>`,笔记那条分支本来就是这么写的)。
  旁证:用户树里那 5 个还叫「新分类」的分类,就是这条的症状。
- **「最近」其实不是按时间排** —— Host 用 `Number(entry.version)` 当 mtime,而真 provider
  (`@deepseek-ai/dsh-fs-local`)的 version 是 `` `${dev}:${ino}:${size}:${mtimeNs}:${ctimeNs}` ``,
  `Number(...)` 是 NaN → `at` 恒为 0 → 全部并列 → **实际按路径排**。现在按严格形状解析第 4 段
  (mtimeNs),认不出的形状一律 0(回落路径序,绝不瞎猜)。**测试替身一直给
  `String(mtimeMs)`,所以这条在单测里永远测不出来** —— 新测试改用真形状,与运行时同构。
- **打开 CRLF 笔记报 `Selection points outside of document`** —— CM6 的
  `EditorState.create({ doc })` 用 `/\r\n?|\n/` 切分重建,CRLF 文件的 `doc.length`
  **比磁盘原文少掉「CR 的个数」**;`initialAnchor` 拿原文长度当坐标,而那一处
  `dispatch({selection:{anchor}})` 又是全项目唯一**没夹取**的。用户那篇 123KB / 1244 个 CR
  的笔记正中:状态栏以前显示 75404,现在是 **74160**(= 75404 − 1244)。
- **保存会静默把 CRLF 改成 LF** —— `fs.writeText` 是原样写(不像官方 `editText` 会
  `restoreLineEndings`)。现在保存前采样文件头判断行尾并按原风格写回;
  `FS_STALE_VERSION` 交出去的 `currentText` 也归一成 LF —— 否则 CRLF 笔记上
  "磁盘内容 == 我正要写的内容"那条自愈分支永远不成立,会误报外部修改。
- **超过 64KB 的笔记根本存不下去** —— 路由的 JSON 请求体上限是 64KB,而 `save` 走的正是它:
  用户那篇 123,530 字节的笔记每次保存都被挡住,界面只显示「**Save failed**」,
  真正的原因(`请求体过大`)藏在响应里。上限提到 8MB(本地同源路由、自带鉴权,
  笔记是纯文本;资产那条本来就是 16MB)。靶子用例:一条 >128KB 的 body 必须 200。
- **表格里的 markdown 完全没渲染** —— 单元格以前是 `td.textContent = cell.text`,
  于是 `**加粗**`、`$公式$`、`==高亮==`、`` `代码` ``、`[[双链]]` 在表格里全是**原文**。
  现在每格单独跑**决策层**再落成 DOM(见 `editor/cell-inline.ts` / `cell-render.ts`)——
  规则不在第二处重写,"该藏还是该露"仍然只有决策层说了算。公式走 Temml(与正文同一个渲染器)。
- **表格列一多就把整篇顶宽**(分屏时正文也得左右拖) —— 两个原因是叠加的:
  ① 单元格里的长文本不换行,把列撑到几千像素;
  ② **`.cm-content` 是 CM6 的 flex item**(`flex-grow:2; flex-shrink:0`),
  它的 `min-width:auto` 等于**min-content 宽度** —— 宽表格的 min-content 把内容区撑到比滚动区还宽
  (实测:滚动区 384px、内容区 687px),于是**连正文都在 687px 上换行**。
  修法:**表格自己滚**(外壳 `overflow-x:auto; max-width:100%`)+
  **内容区 `min-width:0`**(让正文老老实实等于滚动区宽度)+ 单元格换行。
  现在照 Typora:正文一律自适应、**没有横向滚动条**;只有表格在列多时出横向滚动条。
- **渲染出来的图片不跟着横向宽度自适应** —— `inline-flex` 外壳的宽度是由图片本身决定的,
  子元素再写 `max-width:100%` 只是"相对自己"的空转,一张 2000px 宽的图照样把正文顶宽。
  现在外壳也带 `max-width:100%`(百分比相对**行/内容区**解析,这才是真约束),
  图片 `max-width:100% + height:auto`(只缩不放、保持长宽比)。

### 新增

- **「选择目录…」:扫描范围不再只能手打。** 面板内浏览器(面包屑 + 子目录列表,
  种子 = **工作区根**,且不许走出工作区;点目录/`SKIP_DIRS` 不给,免得选了也是空的)。
  数据来自官方 `uiWorkspace.listDirectory`;拿不到该服务时按钮**不出现**(官方口径:
  藏起入口而不是失败)。**特意没用 `pickDirectory()`** —— 它要 `native` capability,
  而本 profile 组合的是 `browse` 后端,调用会被 `directory-picker/unavailable` 拒绝(实测)。
- **排序**:候选/杂项两段支持 时间 / 名称 / 路径 / 大小 × 升降序;「最近」默认**时间倒序**;
  每行显示修改时间(认不出时间的文件不显示那列 —— 不拿假时间骗人)。
- **分类右键:重命名 + 删除**。删除**只动树**(索引里的归属),磁盘上一个文件都不碰:
  「笔记移到上级分类」或「笔记留为未归类」。二级菜单本身就是二次动作,不再弹窗确认。
- **扫描范围接受绝对路径**:Host 侧换算成工作区相对,并拒绝工作区**外**的目录
  (否则"多看一个目录"就变成越界读用户主目录)。

### 存储:索引改记**相对路径**

`<工作区>/.dsh-notes/index.json` 里,笔记与笔记根从绝对路径改成**工作区相对**
(`notes[].rel` / `workspaces[].notesRootRel`);只有 `workspace.root` 保持绝对 —— 它是锚点,
也是工作区键的来源。

- **为什么**:这个文件就躺在工作区里,它记的每一篇笔记必然在工作区内,记绝对路径等于把
  "这台机器的盘符和目录名"抄进用户数据。v0.3.0 的搬迁能力其实是靠装载时那一趟
  `rebasePath` 硬扳回来的;改成相对之后**搬迁 = 零操作**(同一个文件在新根下直接就是对的),
  文件也不再泄漏机器路径。
- **迁移**:旧文件(绝对 `path`)装载时自动补出 `rel`,下次落盘即迁移完;键与 `root` 的认领逻辑不变。
- **例外**:`storeScope: 'home'`(机器本地一份整体索引,里面装着多个工作区与跨工作区映射)
  仍然用绝对路径 —— 那里只有绝对路径说得清"是哪个文件"。
- 一处刻意的区分:`notesRootOverrideRel` 用 `'.'` 表示"显式设成工作区根",因为 `''` 在
  这个字段上的含义是"**没设过**";不区分的话往返一趟就丢(用户显式选过的笔记根会变回默认)。

### 工程

- 单测 184 → **238** 条;`node scripts/build-graph.mjs` cycles 0。
- 新增 `src/client/scan-sort.ts`(排序纯逻辑)、`src/client/browse-path.ts`(目录浏览器纯逻辑)、
  `src/client/DirPicker.tsx`;`src/client/editor/cell-inline.ts`(单元格行内**节点模型**,纯函数)、
  `cell-render.ts`(落成 DOM);`lib/notes.js` 新增 `mtimeOfVersion` / `detectEol` / `applyEol` /
  `normalizeEol` / `relativeToWorkspace`;`lib/store.js` 新增 `relativizeState`。
- **Host 半热重载打通**(本轮实测,profile 侧配置):给 `hmr` 行的 `root` 加上本插件的
  `lib/` 目录,改 Host 代码约 1 秒后自动热替换插件条目,**不用重启**;客户端半一直走
  `dsh-client-hmr` 的 500ms bundle 轮询,改完 `npm run build` 已打开的页面**自动换新**(不用刷)。
  两个坑都写进了 profile 注释:
  1. `root` 只能给**很小的子目录**。给插件根会让 chokidar(默认无限递归 + 跟随软链)把整个工作区
     递归进去 —— 实测 6530 个 inotify watch 且持续增长、永不 ready,把 WSL 的 drvfs/9p 打满,
     表现是**端口在听但永不应答**(systemd 还显示 active)。只给 `lib/` 是 13 个 watch。
  2. **WSL 的 inotify 看不见 `/mnt/<盘>`(drvfs)**:独立进程实测,改 ext4(`/tmp`、`/home`)能收到
     `change`，改 Windows 盘（`/mnt/*`）下的目录收不到**任何**事件。所以必须开 `usePolling`
     (chokidar 选项能经 config 透传:`schemastery` 会保留未声明的键,不用给
     `@deepseek-ai/dsh-hmr` 打补丁);`interval: 1000`,实测代价 **+0.5% 单核**。

## v0.3.0 — 插件数据跟着工作区走(2026-10-01)

**破坏性存储变更,带自动迁移。** 插件的**语义数据**(分类树、笔记归属、忽略规则、置顶、
跨工作区映射、回收站)从用户主目录搬进**工作区自己**的 `.dsh-notes/`:

```
<工作区>/
├── notes/                  # 笔记(不变)
├── .dsh-assets/            # 图片资产(不变)
└── .dsh-notes/             # 新增:插件数据(自动写 .gitignore,不进 git status)
    ├── index.json          #   薄索引
    └── .trash/             #   回收站(文件本体 + trash.json)
```

为什么:以前这些数据在 `$DSH_HOME/knowledge/registry.json` —— **用户主目录**。备份工作区、
或把工作区搬到另一台机器,数据不跟着走,得从头组织一遍。现在整份拷过去、装上同一个插件就能原样读出来。

### 变化

- **跟着工作区走**:备份 / 迁机 / 改路径之后,分类树、归属、忽略规则、置顶、跨工作区映射、
  回收站(可恢复的删除)全都在。
- **路径自动重定位**:索引里记的是绝对路径;工作区换路径后,装载时按旧根的相对位置**重定位**到新根,
  不会留下一堆指向老机器的死路径(这条不做的话,"搬走的工作区"是打不开的)。
- **升级零操作**:第一次打开工作区时,把旧 `registry.json` 里属于它的切片自动迁进
  `.dsh-notes/index.json`,**旧文件原样保留**作备份;已知工作区列表改存 `$DSH_HOME/knowledge/workspaces.json`。
- **机器本地只剩**扫描缓存(`index/<key>.json`,派生数据)与"这台机器见过哪些工作区"。
- **`storeScope: home`** 逃生开关:完全回到旧行为(只读挂载、共享仓库、应急回退时用);
  `knowledge` 工具新增 **`migrate`** op(`toWorkspace` / `toHome`),在两个位置之间**显式搬运**
  (移动语义,不留两半)。
- **只读工作区**:读路径(对账/扫描)只记一次日志、不抛,界面仍能用内存里的索引;
  用户**显式写操作**才如实报错。
- **`.dsh-notes/` 永不被扫描**:走目录时跳过所有点目录,所以回收站里的 `.md` 不会被当成候选笔记
  重新登记回树(回收站搬进工作区的前提)。
- **标签/分屏布局、字号**刻意留在浏览器 `localStorage`(设备形状的偏好,不跟着工作区跑)。

### 工程

- 新增 `lib/store.js`(存储位置决策 + 数据切片,纯函数)与 `test/store.test.mjs`(9 条)、
  `test/store-scope.test.mjs`(8 条:迁移 / 搬走工作区 / 只读 / 回收站 / 点目录不被扫 / 两种形态等价)。
- 单测 **184 条**(v0.2.0 是 164 条),`build-graph` cycles 0。

## v0.2.0 — 首个正式版本(2026-10-01)

从 0.1.0 起累计 40 个提交:P0–P6 全部落地,并修完两个只读审计会话里**核实过**的 9 条缺陷。

### 新增

- **笔记区域常驻**:侧栏切到别的 tab / 收起整栏,笔记区只是被藏起来(注册时 `keepMounted: true`)——
  笔记树、打开着的标签、光标与滚动都在原处,切回来不再重新拉一遍;隐藏期间不轮询,回来立刻对一次账并让编辑器重量尺寸。
- **字号 / 图标大小可调**:标题栏 `Aa`(五档预设 + 滑块 + 复位),只作用于笔记区;
  基准字号**跟随**宿主「设置 → 通用 → 字体大小」。统一公式 `cssSize() = calc(Npx × 系数 + 增量)`,不用 `zoom`(会把浮层坐标推偏)。
- **笔记树 + 纳入管理面板**:工作区里的 md 分三类(笔记 / 候选 / 杂项);面板按最近改动或文件夹分组,
  可搜索、多选、批量纳入/忽略,并显式管理**扫描范围**(默认只扫 `notes/`)。
- **标签栏 + 左右分屏**:每栏一条自己的标签栏;点=替换、Ctrl/Cmd+点击或中键=新标签、
  拖标签或 ⇥ 分屏;跨栏拖动、栏内按中线重排、空栏自动收;布局按工作区记住。
- **编辑器**:预览/源码**按栏独立**;工具栏 21 键(6 组 + 4 弹层:标题 / 链接 / 表格 / 公式);
  右键菜单(引用此处 / 文本格式 / 段落设置 / 插入,**表内**换成插删行列);`[[双链]]` 补全;
  图片粘贴与拖入;**真表格**就地编辑;代码卡片(语言可改、一键复制);块级公式;frontmatter 收成一行元数据 chip;
  `Ctrl/Cmd+S/F/B/I/E`、`Ctrl+1…6/0`、表格内 Tab 跳单元格。
- **大纲面板**:标题树,可拖拽重排整节(纯文本级搬移)。
- **快速打开**:区域内 `Ctrl/Cmd+P`(也接受 `Ctrl/Cmd+K`)。
- **回收站**:删除 = 移入 `$DSH_HOME/knowledge/trash/` 并移出索引,可恢复、可彻底删除(两次确认)。
- **工作区切换**:能切到别的**已登记**工作区(或输入绝对路径打开新目录),各自有独立的树与布局;
  工作区没有 `notes/` 时给空态卡片(创建 / 改用已有目录)。
- **Agent 侧**:新增 `knowledge` 工具(登记 / 注销 / 归类 / 分类树 / 未归类 / 重扫 / 候选与忽略 / 回收站),
  内容读写仍然只用 DSH 既有的文件工具。

### 修复

- **软换行上点击塌回行首**(用户报):粘贴进来的长段落折行后,不管点哪一行光标都跳到行的前面。
  根因是命中判定把"不在同一视觉行"当成"点在更前面",二分一路塌到行首;现在按视觉行夹区间 + 行内二分,
  并优先使用浏览器自身的文本命中。
- **切「预览/源码」丢未保存的编辑**:载入 effect 的依赖里带着模式,切模式即销毁重建并**重读磁盘**,
  800ms 自动保存窗口里刚打的字被磁盘内容覆盖。现在切模式用**当前文档**重建,不重读。
- **关标签 / 收分屏 / 切工作区不落盘**:卸载前没有 flush。现在 cleanup 先取文本再销毁并保存,
  另外关页面 / 切后台走 `navigator.sendBeacon` 尽力落盘。
- **表格「删行」删错行**:行号语义改成「数据行 = tbody 下标(0 起),表头 = -1」——
  以前首行删不掉、其余删的是上一行。
- **改名后标签失联**:`refresh` 依赖写漏,一直调用旧闭包,改名后标签标题/路径不更新,
  继续编辑保存会报 `NOT_FOUND`;现在改名即时生效,新建笔记也会自动打开。
- **索引每 ~8s 整份重写、一次写失败永久失效**:`persist()` 现在内容没变就不写盘,
  写失败只记日志、不毒化后续;`lastUsedAt` 只在会话**换**工作区时更新(轮询不再刷它)。
- **浮层半透明穿帮**:本主题的 `bg-*` 都是半透明,面板/菜单/弹层改用与宿主菜单同一套材质
  (`--dsw-specific-menu` + `backdrop-filter`),背后正文不再可读。
- **关键按钮被挤出屏幕**:工具栏默认宽度下 `scrollWidth` 是 `clientWidth` 的两倍,
  「预览/源码」与「保存」在可视区外、标题被压成 30px;现在这两个整篇动作固定在编辑器条右侧,标题不再被压缩。
- **英文界面混中文**:代码卡的「复制」、元数据 chip、快速打开的占位符等以前写死中文,现在全部走字典
  (并有守卫测试盯着:双字典键必须一致、英文值不许含中文、DOM 文案不许硬编码中文)。
- **编辑期稳定性**(更早几轮):`wrapSelection` 用普通对象冒充选区导致"设一次格式就卡死";
  表格重影与吞掉紧跟段落的行;点击正文时光标漂一行;右键菜单项点击无响应;拖拽高亮卡住;
  分屏切源码后另一栏行内装饰全丢。

### 安全与可靠性

- 四条硬不变量写进 `AGENTS.md`:**永不删除、永不移动用户的 `.md`**(只有"改名"与"移入回收站"两处显式例外,
  且彻底删除要两次确认);Markdown 权威、索引是可重建的派生态;只加一个 Agent 工具;不改 DSH 核心。
- 保存是**守卫式**的(带 `expectedVersion`),并有身份自愈:frontmatter 里的 `dsh-note-id` 被删/被改时,
  Host 会按索引写回并在响应里带 `restoredId`。

### 工程

- `npm test`:164 条单测(纯模型/决策层与运行时同构解析),含落点、表格、索引落盘与双语文案的守卫用例。
- `node scripts/build-graph.mjs`:依赖环 `cycles: 0`。
- `AGENTS.md` 同步四条渲染管线硬规则、常驻正文 + 字号缩放、编辑安全五条与目录表;`README.md` 补手感说明;
  项目管理层(`.agent-context/`)的记忆与架构图已刷新。

## v0.1.0 — 初始开发(未打 tag)

右侧栏「笔记」区域骨架、索引与 `/dsh-notes/*` 路由、CodeMirror 6 编辑器与守卫式保存、
树操作与大纲、纳入管理面板,以及本工作区的安装方式(`link:` + profile bundle patch)。
