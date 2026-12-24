# dsh-notes — 项目规则(agent 必读)

DSH 的**笔记工作区**插件:右侧栏一个独立「笔记」区域(内部 = 可收起的笔记树「文件 / 大纲 / 搜索 / 链接」+ Markdown 编辑器,每栏可切**阅读 / 预览 / 源码**三态)。
笔记就是**普通 `.md` 文件**;索引只是一层**薄映射**。

## 四条硬不变量(改动前先读)

1. **永不删除、永不移动用户的 `.md`。** 插件只做三种写入:保存笔记内容(守卫式,带
   `expectedVersion`)、新建笔记文件、写资产文件。文件级删除/移动/改名仍归文件树与
   Agent 的通用文件工具。UI 里的「移除」= 只删索引条目。
   **插件自己的数据**(薄索引 / 回收站 / 历史快照)只写在 `<工作区>/.dsh-notes/` 里
   —— 那是插件数据目录(点开头、两个 walker 都跳过),不是用户的 `.md`。
   **两处例外,都只在用户显式动作下发生**(代码里都有注释):
   - **改名**:右键「重命名」/ 新建后行内改名 → 同目录 `rename`,目标已存在则拒绝(绝不覆盖);
   - **删除 = 移入回收站**:右键「Delete (move to trash)」→ 文件挪到
     `<工作区>/.dsh-notes/.trash/`(**点目录**,重扫捞不回来)+ 索引移除,**可恢复**;
     真正的 `unlink` 只发生在「彻底删除 / 清空回收站」,且要点两次确认;
     恢复时原位置被占用则拒绝,绝不覆盖。
2. **Markdown 是权威,索引是可重建的派生态。** 语义索引在
   **`<工作区>/.dsh-notes/index.json`**(跟着工作区走);机器本地只剩派生缓存与"见过哪些工作区"。
   笔记身份靠 frontmatter 里的 `dsh-note-id`,索引丢了用 `rescan` 恢复。索引**绝不**反向复活已删除的文件;
   回收站是独立一层(`.dsh-notes/.trash/trash.json`),不参与对账。
3. **只有一套内容工具。** 读/写/改/搜继续用 `read` / `write` / `edit` / `glob` / `grep` / `bash`;
   本插件只额外提供 `knowledge` 工具(登记/注销/归类/分类树/未归类/重扫)。不许再长一套 note CRUD。
4. **不改 DSH 核心。** 只用官方扩展点:`ctx.sidebarRightTabs` / `ctx.slots`(`sidebar.right.pane.tab`)、
   `webServer.register`(路由准入/鉴权;DSH 0.3+ 官方 `auth:'required'`,旧版 0.2.x 保留 `requestRejection`)、
   `fs`(守卫式写入)、`workspaceFiles`(只读 Remote)。权威接口面以
   `cordis_inspect_list` / `cordis_inspect_query` 与已安装包的 `lib/types/*.d.ts` 为准。

### 平台约定(改路径 / 文件名之前先读)

**内部只有一种路径写法:一律 `/` 分隔**(`lib/notes.js` 的 `toPosix` / `normalizePath`)。
`node:path` 的 `join()` 在 Windows 上产出 `\`,所以 `store.js` / `service.js` 里**每个** `join()`
的结果都要 `normalizePath()` 包一层 —— 少一处,同一个目录就会同时存在两种写法,
字符串比较与集合键静默失配。**Linux 上测不出来**(那边 join 本来就是 `/`),2026-10-02 在
Windows node 上实测:这类问题一次红 12 条。宿主 `fs` 与 Win32 API 都接受 `/`,
所以归一之后不需要在调用前换回 `\`。

文件名侧同理:`sanitizeFileName()` 已经处理 Windows 保留设备名(含 `CON.md`)、尾随点/空格、
非法字符与长度上限。三平台的差异、已验证的证据、以及**没有真机**的 macOS 边界见 README 的
「平台支持」一节;靶子在 `test/platform-paths.test.mjs`(喂 Win32 输入,所以在 Linux 上也照红)。

## 数据放在哪(改存储前先读)

**语义数据跟着工作区走;机器本地只留派生缓存与"见过哪些工作区"。** 这是本插件的存储契约:
用户备份工作区、或把整份工作区搬到另一台机器/另一个路径,装上同一个插件就能原样读出来。

| 数据 | 位置 | 性质 |
| --- | --- | --- |
| 笔记身份 | `<root>/notes/*.md` 的 frontmatter `dsh-note-id` | 权威 |
| 图片资产 | `<root>/.dsh-assets/<noteId>/` | 工作区数据 |
| **薄索引**(分类树 / 归属 / 忽略 / 置顶 / 最近 / `refs` / 扫描范围 / 笔记根覆盖) | **`<root>/.dsh-notes/index.json`** | 可重建(rescan),但**人工组织只在这里** |
| **回收站**(文件本体 + `trash.json`) | **`<root>/.dsh-notes/.trash/`** | 工作区数据 |
| **历史快照**(`history.json` + `<noteId>/<时间戳>.md`) | **`<root>/.dsh-notes/.history/`** | 工作区数据(有界:默认每篇 50 条,超出从最旧裁) |
| 自忽略文件 | `<root>/.dsh-notes/.gitignore`(内容 `*`) | 让插件数据不进用户的 `git status` |
| 扫描缓存 `relPath → {v,s,id}` | `$DSH_HOME/knowledge/index/<workspaceKey>.json` | 派生数据(删了只影响扫描速度) |
| 已知工作区根表 | `$DSH_HOME/knowledge/workspaces.json` | 机器状态(切换器列表 + `lastUsedAt`) |
| 标签/分屏布局、每栏三态模式、字号 | 浏览器 `localStorage`(布局在 `dsh-notes:tabs:<workspaceKey>`) | **设备本地**(刻意不跟着工作区走) |

几条不变量:

- **工作区键是派生的,不是数据**:`workspaceKey = sha1(规范化 root)[:12]`。文件里存了也不可信 ——
  装载时按**当前 root** 重算(见 `store.js` 的 `adoptWorkspaceKey`)。
- **索引里记的是相对路径,只有 `root` 是绝对的**(v0.4.0 起)。这个文件就躺在工作区里,
  它记的每一篇笔记必然在工作区内,所以 `notes[].rel` / `workspaces[].notesRootRel` 用**工作区相对**
  记法,装载时按当前根展开(见 `store.js` 的 `relativizeState` / `toAbsolute`)。
  于是"搬走工作区"是**零操作**;`root` 留着是因为它既是锚点、又是键的来源。
  旧格式(绝对 `path`)装载时自动补出 `rel`,下次落盘即迁移完。写在边界上的一句总结:
  **内存里一律绝对,落盘一律相对**,转换只发生在 `registryFor`(读)与 `persist`(写)两个点。
  唯一的例外是 `storeScope: 'home'`(机器本地一份整体索引,装着多个工作区与跨工作区映射,
  只有绝对路径说得清"是哪个文件"),它保持旧行为。
- **点目录天然安全**:两处走目录都 `entry.name.startsWith('.') → continue`,所以
  `.dsh-notes/`(含 `.trash/` 里的 `.md`)永远不会被当成候选笔记重新登记回树。
- **升级是懒迁移**:`<root>/.dsh-notes/index.json` 不存在而旧的 `$DSH_HOME/knowledge/registry.json`
  里有这个工作区的切片 → 自动迁进来,**旧文件原样保留**(备份)。`storeScope: 'home'` 是逃生开关
  (完全旧行为);`knowledge` 工具的 `migrate` op 是**显式**双向搬运(移动语义)。
- **只读工作区**:读路径(`persistSafe`)只记一次日志、不抛 —— 界面仍能用内存里的索引;
  用户**显式写操作**才如实报错。
- **笔记根覆盖的 `''` 与 `'.'` 含义不同**(踩过一次):`notesRootOverrideRel` 是**可选**字段,
  `''`(= 字段缺席)表示"没设过",所以"用户显式把笔记根设成工作区根本身"必须记成 `'.'`;
  不区分的话往返一趟就丢(会静默退回默认 `notesDir`)。`notesRootRel` 恒有意义,`''` 就是根。

## 时间与行尾(改这两处前先读)

这两个都是"官方接口面不提供,只能自己想办法"的地方,各有一次实测踩坑。

### 「最近」的修改时间从哪来

- 官方 `fs` **不暴露 mtime**:`FsDirEntry` 只有不透明的 `version`/`size`,`FsInfo` /
  `WorkspaceFileStat` 同样。目录列举也不给时间。
- 本机 provider(`@deepseek-ai/dsh-fs-local`)的 `versionOf()` 是
  `` `${dev}:${ino}:${size}:${mtimeNs}:${ctimeNs}` ``(**第 4 段就是 mtime**)。
- 所以 `lib/notes.js` 的 `mtimeOfVersion(version)` 做**严格形状校验**:5 段全数字 → 第 4 段纳秒换毫秒;
  单段纯数字 → 按毫秒(部分替身/provider 这么给);**其它形状一律 0**,调用方回落成路径序。
- 旧代码写的是 `Number(entry.version) || 0` —— 在真 token 上恒为 NaN→0,于是"最近"悄悄退化成
  按路径排;**而单测的假 provider 一直用 `String(info.mtimeMs)`,所以永远测不出来**。
  新测试(`test/service-scan-time.test.mjs`)故意用**真形状**,与运行时同构。
- ⚠️ **升级 DSH 或换 fs provider 之后要复核这条**:token 形状一变,时间就全变 0(排序退回路径序,
  界面上是"时间列不显示"),不会报错。

### 行尾必须保住

- 编辑器(CM6)里的文本**恒为 LF**:`EditorState.create({ doc })` 用 `/\r\n?|\n/` 切分重建。
- `fs.readText` 给的是**磁盘原文**(CRLF 原样),`fs.writeText` 也是**原样写** —— 与官方
  `editText` 不同,后者会 `restoreLineEndings`。
- 所以 `service.save()` 写盘前必须 `applyEol(payload, await this.eolOf(target))`(采样文件头,
  规则与 fs-local 的 `detectLineEndings` 一致:前 4096 字节里 CRLF 占多数 → CRLF)。
  不做的话,随手保存一篇 CRLF 笔记就把整份文件的行尾改写了(实测那篇 123KB 里有 1244 个 CR)。
- 同理,`FS_STALE_VERSION` 抛出去的 `currentText` **必须归一成 LF**:客户端那条
  "磁盘内容 == 我正要写的内容 → 自愈"的分支拿它和编辑器文本(恒 LF)比相等,不归一就永远不相等,
  于是 CRLF 笔记上误报"文件已被外部修改"。
- **打开笔记的坐标也必须按 CM6 的切分规则算**:`initialAnchor` 用 `LINE_SPLIT`(`/\r\n?|\n/`)
  而不是 `'\n'`,否则 CRLF 文件算出来的锚点比 `doc.length` 大 → CM6 抛
  `Selection points outside of document`(硬抛,编辑器整个带崩)。
  除此之外 `EditorPane` 里那处 `dispatch({selection})` 还额外 `Math.min(anchor, doc.length)` 夹一次
  —— 项目里其它每个 dispatch 都有同样的夹取,别再漏。

## 工作区 md 的三类模型(改动前先读)

工作区里的 md 分三类(见 `service.classify`):

| 类 | 含义 | 界面 |
| --- | --- | --- |
| **笔记** | 已纳入索引(有 `dsh-note-id`) | 笔记树 |
| **候选** | 未纳入、也还没标记 | 「纳入管理」面板(最近 / 按文件夹) |
| **杂项** | 未纳入、被显式标为忽略 | 面板「已忽略」段,可放回候选 |

- **扫描范围**(`workspace.scanRoots`,默认只有 `notesDir`):实测本机一次 `fs.listDir`
  约 **330ms**(WSL + /mnt/<盘> drvfs + 沙箱 provider),1268 个目录 ≈ 7 分钟 —— 所以
  **默认只扫 notes/**,要看别处必须在面板里加根(或 Agent 用 `knowledge ignore/include` 点名)。
- 一趟走不完会把**队列前沿**留在内存(`walkStates`),下次调用接着走;界面按块拉取并显示进度。
- **只有整趟走完且没被截断**才做"文件没了"的对账 —— 截断时绝不误删条目。
- 增量索引(扫描缓存)在 `$DSH_HOME/knowledge/index/<workspaceKey>.json`(`relPath → {v,s,id}`):
  版本/大小没变就不读文件;变了才用 `fs.readByteRange` 读前 4KB 解 id。它是**派生数据**,
  所以留在机器本地、不跟着工作区走(否则每次都往用户仓库里写几十 KB)。
- 「忽略」只动映射,永不删文件;已登记的文件被删 → 走目录时按 id 找不到 → 条目一起消失。

## 渲染管线与热路径(最容易踩坑,改动前先读)

编辑器是 CodeMirror 6。渲染分三层,分层理由全是 CM6 的硬约束,不是审美:

| 层 | 文件 | 职责与约束 |
| --- | --- | --- |
| **决策层(纯函数)** | `lib/markdown-render.js` + `lib/markdown-syntax.js` | 输入「语法树 + 文本 + 选区 + knownTitles」,输出装饰**描述**(`line`/`hide`/`mark`/`widget`)。"该藏还是该露"的规则**只在这里**;`==高亮==`、`[[双链]]`、`$…$`、`$$…$$` 在 syntax 文件里注册成 lezer 真节点(不用正则二次扫描) |
| **行内层(ViewPlugin)** | `src/client/editor/decorate.ts` | 把描述翻译成 CM6 装饰。插件层**不能跨行替换**,所以这里只做行级/行内;出错由 `safeBuild` 兜底(退回旧构建器 → 空集),绝不让装饰层带崩编辑器 |
| **块级层(StateField)** | `src/client/editor/table.ts` | 跨行替换**只能**由 StateField 提供:元数据 chip、真 `<table>` widget(单元格就地编辑、表内右键插删行列)、代码卡、块级公式、**网页演示 iframe**。它在**每次文档/选区变更**都重建 → 构建有 try/catch(`safeTableDecorations`),且按**每个编辑器**的 `sourceMode` / `readOnly`(阅读态)决定加不加装饰与 widget 能不能展开/编辑 |
| **装配** | `src/client/editor/setup.ts` | `createEditor()` 组装主题/键位/输入规则/点击命中/工具栏命令;`livePreview(documentPath, getKnownTitles, sourceMode, expandTitle, readOnly)` 与 `tableBlocks(sourceMode, strings, getKnownTitles, embed, readOnly)` 在这里挂上去(widget 文案经 `strings`、演示上下文经 `embed`、阅读态经 `readOnly` 一路传到 `table.ts`)。**两栏分屏时三者都必须按编辑器取模式**,读模块级单例会让"另一栏切源码 → 这栏装饰全丢" |

**四条硬规则(都是踩过的坑,动热路径前先读):**

1. **CM6 选区必须用 `EditorSelection.range(...)`。** 传 `{ anchor, head }` 普通对象会被
   `state.changeByRange` **原样**塞进 `state.selection`;下一次需要映射选区的事务(打字、粘贴、
   `setDoc`)就在 `EditorSelection.map` 里抛 `TypeError: r.map is not a function`,CM6 的输入
   处理还会先读 `sel.from` 在 `doc.lineAt` 上抛错 → **编辑器卡死,只能打开别的笔记再点回来**
   (重建 EditorState 才恢复)。纯逻辑在 `src/client/editor/selection.ts`,靶子在
   `test/selection.test.mjs`(含一条反向锁:用普通对象冒充必须抛错)。
2. **lezer 在本环境 `SyntaxNode.children` 恒为 `null`。** 遍历子节点只能用 `firstChild` /
   `nextSibling`;项目里有现成的 `childrenOf()`(见 `lib/markdown-render.js`)。
3. **`@lezer/markdown` 的 `Table` 节点会把"紧跟表格的非空行"也算成 `TableRow`。** 块级侧要
   `clampTableRange` 夹到"最后一个含 `|` 的行"(否则那行被整块 replace 隐藏);决策层同样夹取,
   并对**夹取点之后**的子节点继续 `walk`(否则那些行永远拿不到行内装饰 —— 用户实测:表格下
   紧跟的 `[[链接]]` 一直显示原文)。
4. **单测必须与运行时同构。** 解析器要用
   `markdownLanguage.parser.configure(markdownSyntaxConfig())`;裸 `markdownLanguage.parser`
   没有自定义行内语法,`[[x]]` 会被解析成普通 `Link`,靶子用例永远是红的。

### 网页演示(`embed` 围栏 → 沙箱 iframe;改这块前先读)

v0.8.0 起,` ```embed <路径> ` 围栏在**块级层**(`table.ts`)被拦成 iframe。五条约定:

1. **只在 StateField 里做块级替换**,且围栏必须**独占整行**(`first.from === node.from &&
   last.to === node.to`);被 `>` 引用或列表包住的围栏退回代码卡 —— 强行跨行替换会打散
   引用竖条 / 列表缩进。围栏也可以写成"info 只写 `embed`、路径放正文首行"。
2. **`EmbedWidget.eq()` 刻意不比 `from`。** 比了的话,在块上方打字 → 装饰重建 → 判定不相等 →
   iframe 重载,演示里拖好的滑块/动画全丢。位置在点击那一刻用 `view.posAtDOM(root, 0)` 现取
   (构造时记的 `from` 会过期)。`eq()` 也**不比"算出来的初始高度"**,只比围栏里**显式写的**
   `height:` —— 拖拽只改 localStorage,比初始高度会让"拖完点一下别处"就重载一次。
3. **服务端只能是 `/dsh-notes/embed`,不能换成官方 `/api/file`。** 后者的响应头是
   `Content-Security-Policy: sandbox; default-src 'none'`,HTML 进 iframe 后脚本/样式全被禁。
   插件路由自己发 `EMBED_CSP`:`sandbox`(不带 `allow-same-origin`)+ 放行内联脚本/样式 + **断网**
   (`connect-src 'none'`、`default-src 'none'`);演示页必须自包含(相对 CSS/JS、CDN 都不行)。
4. **边界是工作区,不是会话 cwd。** 笔记面板可切到已登记的其他工作区,所以 `workspaceKey`
   必须从 `NotesPane` → `EditorArea` → `EditorPane` → `createEditor` 一路传下去;服务端用
   `fs.processPath` 的 realpath 派生路径对工作区根做 `isInsidePath`(挡 `..` 与符号链接逃逸),
   只认 `.html/.htm`,上限 8MB。`readBytes` **不在 `FileSystem` 基类的抽象面**里 → 没有它时
   退化成 `readText`(演示页是文本),别让一个可选方法把整个功能弄没。
5. **演示页是不透明源**:`parent.document` / `document.cookie` / `localStorage` / 同源 `fetch`
   全部不可用。沙箱里 iframe 会吃掉鼠标与键盘事件(拖高要铺全屏遮罩,快捷键点回正文才恢复)。

纯逻辑在 `src/client/editor/embed-model.ts`(解析/路径/URL/高度夹取)与 `embed-size.ts`(高度记忆),
靶子:`test/embed-model.test.mjs` / `test/embed-size.test.mjs`;Host 侧 `service.readEmbed` +
`GET /dsh-notes/embed`,靶子:`test/service-embed.test.mjs` / `test/routes.test.mjs`。

### 公式字体:必须由 CSS 显式指定(改公式渲染前先读)

`math` 元素**必须**由 `styles.ts` 里的 `.dsh-notes-root math{font-family:…}` 显式指定数学字体。
Temml 只输出 MathML,而**可拉伸定界符**(`\left\{` / `\begin{cases}` 的大括号、`\left(` …)靠字体里的
**MATH 表**做「组装」;`math` 的有效字体一旦落到普通字体,大括号就缩成**基号大小**并垂直居中、
只对齐某一行(2026-10-05 用户实测:两行 cases 里大括号比普通括号还矮)。Temml 自带的
`Temml-Local.css` 第一条规则就是这件事 —— 插件一直没引它,等于把数学字体全交给宿主默认解析。

实测(Edge 153 headless,同一段 MathML,量 `mo` 与 `mtable` 高度):

| `math` 的有效 `font-family` | `mo` | `mtable` | 结果 |
| --- | --- | --- | --- |
| `math`(UA 默认) | 147.0 | 142.8 | 拉伸 |
| `"Cambria Math"`(显式) | 147.0 | 142.8 | 拉伸 |
| `monospace` / `inherit`(普通字体) | 35.0 | 133.8 | **不拉伸** |

- 字体栈照 Temml 官方建议起头(`"Cambria Math"` 在 Windows 上必有、且带 MATH 表),再补
  macOS/Linux 常见数学字体,`math` 泛型与 `serif` 只作兜底;**顺序不能反** —— 列表取第一个可用的。
- **只写 `font-family`**:别顺手搬 Temml 的 `line-height` / `font-style` 归一化,那会动行内公式的
  行盒高度,而本插件的行高测量与点击落点耦合(见下面「点击落点」)。
- 一处规则覆盖全部三处渲染点:行内 `$…$`(`decorate.ts`)、块级 `$$…$$`(`table.ts`)、
  表格单元格与图题(`cell-render.ts`)—— 它们都在 `.dsh-notes-root` 内。
- 守卫:`test/math-font.test.mjs`(规则存在 + 字体栈形状 + **构建产物已同步**)。
- ⚠️ **升级 DSH / 换 Electron / 换浏览器之后要复核这一条**:宿主字体偏好一变,`math` 的默认解析
  就可能变 —— 2026-10-05 就是这么踩的。

### 横向宽度:正文永不横滚,表格自己滚(改宽度相关前先读)

用户口径(照 Typora):**正文必须自适应换行、不许有横向滚动条;只有表格在列多时才横滚。**

三条一起才成立,少一条就会"整篇都要左右拖"(2026-10-01 实测:滚动区 384px、内容区被撑到 687px):

1. `.cm-content { min-width: 0 }` —— **最关键的一条**。CM6 把 `.cm-content` 做成
   `.cm-scroller`(display:flex)里的 flex item(`flex-grow:2; flex-shrink:0`),而 flex item 的
   `min-width:auto` 等于它的 **min-content 宽度**:表格一宽就把内容区撑得比滚动区还宽,
   于是**正文也跟着在更宽的宽度上换行**,整篇都得左右拖。`min-width:0` 让内容区恒等于滚动区宽度。
2. `.dsh-cm-table-wrap { max-width:100%; overflow-x:auto }` + 表格 `width:max-content; min-width:100%`
   —— 窄表格仍铺满(照 Typora),宽表格由**外壳**滚。少了 `max-width:100%` 就会去顶 `.cm-content`。
3. `.cm-content { overflow-wrap:anywhere }` + `.cm-scroller { overflow-x:hidden }` ——
   长到没有空格的串(URL、很长的磁盘路径、长公式)默认**不换行**;这一条是兜底,
   保证正文侧永远没有横向滚动条。

配套两条:

- **单元格**要 `white-space:normal; overflow-wrap:anywhere; max-width:32em`,否则一格长文本
  能把那一列拉到几千像素。
- **图片**必须两级都约束:外壳 `max-width:100%`(百分比相对**行/内容区**解析,这才是真约束)
  + `img { max-width:100%; height:auto; object-fit:contain }`。只写图片那一级是**空转** ——
  `inline-flex` 外壳的宽度本来就是由图片决定的,一张 2000px 宽的图照样把正文顶宽(用户实测)。
- ⚠️ **图片还必须预留盒子**(v0.7.2 起;改图片渲染前先读):图片是行内 widget,`<img>`
  **只有位图到位后才有高度**,而图片行可以高到 `max-height:320px` —— 向上滚动时视口上方
  的 widget 被重建,该行先被量成 ~20px、位图到位后再涨到 320px,表现就是"内容突然往下
  挪一截"(用户 2026-10-09 实测;实测数字:不写字面尺寸 → 该行 20px,写 `width=800
  height=1600` → 322px,CSS 的 max-width/max-height 照常夹取)。所以:
  - 图片 DOM **只有一处**构建器 `editor/image-node.ts`(主装饰层与回退装饰层共用,别再各写一份);
  - 它从 `image-size.ts`(`localStorage['dsh-notes:img-size']`,最近 400 条)取固有尺寸,
    命中就把 `width`/`height` 写到 `<img>` 上;`load` 时把量到的尺寸记回去(图被换过就地改正)。
  - 未知尺寸时行为与以前一致(先 0 后涨)——所以"每张图第一次出现"仍会跳一次,属已知边界。

### 表格单元格里的行内 markdown

单元格以前是 `td.textContent = cell.text`,于是表格里的 `**加粗**`、`$公式$`、`==高亮==`
全是原文(用户实测"表格里面没法渲染")。现在每格走**同一套决策层**:

- `editor/cell-inline.ts` 是**纯函数**(无 DOM / 无 Temml,所以能进 `node --test`):
  把决策层给的**扁平区间**(mark/hide/widget)折成**嵌套节点树** —— `**粗体里的 `代码`**`
  是 MARK 套 MARK + 两个 HIDE。
- `editor/cell-render.ts` 落成 DOM:公式走 Temml(与正文同一个渲染器、同一套 CSS);
  **认不出来的 widget 一律退回原文**,绝不吞内容。
- `MARK_CLASS` 必须与 `decorate.ts` / `setup.ts` 的 theme 一致,否则"正文里的加粗是粗的、
  表格里的不是"。
- 单元格单独解析(`tableBlocks` 里的 `parseCellMarkdown`),**必须用配置过自定义语法的 parser**,
  否则 `[[x]]` / `==x==` / `$x$` 根本不会变成节点(第四条硬规则)。
- 就地编辑不受影响:输入框仍然吃 `cell.text` 原文,渲染只是"底下那一层"。
- ⚠️ **绝不要往活的 `.cm-content` 里塞测试节点**:CM6 的 MutationObserver 会把 DOM 变更
  当成**真实的编辑**读回文档(实测:塞一个 `test` 节点 = 文档多 12 个字符并触发自动保存)。
  要量 CSS 就把测试节点挂到 **`.cm-scroller`**(它不在 contenteditable 里)或干脆用离线页面。

### 阅读模式、三态与只读防线(v0.9.0 起;改编辑器模式前先读)

每栏的编辑器模式是 **`reading` / `preview` / `source`** 三态(`src/client/editor/mode.ts`):
`preview` 可编辑、标记隐藏;`source` 可编辑、显示原始 Markdown;`reading` 复用同一份文档、
同一套预览装饰/块级 widget,但只读且排版更安静。默认仍是 `preview`。

- **按栏独立、随布局持久化**:`PaneState.mode` 存在 `localStorage['dsh-notes:tabs:<workspaceKey>']`
  的布局里(`setPaneMode` 只改目标栏,标签/活动项/另一栏原样;同值返回原引用)。`loadLayout` 读旧数据时
  `mode` → 栏上的旧 `sourceMode` → 顶层旧 `sourceMode` → `preview`,**缺字段绝不丢旧标签/布局**;
  旧 `sourceMode:true` 映成 `source`、`false`/缺失映成 `preview`。切工作区各用各的布局,互不污染。
- **切模式只重建编辑器,不重读磁盘**:沿用「编辑安全」第 1 条 —— 用当前文档 + 当前光标/滚动重建,
  `versionRef`/`dirtyRef` 保留;切之前关掉编辑弹层/右键菜单。载入 effect 依赖仍只有 `[note.path, sessionId]`,
  **不要把 `mode` 或切换回调放进去**。
- **阅读态的只读防线(四条同时成立,缺一不可)**:
  1. `EditorState.readOnly.of(true)` 挡 CM6 内置输入/粘贴/拖放(搜索面板自动隐藏替换);
  2. `EditorView.editable.of(false)` → `contenteditable=false`(不是可写编辑器);
  3. `EditorState.transactionFilter` 用 `allowEditorTransaction(reading, docChanged, external)`:
     **任何未带 `externalSync` 标注的改文档事务一律丢弃**(`!reading || !docChanged || external`);
     纯选区/滚动事务照常放行,**带 `externalSync` 标注的外部重载/历史恢复/撤销外部改动照常放行**;
  4. 不装 history / closeBrackets / autocompletion / dropCursor / 矩形选区 / 编辑类 keymap;
     只留 `Mod-s`(保存已有未落盘编辑)、`Mod-f` + `searchKeymap`(搜索/选择,不改文档)、wiki 链接与
     http(s)/mailto 外链点击、滚动。
- 阅读态仍显式给内容区 `tabindex=0`(CM6 会按 readOnly 写 `aria-readonly="true"`):不是可写,
  是为了让 `Mod-f`、大纲/搜索跳转和键盘滚动能收到 keydown。焦点在阅读正文时不要套按钮式蓝色焦点框,
  保留内部文本选区高亮。
- **widget/外壳也按 `readOnly` 收口**:装饰层 `decorateFromTree(..., readOnly)` 不因选区展开源码
  (加粗/链接/图片/公式保持渲染)；任务复选框 `disabled`;行内图片/公式、代码卡、元数据 chip 不可点开;
  块级表格不建输入框/不挂编辑 mousedown;`EditorView.domEventHandlers` 不注册粘贴/拖入图片上传;
  编辑器 host 的 drag/drop 在阅读态被拒绝(不插 `[[标题]]`、不开标签)、编辑右键菜单直接放行原生菜单;
  `tableAction` / `moveSection` 等命令入口都在 `reading` 时早退。工具栏在阅读态只留「阅读 · 只读」标识
  与三态分段按钮,**不渲染**编辑工具条、插入/更多菜单、历史与保存按钮。
- **阅读排版**:`setup.ts` 的 `&.dsh-notes-reading` 主题 —— 基准字号
  `calc(14.5px * var(--dsh-notes-scale) + var(--dsh-content-font-delta))`;`.cm-scroller` 行高 1.78、
  `cursor:default`;`.cm-content` `max-width:min(720px,100%)` 居中、padding `26px clamp(14px,5%,32px) 40vh`、
  `caretColor:transparent`;光标隐藏。**沿用既有宽度硬规则**(`.cm-content{min-width:0;overflow-wrap:anywhere}`、
  `.cm-scroller{overflow-x:hidden}`、表格外壳 `max-width:100%;overflow-x:auto`)——正文仍不横滚、宽表格仍只滚自己;
  `styles.ts` 的 `.dsh-notes-editor-pane` 仍是容器查询容器,模式分段在固定右簇。
- **可执行守卫**:纯模型/旧布局映射在 `test/reading-mode.test.mjs`;只读行为在 `test/reading-state.test.mjs`
  —— 用 esbuild 打包真实 `setup.ts`、在 Node 里调用 `createEditorState` 得到**真实 CM6 State**
  (无 jsdom/Playwright,所以真实 DOM 键盘/鼠标/IME 事件不在其中,由 `contenteditable=false` +
  `state.readOnly` + 事务过滤三层兜底)。不要把单元测试说成浏览器实机验证。

## 历史快照与写前钩子(v0.7.0 起;改这块前先读)

目标只有三个:**agent 改坏了能回到改之前**、能翻几个旧版本、**不干扰 Markdown 正常读写**。

### 捕获点只有两个(+ 一个用户动作)

| 捕获点 | 代码 | origin | 覆盖 |
| --- | --- | --- | --- |
| `tools/execute` 写前钩子 | `lib/index.js` → `service.captureBeforeToolWrite` | `agent` | agent 的 `write`/`edit`(每次落盘**之前**读走即将被覆盖的内容) |
| 扫描观察 | `service.captureScannedNotes`(`runScan` 末尾) | `external` / 第一次为 `baseline` | **本工作区所有已登记笔记**(v0.7.3 起,含 `notes/` 之外登记的):Obsidian / Typora / vim / `bash` 重定向 / `pwsh` 里跑的 Python 脚本 / 别的窗口 / 插件自己的保存 |
| 恢复前 | `service.restoreHistory` 写盘前 | `restore` | 让"恢复"本身也能再撤销 |

登记一篇笔记时也会记一条 `baseline`(`service.captureBaseline`)—— 没有它,第一次**外部**改动
就没得回退(agent 那条有写前钩子兜着)。

- **去重靠内容 sha1**(`lib/history.js` 的 `upsertEntry`):同一份内容被多个点看到只留一条,
  所以 `agent 写前 → 扫描 → 保存 → 扫描` 不会长出重复条目。
- **有界**:`historyMaxPerNote`(默认 50),超出从最旧裁,永远保留最新一条;单条上限 2MB(超出不记)。
- **串行化**:`service.historyChain` 把"读索引 → 追加 → 写索引"串起来,连写不会互相覆盖。

### 扫描兜底为什么必须包含 `notes/` 之外的笔记(v0.7.3 的教训)

`runScan` 走目录只走 `workspace.notesRoot`(默认 `notes/`,成本考虑,见「工作区 md 的三类模型」),
而**已登记笔记可以住在工作区任何目录**(用户/Agent 显式登记进 `research/…` 是常态)。
`runScan` 里那份 `applied.outside` 以前只被 `verifyOutside` 用来"stat 一下确认没被删" ——
于是这类笔记的**历史兜底整条链路是空的**:写前钩子只认 `write`/`edit`,扫描又看不到它们。

2026-10-24 实测(Analog IC,`n_de19d7c0a8f642899238`,`research/中期报告_研究现状/正文/…`):

- `00:06–01:44` 一直用 `edit` → 19 条快照(1 baseline + 18 agent 写前),看起来"功能正常";
- `01:44` 之后 agent 改成 **`pwsh` 里跑 Python `p.write_text()`**(02:23:26 / 02:23:55 / 02:24:30 三条实测),
  02:30 又有一次面板/外部保存 —— **一条快照都没有**,`history.json` 停在 01:44;
- 同一工作区 6 篇笔记里 **5 篇在 `notes/` 之外**,那 5 篇在 `history.json` 里连 `baseline` 都没有。

修法(改这块之前照做):`verifyOutside` 顺带产出 `{ path, version, size }` 清单(它本来就 stat 过),
`runScan` 把它和 `scanNotesRoot` 的结果合并后一起喂给 `captureScannedNotes`(`outside.files` 放前面,
50 条预算优先给长期没被覆盖的那批);扫描**不完整**(比如工作区还没有 `notes/`)时也捕获,
但那一路 `verifyOutside(..., { drop: false })` **只 stat、不删条目** —— "列不出目录"不等于"文件没了"。
靶子:`test/service-history.test.mjs` 的两条(notes/ 之外被捕获 / 没有 notes/ 也不误删)。

**仍然存在的边界(不是 bug,别去"修")**:`pwsh`/Python 这类写入按**扫描节奏**收口 ——
一次扫描间隔内的多次中间状态会合成一条(中间态只有 `write`/`edit` 的写前钩子才有);
`save()` 不写历史(800ms 自动保存下每存一次记一条会把 50 条上限几分钟吃光),
所以面板里的编辑看到的是"改动后"的版本,撤销本次编辑请用编辑器自己的 Ctrl+Z。

### `tools/execute` 为什么必须在 `next()` 之前、而且必须放行

- 它是**环绕分发**的 waterfall:`ctx.waterfall(carrier, 'tools/execute', exec, () => dispatchToolBody(exec))`
  —— 监听者在 `next()` 之前跑,读到的就是"即将被覆盖掉的那一份内容"。
- 插件级(未打 scope 标签)的监听者按 `@deepseek-ai/dsh-scope` 的规则**全局放行**
  (`scopeTarget` 的 filter:`scopeOf(ctx) === undefined → return true`),所以主 agent / 子 agent /
  workflow 的调用都收得到。
- **三条纪律(违反任何一条都是"打断 agent 的写入"级别的事故)**:
  1. 不碰 `exec`(只读 `name` / `arguments` / `agent`);
  2. **无论快照成功、失败还是超时,都必须 `return next()`** —— 在 `next()` 之前抛错会被
     `dispatchScheduledExecution` 的 catch 变成 `toolErrorResult`,等于工具失败;
  3. 快照是"锦上添花":写不进去只 warn(`captureHistory` 自己吃掉异常),笔记该改还是改。
- 钩子自带 1.5s 期限(`lib/index.js` 的 `withDeadline`,永不 reject):慢也不能拖慢写入。
- **不跳过嵌套调用**(`exec.parent` 存在也是真实写入,例如 Code Mode 子分发),重复靠 hash 去重。
- 明确**不用** `fs/write-intent` / `fs/edit-intent`:那两个是**单槽决策**(官方用它定行尾/版本),
  插件抢占会打架。

### 一键撤销的语义(别改成"倒数第二条")

`predecessorOf(history, noteId, currentVersion)` = 从新到旧,第一条 `version !== 当前磁盘版本`
的 entry。写前快照记的是**写之前的版本**,扫描补记的"当前状态"那条会被跳过 —— 所以 agent 连写
`V1→V2→V3→V4` 之后点「撤销这次外部改动」命中的正是 **V3**(这次修改之前),与补了几条无关。
用**插入顺序**取"最新",只用 `version` 做相等判断(provider 的版本号里是 mtime/ctime,不保证单调)。

### 外部改动实时同步(为什么是轮询,不是 SSE)

- 客户端每 1.5s `POST /dsh-notes/stat`(只 `stat`、不读正文,一次问完本布局所有打开标签),
  按"页面可见 + 这个 tab 在显示"门控;干净就静默重载(保留光标/滚动)、脏就弹既有冲突横幅。
- 不引 SSE/WebSocket 的理由:① 写前钩子只覆盖**工具**写入,Obsidian / vim / bash 都不经过它,
  要覆盖它们无论如何都得有第二个机制 —— 那正好就是轮询;② 本插件的路由是走鉴权准入的纯 HTTP
  (0.3+ 官方 `auth:'required'` / 旧版 `requestRejection`,见「路由与鉴权契约」),
  没有推送通道,而 `fs.watch` 在 WSL/drvfs 上实测收不到事件;③ 轮询复用了既有 4s 树轮询那套
  门控/单定时器写法,零新基础设施。
- 两个"不要误报"的护栏:`savingRef`(保存飞行中跳过)与 `beaconTextRef`(还有一次 beacon 写入
  没被认领时跳过)。
- **磁盘内容落进编辑器必须走 `EditorHandle.replaceFromDisk`,不许整篇 `setDoc`**(v0.7.2 起;
  改这条链路前先读)。2026-10-09 用户实测:agent 改完笔记,静默重载后视口跑到别处("被置顶")——
  因为整篇替换(`dispatch({from:0,to:len,insert})`)会让 CM6 的高度图**全篇退回 `lineHeight`
  估算**(带图的行实测 320px,估算只有 ~20px),文档总高瞬间缩水,而 `ChangeDesc.mapPos` 又把
  所有位置映射到插入段末尾,最后只能把**原始 scrollTop** 写回去,落点自然不准。正确做法:
  - `editor/diff.ts` 先夹出**最小改动**(公共前缀/后缀;顺带把 `readNote` 给的磁盘原文 CRLF
    归一成 LF —— 编辑器文档恒为 LF);
  - 再用 CM6 官方的 `view.scrollSnapshot()` + `effect.map(changes)`,按**文档位置 + 行内像素偏移**
    把视口放回同一段内容(未改动的行仍留在高度图里,这是"位置不丢"的前提);
  - 整篇重写(`isMostlyRewritten`:原样保留不足 10%)时位置映射没有意义,退化成
    "同一行号 + 同一像素偏移"。
  - 实测(工装跑真实 `createEditor`/`replaceFromDisk`,400 行 + 27 张 320px 图片行,
    在文档最上面插一行):旧路 视口 第 221 行 → 第 392 行、总高 16276 → 9658;新路 第 221 行 →
    第 222 行(插了一行)且**文本仍是同一行**、总高 16296。
  - 守卫:`test/diff.test.mjs`。

## 身份、标题与多文档

- **标题 = 文件名**(Obsidian 模型)。正文里的 H1 只是正文,`[[链接]]` 也按文件名解析。
- `dsh-note-id` 只在**纳入那一刻**写入;预览模式把它收成一行「⋯ 元数据」chip
  (点一下展开源码;阅读模式同样保持收起且不可点开)。保存时若发现 id 被删/被改,Host 会按索引**写回**并在响应里带
  `restoredId` —— 这是身份标识的兜底,`editor.idRestored` 会提示用户。
- **标签栏 + 左右分屏**:每栏一条自己的标签栏;布局按工作区存 localStorage
  (`dsh-notes:tabs:<workspaceKey>`),最多 8 个标签/栏;标签页保持挂载(切标签不重读盘)。
- **工作区切换**:内容路由都接受 `workspaceKey`(**只认已登记的**);用户侧写入的策略
  `policyFor` = **模式仍来自会话**(read-only 依旧只读),**边界根换成目标工作区根**。

## 常驻正文 + 字号缩放(改这两块前先读)

这两件事都建立在**同一个前提**上:右栏 tab 声明了 `keepMounted: true`(`main.tsx`),
切走只是**隐藏**,组件不卸载。

### 常驻正文(keepMounted)

- 官方右栏 tab 正文默认**卸载**(`SidebarRightTabDefinition.keepMounted` 默认 false)。卸载即丢
  `NotesPane` 的全部 state(树 / 标签 / 光标 / 滚动)→ 切回来只能从头拉树,界面上就是那句
  **「读取中…」**(实测:切走时 `.dsh-notes-root` 从 DOM 消失,切回来 79ms 出现 loading)。
- 声明 `keepMounted: true` 后正文常驻(隐藏期间 `offsetWidth === 0`)。**代价与配套**:
  - 4s 轮询必须自己按可见性停下 —— 读座位注入的 `useTabInfo().tab.visible`
    (`active && (float || expanded && (title || pane.activeTabId === tabId))`),镜像进 `visibleRef`
    (不要写进 effect 依赖,否则定时器每次渲染重建 —— 与 `refreshRef` 同一个坑)。
  - **变回可见时补一次对账 + 让编辑器重量尺寸**:隐藏期间轮询停了、CodeMirror 量出来是 0。
    外壳用 `measureNonce` 通知 `EditorArea` 调 `requestMeasure()`(复用"切标签重量"的那条 effect)。
  - 首次挂载仍是**可见时**发生(未访问过的正文不会提前挂载),所以"挂载即 focus"那类副作用不受影响。
- 首次取树等 `wsReady`(`loadWorkspaces()` 完成后才放行):`fetchTree` 带的是**模块级**
  `activeWorkspaceKey`,刚挂载时可能还是上一个会话留下的值 —— 抢跑会白跑一次、甚至取错工作区。

### 字号缩放

- 两个变量,都落在 `.dsh-notes-root` 上:
  - `--dsh-notes-scale`(0.85–1.5,默认 1)= **本区微调**,由 React 行内 style 写(`scaleVars()`),
    偏好存 `localStorage['dsh-notes:ui-scale']`(显示器级偏好,按浏览器存才对);
  - `--dsh-content-font-delta` = 宿主**全局「字体大小」**的增量(ui-theme 写在 `body` 上,默认 0px)。
    加上它 → 设置 → 通用改字号,笔记区跟着变,不用再调一次。
- **唯一公式**:`cssSize(设计px)` = `calc(Npx × 系数 + 增量)`(`src/client/scale.ts`)。
  样式表以 `sc` 的名字 import 它,行内样式/图标/CM6 主题直接用 `cssSize`。
  **不要改用 `em`**:em 会逐层相乘(父级设了字号,子级再设一次就叠),而这里每个尺寸都要彼此独立、
  且在「系数 1 + 增量 0」时与设计值逐像素一致(实测:13/26/30/13.5 全部原样)。
- 用 `sc()` 的地方:字号、承载文字的高度/最小宽度、会被字撑开的宽度上限、图标、缩进、编辑器正文。
  **保持 px**:边框/hairline、圆角、padding、gap、阴影、面板尺寸、以及 `position:fixed` 浮层的
  **JS 坐标**(右键菜单 / 工作区菜单 / 拖拽跟随块)。
- 所以**不许用 `zoom` / `transform: scale`**:浮层坐标是 JS 按视口 px 算的,缩放会把它们整体推偏
  (实测 1.5× 时右键菜单左上空隙就是它的表现)。图标一律走 `icons.tsx` 的外壳
  (自己画 svg 的 `IconChevron` 也要带上 width/height —— 漏了就是"只有折叠箭头不变大")。
- **浮层材质**:本主题(open-sea-skin)把所有 `--dsw-alias-bg-*` 都做成了半透明 —— 浮层
  (面板 / 右键菜单 / 弹层 / 提示块)必须配 `--dsw-specific-menu` + `backdrop-filter:
  var(--dsw-menu-backdrop-filter)`(宿主菜单同一套),否则**背后正文穿透可读**(用户审计实测)。
- **浮层规格只有一处(v0.9.1 起)**:`styles.ts` 顶部的 `FLOAT` 常量是唯一来源 —— 全浮层家族
  (右键/二级/工作区/动作/表单弹层、纳入管理/历史/回收站/目录选择器等面板、QuickOpen、拖放跟随块、
  提示块)共用**唯一一条**材质 + 1px 边框规则(宿主菜单 token + `backdrop-filter`,各浮层不得自带
  background/border);两级圆角(**菜单 9 / 面板 13**,项内 6)、两级阴影(`shadowMenu` /
  `shadowPanel`)、行节奏 **28 / 2 / 5 / 10**(行高 28 设计值走 `sc()`,容器 5 / 项间 2 / 项左右 10
  为固定 px)、唯一 hover/选中的中性填充 `color-mix(in srgb, var(--dsw-alias-label-primary) 10%, transparent)`。
  **任何新浮层必须进同一套**(不另写行内浮层样式;QuickOpen 已并入 `.dsh-notes-quickopen*` 面板族);
  `test/float-spec.test.mjs` 的 **11 条**契约守卫守着「只有一套」与「构建产物已同步」。浮层宽度跟内容
  (`width:fit-content`),下限必须写 `min-width:min(sc(设计值), 可用宽度/边距)` + `box-sizing:border-box`
  (CSS `min-width` 会压过 `max-width`,`sc()` 在 1.5× 会把下限放大而撑出窄栏);可滚动的 flex 列里
  1px 分组分隔条必须 `flex:0 0 auto`(否则会被压成 0)。**改浮层几何前先跑 `test/float-spec.test.mjs`**;
  几何/材质数据来自隔离渲染 fixture(真实 `styles.ts` + 真实组件结构 + 真机菜单 token),**未能在真实
  已登录 DSH 页面实机走查**(直连停在 `Connect to this Host`,未绕过登录)。

## 编辑安全(改编辑器前先读这五条,全是踩过的)

1. **重建编辑器只有两个合法理由:「载入」与「切模式」。** 载入 effect 的依赖**只有**
   `[note.path, sessionId]` —— 把 `mode`/`sourceMode` 或回调放进去,它们一变就重读磁盘,800ms 自动保存
   窗口里没落盘的输入会被磁盘内容覆盖(用户实测:切一次「源码/预览」,刚打的字静默消失;现在阅读/预览/源码三态同一规矩)。
   切模式走单独那条 effect:**用当前文档 + 当前光标/滚动**重建,`versionRef`/`dirtyRef` 原样保留。
2. **卸载前必须 flush。** cleanup 里先取文本 → destroy → `void saveRef.current(text)`;
   `save()` 因此拆成能吃文本的 `saveText(text)`。
3. **关页面 / 切后台走 `navigator.sendBeacon`**(`api.saveNoteBeacon`;拿不到就 fetch keepalive):
   `pagehide` + `visibilitychange(hidden)`。beacon **拿不到响应**,版本号会过期 —— 所以
   hidden → visible 时要**静默对一次版本**(磁盘内容 == 我们 beacon 写的内容 → adopt 新版本),
   否则下次保存会误报"文件已被外部修改"(实测踩到)。
4. **`FS_STALE_VERSION` 要自愈一次**:磁盘内容 == 正要写的内容 → 那是自己写的,只对齐版本、算成功;
   内容不同才走冲突 UI(真正的**外部**改动内容必然不同)。
5. **表格行下标语义**(`TableActionTarget.row`):数据行 = `<tbody>` 内下标(0 起),**表头 = -1**。
   `<thead>`/`<tbody>` 各自从 0 编号,所以**不能**拿"节点在父元素里的下标"当行号 ——
   旧代码因此"删第一行"变空操作、"删第二行"删掉第一行(用户实测)。块计算是纯函数
   `applyTableAction`(单测 `test/table-model.test.mjs`),别再把逻辑写回组件里。

另外两条与状态有关的:

- **`refresh` 的依赖要写全**(`[sessionId, syncLayout, openNote]`)。以前只写 `[sessionId]`,
  于是它一直调用"`layoutReady` 还是 false"那一帧的旧 `syncLayout`(每次都直接 `return current`)
  → **改名后标签标题/路径永不更新**,继续编辑就会保存到不存在的路径(实测 Host 报 NOT_FOUND)。
  轮询/可见性/focus 仍然走 `refreshRef.current` —— 这条老规矩不变(否则定时器被反复重建)。
- **跨异步链读状态要用 ref**:`pendingOpenRef`(新建后自动打开)就是例子 ——
  `await call('create')` → 回调里 `setPendingOpen` → `await refresh()`,中间**不经过渲染**,
  state 那时还是旧值(旧代码读到的永远是初值 null,"＋ 建了笔记但不打开")。


## 功能现状(已交付,别重复造)

- **编辑器三态 + 只读阅读视图**(v0.9.0):每栏独立在**阅读 / 预览 / 源码**间切换(`PaneState.mode`,
  随布局按工作区持久化,旧 `sourceMode` 布局兼容映射);阅读态复用预览装饰/块级 widget 但只读,
  `readOnly + editable(false) + transactionFilter + 无编辑扩展/命令` 四层防线(详见「阅读模式、三态与只读防线」);
  轻量单栏排版(最大宽度 `min(720px,100%)` 居中、行高 1.78、14.5px 基准随字号缩放/宿主字号增量),
  正文仍不横滚、宽表格只滚自己;可搜索/键盘滚动、点 wiki 与外链、保存已有未落盘编辑。
- **自适应工具栏 + 菜单**(v0.9.0):不再是一排 22 个按钮 —— 常显高频动作(撤销/重做,较宽时标题 H▾、
  粗体/斜体),其余归入带文字的「插入 ▾」(链接/图片/网页演示/表格/公式/双链/代码块/分隔线)与
  「更多 ▾」(文本格式/标题 H1–H6+正文胶囊/段落/插入/历史版本);容器查询按**该栏实际宽度**
  在 540/480/19.5em/260px 逐级收起(整体收进「更多」,不丢动作;旧 22 个动作一个不少,纯模型
  `editor/toolbar-model.ts` 有守卫)。`ActionMenu` 打开即聚焦第一项,方向键/Home/End 循环
  (`menu-nav.ts` 纯函数),Esc/Tab 关闭并把焦点还给触发按钮;菜单项是带文字 `menuitem`。
  整篇动作(历史版本/三态分段/保存)固定在右侧不参与横向滚动。
- **标签条与错误态/可达性**(v0.9.0):标签只横向滚动标签自身,右侧固定「打开」(放大镜+文字,
  仍是快速打开)、分屏/合并;标签可用 Enter/Space 激活,活动栏与「当前活动笔记」保持一致。
  QuickOpen 补 `role=dialog/combobox/listbox/option`、`aria-activedescendant`、方向键高亮项
  `scrollIntoView`,关闭后把焦点还给打开前的元素;`Aa` 浮层 Esc 归还焦点、
  `error close` 有 `aria-label`;树读取失败时不再同时显示「这个工作区还没有笔记」误称空态,
  标题栏在 `tree===null && !loading` 时显示「读取失败」;编辑器载入失败只显示错误条;
  浮层统一宿主菜单材质(`--dsw-specific-menu` + `backdrop-filter`)。
- **左栏全文搜索**(v0.9.0):左列四个标签页「文件 / 大纲 / 搜索 / 链接」;搜索跨**当前工作区已登记笔记**
  做字面、大小写不敏感、逐行子串匹配(含 frontmatter;不是正则、不跨行、不拆词),空查询不读盘;
  每次现场读盘、**无持久索引/缓存**;单篇 2MiB 上限,默认 100 条/硬顶 200/单篇 50/上下文 40 字符,
  截断标 `truncated`,读失败或超大计入 `skipped`+`errors`;只接受工作区根内已登记 Markdown
  (挡 `.dsh-notes/`、`.trash/`、realpath 符号链接逃逸、未登记/其它工作区/回收站)。
  `GET /dsh-notes/search?sessionId=&workspaceKey=&query=&limit=`(JSON 信封,只读);
  面板 280ms debounce、回车立即搜、输入法合成期间不提交、请求序号 + `AbortSignal` 丢弃过期响应,
  结果按笔记分组,点命中打开笔记并跳到该行(`jump.ts` 的 `noteId` 校验防止旧请求落到别的笔记)。
  纯逻辑在 `lib/search.js` + `src/client/search-panel.ts`,界面 `SearchPanel.tsx`。
- **左栏链接上下文**(v0.9.0):跟随当前活动栏的活动标签(仅当前工作区已登记笔记;无笔记/只读映射/
  未登记有引导空态),只读展示**被引用**(反向链接)与**引用到**(出链);只识别显式
  `[[目标]]` / `[[目标|别名]]`,排除 frontmatter、围栏代码块、行内代码、`![[嵌入]]`;
  `#标题`/`^块` 不解析(整段当字面 target);标题 = 文件名、大小写敏感精确匹配;
  `resolved` / `unresolved` / `ambiguous` 三态;重名组只列全部 `candidates` 由用户点选,
  **绝不自动挑第一篇**;当前笔记标题重名时 `ambiguous:true`、不展示反链、列 `titleCandidates`;
  不自动改正文/建目标。`GET /dsh-notes/links?sessionId=&workspaceKey=&noteId=`(JSON 信封,只读,无缓存);
  当前笔记读不到/超 2MiB 直接报错,其它来源失败计 `skipped`+`errors`。
  `lib/links.js` 纯解析+分组,`src/client/link-panel.ts` 状态机/判定(含 `outgoingAction`/`pickOutgoingCandidate`/
  `linkTreeSignature`),界面 `LinksPanel.tsx`。刷新信号:手动刷新、当前笔记保存(`onSaved`)、
  打开标签外部版本变化、树里已登记笔记新增/移除/改名/移动(`linkTreeSignature` 只在链接相关字段变化时 bump,
  置顶/排序/跨工作区映射不触发;4s 树轮询无变化不重扫全库);无新增轮询;面板隐藏时不发请求,切回可见补取。
- **维护中心接入**(v0.9.0):仓库根 `maintenance.json`(specVersion `1.0`,`software`/`repository`/
  `kind:["dsh-plugin"]`/`surfaces` 声明 `dsh-plugin` 入口 `lib/index.js` 的真实 `knowledge` 工具),
  随包发布(`package.json.files` 含 `maintenance.json`);README 新增「维护与反馈」段。
  不新增 per-software 反馈工具/Skill/页面/后端,只用全局 `maintenance_feedback`,不依赖维护中心在线;
  **维护中心状态 `accepted`**(deterministic passed + agentBehavior passed,`behaviorCoverage:["dsh-plugin"]`,
  `agentTrials: 21`);验收环境、六个场景、旧证据路径与范围限制见「维护中心接入」小节。
- **编辑器其余既有能力**:右键菜单 = 「引用此处」+ 文本格式 / 段落设置 / 插入(**表内**右键换成插删行列);
  `[[` 补全(Tab 接受、不再多出 `]]`);图片粘贴/拖入;大纲面板;`Ctrl/Cmd+S/F/B/I/E`、
  `Ctrl+1…6/0`、表格内 Tab 跳单元格;弹层含标题/链接/表格/公式;旧两态按钮已由三态分段替换。
- **拖放语义**:从左栏拖笔记 → **落进正文 = 插入 `[[标题]]`**(不开标签)、**落到标签栏 = 新开标签**;
  拖到编辑区左右边缘带 = 落到对应分栏。
- **标签与分屏**:每栏标签条右侧固定「打开 / 分屏 / 合并」(打开=快速打开,不再是裸 `＋`);
  跨栏拖动、栏内按中线重排、空栏自动收;`Ctrl/Cmd+PageUp/Down`
  切栏(**+Shift** 把当前标签搬到另一栏);撤销按钮**先**回退"同一标签内的跳转历史"(点 `[[链接]]`
  跳走后,撤销回上一篇),没有再走文档撤销。
- **侧栏**:左列四个标签页「文件 / 大纲 / 搜索 / 链接」;笔记树(右键菜单、拖拽)+ 纳入管理面板
  (最近 / 文件夹 / 已忽略 + 扫描范围 + 批量)+ 回收站 + 大纲,共用一套 `ContextMenu` / panel 样式;
  搜索/链接面板的纯逻辑与请求取消、错误态、局部结果(partial)见上。
- **纳入管理 v0.4.0**:「最近」**默认按修改时间倒序**并显示时间;排序可选
  时间 / 名称 / 路径 / 大小 × 升降序(`src/client/scan-sort.ts`,纯函数带单测);
  扫描范围既能手打相对路径,也能点 **「选择目录…」浏览着挑**
  (`src/client/DirPicker.tsx` + `browse-path.ts`,种子 = 工作区根、不许走出工作区;
  Host 侧 `setScanRoots` 也接受绝对路径并再校验一次边界)。
  **不要用 `uiWorkspace.pickDirectory()`** —— 它要 `native` capability,本 profile 组合的是
  `browse` 后端,调用会被 `directory-picker/unavailable` 拒绝(实测);只用 `listDirectory`,
  而且拿不到该服务时**藏起入口**而不是报错。服务经 `main.tsx` 的 `ctx.get('uiWorkspace')`
  **可选**读取(不写进 `dsh.client.inject`,否则最小组合里整个插件起不来)。
- **分类可改名可删除 v0.4.0**:分类行右键 = 新建 / **重命名** / **删除**(二级菜单:
  「笔记移到上级分类」或「笔记留为未归类」)。删除**只动树里的归属**,磁盘上一个文件都不碰。
- **缺 `notes/` 的工作区**:空态卡片 —— 「创建 notes/」或「改用已有目录(按工作区相对路径)」。
- **字号/图标大小**:标题栏一个 `Aa`(五档预设 + 滑块 + 复位)→ `--dsh-notes-scale`,只作用于笔记区;
  基准字号**跟随**设置 → 通用的「字体大小」。改字号/图标相关的东西前先读上面那节。
- **不丢字**(2026-10-01 修):切模式/关标签/收分屏/切工作区/关页面都会把未保存的编辑交出去
  (见「编辑安全」1–3);`FS_STALE_VERSION` 撞上自己刚写的内容时自愈,不误报冲突。
- **点击落点**(2026-10-01 修):**软换行**的长段落里点哪一行就落在哪一行
  (以前"不管怎么点光标都在行首",见 `editor/click-hit.ts`);单视觉行仍走浏览器原生文本命中。
- **表内右键**(2026-10-01 修):删/插行落在**右键那一行**(以前首行删不掉、其余删的是上一行)。
- **表格里的 markdown 会渲染 + 正文永不横滚**(v0.4.0):单元格也走决策层(公式/加粗/行内码/
  高亮/双链都渲染);列多时**只有表格**出横向滚动条,正文一律自适应换行(照 Typora);
  渲染出来的图片跟着行宽缩放、保持长宽比。细节与三条必须同时成立的条件见「横向宽度」那节。
- **大笔记能存了**(v0.4.0 修):路由的 JSON 体上限原来是 64KB,而保存正文走的正是它 ——
  用户那篇 123KB 的笔记每次保存都只显示「Save failed」。上限提到 8MB。
- **改名/新建**(2026-10-01 修):改名后标签标题与路径跟着变、继续编辑能正常保存(以前保存报
  NOT_FOUND);树工具栏 ＋ 建了笔记会**自动打开**(以前不打开)。
- **浮层材质 + 文案**(2026-10-01 修):模态面板/菜单/弹层用宿主菜单材质(不再半透明穿透);
  widget 与快速打开的文案全部走字典(英文界面不再出现「复制」「⋯ 元数据」),
  `test/locale-guard.test.mjs` 会拦住以后再硬编码中文。
- **索引落盘**(2026-10-01 修):内容没变不写盘(以前每 ~8s 整份重写一次,因为 4s 轮询每次都刷
  `lastUsedAt`);一次写失败不再毒化后续(以前索引从此只活在内存里)。
- **外部改动不丢位置 + 图片不再顶跳**(v0.7.2,2026-10-09):
  - 磁盘内容落进编辑器改走 `replaceFromDisk`(最小 diff + `scrollSnapshot`),**不再整篇 `setDoc`**:
    agent 改完笔记后视口停在原来看的那一段(以前会被置顶);冲突重载 / 撤销外部改动 / id 写回
    走同一条路(细节与实测见「外部改动实时同步」那节)。
  - 图片 widget 一律经 `editor/image-node.ts` 构建,并从 `image-size.ts` 取固有尺寸把
    `width`/`height` 预留到 `<img>` 上 —— 盒子在位图到达前就是最终大小,滚动时不再"内容突然
    往下跳一截"(细节见「横向宽度」那节的图片条目)。
- **历史回退 + 外部改动实时同步 + 图题公式**(v0.7.0):
  - **写前快照**:`tools/execute` 钩子在 agent 的 `write`/`edit` **落盘之前**留一份
    "即将被覆盖的内容"(细节与三条纪律见下面「历史快照与写前钩子」那节);
  - **实时同步**:客户端每 1.5s `POST /stat`(只 stat 不读正文)→ 干净就静默重载(保留光标/滚动)、
    脏就弹既有冲突横幅、文件不在就常驻提示 —— **没有 SSE/WebSocket**,理由见那节;
  - **历史版本面板**:编辑器固定右簇的「历史版本」按钮 + 树右键「历史版本…」,列表 / 原文预览 /
    二次确认恢复;冲突横幅里有可回退历史时多一个「撤销这次外部改动」;
  - **图题公式**:图片 alt(图题)与表格单元格走同一套行内渲染(公式走 Temml),
    `$A$` 不再显示成原文 —— 解析器单例在 `editor/inline-parse.ts`。
- **历史兜底覆盖 `notes/` 之外的已登记笔记**(v0.7.3,2026-10-24):扫描兜底不再只看 `notes/`,
  登记到工作区其它目录(如 `research/…`)的笔记也会被捕获 —— `pwsh` 里跑的 Python 写入、
  其它编辑器、笔记面板自己的保存都算;扫描不完整时只 stat、不删条目。
  现象/根因/实测见「历史快照与写前钩子」那节的「扫描兜底为什么必须包含 `notes/` 之外的笔记」。
- **网页演示**(v0.8.0,2026-11-03):` ```embed <路径> ` 围栏 → 就地沙箱 iframe,演示页真的
  能跑(v0.8.0 时工具 **21→22 键**,插入组 + 右键「插入」都有入口;v0.9.0 起旧 22 个动作改由高频直接按钮
  +「插入 / 更多」菜单覆盖,一个不少)。只服务当前工作区内的 `.html/.htm`;
  脚本可跑但**断网**、拿不到宿主(`sandbox` 无 `allow-same-origin`);底边可拖高度并按文件记住;
  光标进围栏 → 源码。语法/安全模型/热路径坑见「渲染管线与热路径」的「网页演示」小节,
  Host 侧 `readEmbed` + `GET /dsh-notes/embed`,配置 `htmlEmbed`(默认开)。
- **窗口:** 侧栏 tab 的 chip 是「图标 + Notes」(`sidebar.right.pane.tab.title` 座位)。

## 位置决定(已实测,别再翻)

- DSH **左栏没有**给插件留内容插槽(`sidebar.workspaces` 由 ui-workspace 独占,强占即 `shadows-shipped-ui`)。
- 右栏 `sidebar.right.pane.tab` 是**按 tab 类型 id 派发**的加法插槽 → 笔记树 + 编辑区都放在**一个** tab 内部。
- 右栏 tab 是 **session 作用域**;因此树内容按**工作区**(`sessionId → session.header.cwd`)取,布局按会话。
- 右栏 tab 正文**默认卸载**(没在显示的 tab 不进 DOM),所以本插件注册时带 `keepMounted: true`:
  切走只是隐藏、state 不丢(细节与配套见上面「常驻正文 + 字号缩放」那节)。
- `.md` 的官方渲染实现是 `documentPreviews` 的 `…/markdown`(priority `builtin`);将来若要接管
  文件树里的 `.md` 预览,注册 `priority:'extension'` 的同扩展实现即可,不必改核心。

## 路由与鉴权契约(DSH 0.3+ 与旧版 0.2.x;改 `lib/routes.js` 前先读)

`/dsh-notes/*` 不在官方 `/api` 栅栏内,**每条路由都必须经过鉴权**;客户端未改、App 未重启即可恢复
依赖的是下面这套三态契约(`lib/routes.js` 的 `routeAuthMode(connection)`):

- **`official`(DSH 0.3+,当前安装 0.3.0-rc.4 实测)**:`ctx.connection` 已没有
  `requestRejection`(旧版 0.2.x 的 `connection-page-peer` 迁移移除),改为 `connection.admit` +
  `webServer.register` 的官方路由准入。注册每个路由时必须显式带 **`auth: 'required'`**(不是匿名路由);
  宿主 WebServer 在进入 handler 前校验 Host/Origin/凭据,并把通过准入的 **owner Peer 作为第三个参数**
  传入;handler 在 `peer === undefined` 时**仍返回 403 `UNAUTHORIZED`**(纵深防御),绝不默认放行。
  **绝不能再调用 `requestRejection`** —— 2026-12-23 的 issue #1 就是 `TypeError` 被
  `catch { rejection = 403 }` 吞成「未授权」,导致已登录 Desktop 下树/保存等所有路由 403。
- **`legacy`(旧版 0.2.x)**:`typeof connection.requestRejection === 'function'` → 保留原来的
  逐请求检查 `requestRejection({ headers: req.headers })`,有拒绝值就回 403 `UNAUTHORIZED`;
  注册路由**不带** 0.3+ 才有的 `auth` 字段,旧 WebServer 不认识它。**不要删掉这条旧版兼容。**
- **`unsupported`**:两套契约都识别不到 → `log.warn` 并让所有路由回 **503 `UNAUTHORIZED`**,
  **失败关闭**;绝不因为方法不存在而默认放行、也不把它降级成匿名公开路由。
- 所有路由(含 v0.9.0 新增的 `GET /search`、`GET /links`,以及树/保存/历史/资产/`GET /embed`)
  都经同一个 `on()` → `makeHandler(..., { authMode })` 注册,不另开旁路。
- 测试:`test/routes-auth.test.mjs` **8 条**(模式识别 / 0.3+ `auth:'required'` 非匿名 / Desktop 经
  Electron 代理已认证 200 / Web 同源 cookie POST 200 / 坏 Host·Origin·Fetch Metadata 403 /
  无·错凭据 401 / 绕过 WebServer 缺 Peer 403 / 未知契约 503);issue #1 相关 21 条与全量
  **413/413** 通过。根 Agent 在真实已登录 Desktop 验证 Notes 树恢复显示 **9 篇 / 3 分类**并成功
  打开笔记(未改客户端、未重启 App)。改 `lib/routes.js` 后先跑 `test/routes-auth.test.mjs` 与
  `test/routes.test.mjs`,再跑全量。GitHub issue #1 已随 v0.9.0 发布说明并关闭(2026-12-23,state CLOSED)。

## 目录

| 路径 | 作用 |
| --- | --- |
| `lib/index.js` | Host 半:配置、索引装配、路由注册、`knowledge` 工具 |
| `lib/service.js` | 工作区解析与切换、扫描(目录前沿续走)、三类分类、回收站、守卫式保存、**只读网页演示 `readEmbed`(工作区边界 + `.html/.htm` + 8MB)**;**每个工作区一份 registry**(`registryFor` / `persist(key)`);**只读 `searchNotes` / `linkContext`**(共用 `collectRegisteredNotes` 范围闸门 + `readRegisteredNoteText` 2MiB 上限:只认当前工作区已登记 Markdown、根内 + realpath、排除 `.dsh-notes`/`.trash`、无缓存) |
| `lib/store.js` | **存储位置决策 + 数据切片 + 路径记法(纯函数)**:工作区/机器本地路径、切片与合并、键的认领、**绝对 ⇄ 工作区相对的转换(`relativizeState` / `toAbsolute` / `toWorkspaceRel`)**;单测 `test/store.test.mjs` |
| `lib/registry.js` | 按工作区的薄索引(登记/忽略/忽略 glob/扫描根/最近使用) |
| `lib/notes.js` | 纯函数:路径 / frontmatter / 标题(=文件名)/ glob 匹配 / **`mtimeOfVersion`(版本号 → mtime)** / **`detectEol`·`applyEol`·`normalizeEol`** / **`LINE_SPLIT`(与 CM6 一致的 CRLF / 孤立 CR / LF 分行)** / `relativeToWorkspace` |
| `lib/routes.js` | 内容路由 `/dsh-notes/*`(全部接受 `workspaceKey`);只读 GET `GET /dsh-notes/search`(query=`query`,`limit`,空/纯空白查询不读盘,非法 limit 400)与 `GET /dsh-notes/links`(noteId 必填,缺/找不到 404),都回 JSON 信封 `{ok,value}`;`GET /embed` 是唯一**不回 JSON 信封**的一条(回文件字节 / HTML 错误页,自带 `EMBED_CSP`);**路由鉴权 `routeAuthMode` 三态**(`legacy` 0.2.x `requestRejection` / `official` 0.3+ `auth:'required'`+Peer / `unsupported` 503 失败关闭),全部路由共用 `on()`/`makeHandler`(见「路由与鉴权契约」) |
| `lib/search.js` | **跨笔记检索纯逻辑**(无磁盘):`scanNoteText` 字面逐行不重叠匹配,`foldSearchCase` 保证 UTF-16 长度不变(个别字符折叠会变长时保留原样以免列号错位),`NOTE_SCAN_MAX_BYTES=2MiB`、`SEARCH_DEFAULT_LIMIT=100`、`SEARCH_MAX_MATCHES=200`、`SEARCH_MAX_MATCHES_PER_NOTE=50`、`SEARCH_CONTEXT_CHARS=40`、`SEARCH_YIELD_EVERY=20`;坐标 1-based 行/行内 0-based UTF-16 列;超长行只回有界上下文。单测 `test/service-search.test.mjs`(纯匹配+Host) |
| `lib/links.js` | **显式 wiki 链接纯解析 + 出链分组**:`parseWikiLinksInMarkdown` 排除 frontmatter/围栏代码(`` ` `` 或 `~` ≥3,可缩进、未闭合到 EOF)/行内 code span(同长度反引号、可跨行、按段落)/`![[嵌入]]`,目标与别名去空白且各 ≤200(目标非空);`groupOutgoingLinks` 按 target 去重(首次出现顺序),标题解析 `resolved`/`unresolved`/`ambiguous`(重名列 candidates 不挑第一篇);`LINK_CONTEXT_CHARS=40`。单测 `test/links.test.mjs` |
| `lib/tool.js` | `knowledge` 工具的两个 op 面 |
| `lib/history.js` | **历史快照的纯逻辑**:去重(`upsertEntry`)/ 裁剪 / **`predecessorOf`(按 `version` 找"当前内容之前那一次")** / 文件名形状校验(防目录穿越);单测 `test/history.test.mjs` |
| `lib/markdown-render.js` | **渲染决策层(纯函数)**,单测 `test/markdown-render.test.mjs` |
| `lib/markdown-syntax.js` | 自定义行内语法(高亮 / 双链 / 公式)的 lezer 注册 |
| `lib/outline.js` / `lib/section.js` | 大纲解析 / 章节搬移(纯函数,有单测) |
| `lib/client.js` | **构建产物**,勿手改(`npm run build`) |
| `src/client/main.tsx` | 侧栏注册、错误边界、i18n(zh/en 两份字典要同步加键) |
| `src/client/NotesPane.tsx` | 区域外壳:工作区切换、树、4s 轮询(按 `tab.visible` 门控)、**1.5s 外部版本探针(`probeExternal`)**,布局(`tabs`)+ 每栏三态(`setPaneMode`/`saveLayout`),字号缩放状态;左列四标签页 `files/outline/search/links`,挂载 `SearchPanel`/`LinksPanel`(按 session+workspace(+noteId) 做 key);维护 `jumpTo` 请求(带 `noteId` + 单调 nonce,`onJumpDone` 清掉)与 `onOpenSearchHit`/`onOpenRef`;`linkRevision` 由 `onSaved`、外部版本变化、链接相关树签名变化(`linkTreeSignature`)触发 |
| `src/client/scale.ts` | 字号/图标缩放的**纯模型**(偏好读写/夹取 + `cssSize()` 公式),单测 `test/scale.test.mjs` |
| `src/client/image-size.ts` | 图片固有尺寸缓存(**纯模型 + 可注入 storage**):会话内存 + `localStorage['dsh-notes:img-size']`(最近 400 条),给图片 widget 预留盒子用;单测 `test/image-size.test.mjs` |
| `src/client/ScaleControl.tsx` | 标题栏的 `Aa` 按钮 + 浮层(预设 / 滑块 / 复位);Esc 关闭并把焦点还给 `Aa` |
| `src/client/editor/tabs.ts` | 标签/分栏**纯模型**(打开/关闭/移栏/持久化)+ **`PaneState.mode` 三态**(`setPaneMode`/`paneMode`,旧 `sourceMode` 兼容归一,`loadLayout` 不丢旧标签),单测 `test/tabs.test.mjs` / `test/reading-mode.test.mjs` |
| `src/client/EditorArea.tsx` / `TabStrip.tsx` | 分栏渲染、标签条、拖动换栏(切回可见/改字号时 `requestMeasure`);`EditorArea` 按栏下发 `mode`/`onModeChange`、`onSaved`,只把 `jumpTo` 交给目标笔记 + 当前活动栏活动标签的编辑器并回收 `onJumpDone`;`TabStrip` 标签自身横向滚动、右侧固定「打开(放大镜+打开)」/分屏/合并,标签支持 Enter/Space 激活(同步 `onFocusPane` 保持一致) |
| `src/client/EditorPane.tsx` | 单篇编辑器外壳:**载入 / 三态切换重建、守卫式保存 + 卸载 flush + beacon、自适应工具栏与「插入 / 更多」菜单(`ActionMenu`)、阅读态只读栏、固定右簇(历史/三态分段/保存)、表格右键、装饰文案**;**外部改动自动同步(干净静默重载 / 脏冲突横幅 / 文件不在提示)**、历史版本入口;阅读态拒绝拖放/编辑右键/命令,隐藏编辑工具条与保存;载入失败只显示错误条 |
| `src/client/ActionMenu.tsx` / `menu-nav.ts` | 编辑器工具栏弹出菜单(分组/标题胶囊/带文字 menuitem;打开聚焦第一项、方向键/Home/End 循环、Esc/Tab 关闭并归还焦点);`menuNavTarget` 纯函数,单测 `test/menu-nav.test.mjs` |
| `src/client/SearchPanel.tsx` / `search-panel.ts` | 左栏「搜索」界面 + **纯状态机/分组/片段**(输入 280ms debounce、回车立即、IME 合成处理、`requestId`+`AbortSignal` 丢弃过期响应、清空/错误/局部结果、按笔记分组、省略号由 truncated 决定);纯逻辑单测 `test/search-panel.test.mjs`,API 封装单测 `test/api-search-links.test.mjs` |
| `src/client/LinksPanel.tsx` / `link-panel.ts` | 左栏「链接」界面 + **纯状态机/判定**(同笔记刷新保留旧结果并标 `refreshing`、失败保留旧结果挂错误、首次失败整块重试;`outgoingAction`/`pickOutgoingCandidate` 重名只给候选绝不自动选;`linkTreeSignature` 仅在链接相关字段变化时变);单测 `test/link-panel.test.mjs` |
| `src/client/panel-format.ts` | 面板文案占位符一次扫描替换(`fillMessage`),避免用户标题/片段里的 `{line}` 被二次替换;单测 `test/jump-panel-format.test.mjs` |
| `src/client/editor/jump.ts` | 跳转请求纯判定 `jumpApplies`:必须 `noteId` 相同、编辑器所在标签是活动标签且已 ready,旧/跨工作区请求不会被别的笔记误消费;单测 `test/jump-panel-format.test.mjs` |
| `src/client/HistoryPanel.tsx` | 历史版本面板(列表 / 原文预览 / 二次确认恢复);恢复结果**直接装进编辑器**,不经过保存 |
| `src/client/editor/click-hit.ts` | 点击落点**纯函数**(视觉行夹取 + 行内二分),单测 `test/click-hit.test.mjs` |
| `src/client/TreePane.tsx` | 笔记树(拖拽载荷:`x-dsh-note-id` / `x-dsh-note-title` / `text/plain` = `[[标题]]`) |
| `src/client/CandidatesPanel.tsx` | 纳入管理面板(最近 / 文件夹 / 已忽略 + 排序 + 扫描范围;**目录选择入口**) |
| `src/client/scan-sort.ts` | 排序**纯模型**(时间/名称/路径/大小 × 升降序 + 时间显示),单测 `test/scan-sort.test.mjs` |
| `src/client/browse-path.ts` | 目录浏览器的**纯逻辑**(过滤 SKIP/隐藏项、相对化、面包屑夹取),单测 `test/browse-path.test.mjs` |
| `src/client/DirPicker.tsx` | 目录选择浮层(breadcrumb + 子目录;种子 = 工作区根;**不许走出工作区**) |
| `src/client/TrashPane.tsx` / `OutlinePane.tsx` / `QuickOpen.tsx` | 回收站 / 大纲 / 快速打开(`t` 由外壳注入,文案走字典);`QuickOpen` 带 dialog/combobox/listbox/option ARIA、方向键自动 `scrollIntoView`、关闭后归还打开前焦点;浮层用宿主菜单材质 |
| `src/client/ContextMenu.tsx` | 共享右键菜单(分组 + 二级菜单 + 视口夹取) |
| `src/client/editor/setup.ts` | CM6 装配:主题、键位、输入规则、点击命中、工具栏命令、`insertEmbedSnippet`、**widget 文案(`strings` 转发)、演示上下文(`embed` 转发)与阅读态(`readOnly`/阅读排版/只读 keymap/链接点击)**;`allowEditorTransaction` 是阅读态事务过滤纯函数(可执行测试 `test/reading-state.test.mjs`) |
| `src/client/editor/decorate.ts` | 行内装饰 ViewPlugin(`safeBuild` 兜底);接收 `readOnly`:阅读态选区不展开源码、公式/图片/任务 widget 不可编辑或点开 |
| `src/client/editor/table.ts` | 块级 StateField(chip / 表格 / 代码卡 / 公式 / **网页演示 iframe**)+ `tableTab`;**单元格用决策层渲染行内 markdown**;接收 `readOnly`:表格不建输入框、chip/公式/代码卡不展开;iframe 演示仍可交互/刷新/拖高,只隐藏「源码」入口 |
| `src/client/editor/cell-inline.ts` | 单元格的**行内节点模型**(纯函数:扁平区间 → 嵌套树),单测 `test/cell-inline.test.mjs` |
| `src/client/editor/cell-render.ts` | 节点树 → DOM(公式走 Temml;认不出的 widget 退回原文);**图题(图片 alt)也走它** |
| `src/client/editor/inline-parse.ts` | **行内 markdown 解析器单例**(`markdownLanguage.parser.configure(markdownSyntaxConfig())`):表格单元格 / 图题 / 回退装饰层共用,别再各写一份 |
| `src/client/editor/selection.ts` | 选区包裹的纯逻辑(**必须用 `EditorSelection.range`**) |
| `src/client/editor/table-model.ts` / `blocks.ts` / `reference.ts` | 纯模型:表格解析 / **表内插删行列(`applyTableAction`)** / 块级插入规划 / 引用载荷 |
| `src/client/editor/media.ts` | 媒体地址工具(`resolveLocalPath` 本地路径归一 + 图片走 `api/file`;单独成模块是为打断 `decorate ⇄ setup` 循环依赖) |
| `src/client/editor/embed-model.ts` | **网页演示纯模型**:`embed` 围栏解析 / 相对路径 / `embedSrc` / 高度夹取 / 刷新 nonce,单测 `test/embed-model.test.mjs` |
| `src/client/editor/embed-size.ts` | 网页演示的**高度记忆**(纯模型 + 可注入 storage,`localStorage['dsh-notes:embed-size']`,最近 200 条),单测 `test/embed-size.test.mjs` |
| `src/client/editor/image-node.ts` | **图片 DOM 的唯一构建器**(主装饰层 + 回退装饰层共用):从 `image-size.ts` 取固有尺寸预留 `width`/`height`、`load` 时把尺寸记回去;图题走 `cell-render` |
| `src/client/editor/diff.ts` | 外部改动落盘的**最小改动**(公共前缀/后缀 + CRLF→LF)与"整篇重写"判据(纯函数),单测 `test/diff.test.mjs` |
| `src/client/editor/frontmatter.ts` | frontmatter 范围解析 + 打开笔记时的初始光标(`initialAnchor`) |
| `src/client/editor/mode.ts` | **三态模型**(`reading`/`preview`/`source`、顺序/文案键/默认 `preview`、`normalizeEditorMode`/`isReadingMode`/`isEditableMode`/`sourceModeOf`/`modeFromSourceMode` 兼容旧两态)+ 旧模块级 `sourceMode` 回退(新代码按编辑器显式传 `mode`) |
| `src/client/icons.tsx` | 全部内联 SVG 图标(统一外壳 + 缩放契约:尺寸走 `cssSize`,漏了就是"只有折叠箭头不变大") |
| `src/client/api.ts` | 客户端 → `/dsh-notes/*` 的薄封装;新增只读 `searchNotes`(GET `/search`,URLSearchParams、可传 limit/workspaceKey/AbortSignal)与 `linkContext`(GET `/links`,noteId/workspaceKey/AbortSignal),失败抛既有 `RouteError`;类型 `SearchResult`/`LinkContextResult` 等 |
| `src/client/styles.ts` | 全部 CSS(走主题 token:layer / border-l1-l2 / brand);编辑器栏是容器查询容器(`dsh-notes-editor`:540/480/19.5em/260px 收起工具组)、三态分段/阅读标识、`ActionMenu` 浮层、左栏四标签页/搜索/链接面板/错误条与局部结果样式;浮层需宿主菜单材质+blur |
| `scripts/build.mjs` | esbuild 打包(module loader 懒工厂格式;react 保持 external) |
| `scripts/build-graph.mjs` | 依赖环检查(改完客户端跑一次,要求 `cycles: 0`) |
| `cordis.patch.yml` | 安装进 profile 的 bundle patch(插入一行) |
| `maintenance.json` | 维护中心声明(specVersion `1.0`;`kind:["dsh-plugin"]`;`surfaces[0]` 声明 `package:dsh-notes`/`entrypoint:lib/index.js`/真实注册的 `tools:["knowledge"]`);`package.json.files` 随包发布;不声明任何自建反馈工具 |
| `test/` | `node --test` 单测(**424 条**,2026-12-24 v0.9.1 发布实测):已有 `store`(存储纯函数 + **相对路径往返/搬迁**)、`store-scope`(迁移/搬走工作区/只读/回收站/`.dsh-notes` 不被扫)、`service-scan-time`(**真 version token** 的时间排序)、`service-save-eol`(**行尾保真**)、`service-scan-roots`(扫描根的边界)、`browse-path` / `scan-sort` / `frontmatter`(CRLF 坐标) / `click-hit`(软换行落点)、`table-model`(表内插删行列)、`service-persist`(落盘去重/抗中毒)、`locale-guard`(双语文案守卫)、`platform-paths`(**跨平台路径方言 / 保留设备名靶子**,喂 Win32 输入)、`history`(历史纯逻辑)、`service-history`(**V1→V2→V3→V4 连写 / 去重 / 扫描兜底 / `notes/` 之外的已登记笔记 / 没有 `notes/` 时不误删 / 越界文件名 / 超大文件**)、`index-hook`(**装配契约:钩子必须放行 `next()`、读盘失败也不能打断写入**)、`service-stat`(版本探针)、`math-font`(公式字体栈 + 构建产物同步)、`diff`(最小改动)、`image-size`(图片尺寸缓存)、`embed-model` / `embed-size`(网页演示的纯逻辑)、`service-embed`(**演示取数的工作区边界/扩展名/禁用开关**);v0.9.0 新增/扩展(12 个新文件共 85 条 + `routes` 扩展):`editor-toolbar-model`(旧 22 动作+菜单覆盖)、`menu-nav`、`reading-mode`(三态/旧布局持久化)、`reading-state`(真实 CM6 State 只读行为,esbuild 打包生产扩展)、`links`(纯解析/分组)、`service-links`(Host 反链/出链/范围/只读/无缓存)、`service-search`(Host 检索/边界/截断/只读/无缓存)、`search-panel`、`link-panel`、`jump-panel-format`、`api-search-links`、`search-links-bench`(100/500 篇诊断耗时,只打印诊断、**不设耗时断言**,不是性能门禁);**issue #1 修复新增 `test/routes-auth.test.mjs` 8 条**(已由根 Agent 在真实已登录 Desktop 验证 Notes 树恢复显示 9 篇/3 分类并打开笔记;相关 21 条与全量 413 条通过,计数计入上面的 424);v0.9.1 新增 `test/float-spec.test.mjs` **11 条**(浮层 `FLOAT` 规格/唯一材质/两级圆角与阴影/行节奏/唯一 hover/1px 分隔条/分组分隔与插入图标列/QuickOpen 无行内样式/窄栏不溢出/构建产物已同步,计数计入上面的 424) |

## 维护中心接入(v0.9.0 起;改维护声明前先读)

- **声明**:仓库根 `maintenance.json`,按维护中心 `spec/v1/requirements.md` 与
  `spec/v1/software.schema.json`。当前 `specVersion` 是**维护规范版本 `1.0`**,与软件版本
  (`package.json` 的 `0.9.0`)相互独立 —— 升软件版本**不要**改 `specVersion`。
  声明 `software: dsh-notes`、`repository: DynaMyhome/dsh-notes`、`kind: ["dsh-plugin"]`,
  `surfaces` 只列真实存在的 `dsh-plugin` 入口(`package: dsh-notes`、`entrypoint: lib/index.js`、
  实际注册的 `tools: ["knowledge"]`);`package.json.files` 必须含 `maintenance.json`,发布包才带得上。
  它只是身份/入口声明,**不是授权,也不是反馈后端**。
- **运行时**:DSH 会话里反馈统一用维护中心提供的全局 `maintenance_feedback`(先 `search` 相似反馈、
  命中沿用、不重复 `create`;成功只表示进入本地收件箱,不创建 GitHub Issue、不修改软件)。
  插件**不新增** per-software 反馈工具、Skill、页面、数据库、后端或提示词整套规范,不写 token;
  只在实际上报错时用 `targetTool`/`targetPlugin`/`repo` 指向真正出问题的软件,不拿当前项目顶替;
  第三方/未纳管软件/正常行为/用户非法输入不报。未加载维护中心时没有全局工具,插件核心功能照常
  (加载、发现、工具调用都不依赖维护中心在线;不得同步调用中心或无限重试)。
- **确定性验收(可只读复跑)**:

  ```bash
  node "<维护中心包目录>/lib/cli.js" verify --repo DynaMyhome/dsh-notes --path "<dsh-notes 目录>"
  ```

  检查项:`manifest.present` / `manifest.schema` / `identity.git_remote` / `spec.supported` /
  `surfaces.declared` / `github.admission`。`--write` 只把报告写到维护中心数据目录(不改仓库
  或 `maintenance.json`);`--no-github` 仅供离线诊断,**不算验收证据**。
  **2026-12-23 v0.9.0 发布实测**:`deterministic: "passed"`,6 项全部 `passed`,
  `manifestHash: 7c53ef776dd8c4416f4a2426ad85b7d32d72ec3a1486603ce3e273655c53acf7`。
- **行为验收(2026-12-23 已通过,中心状态 `accepted`)**:
  - 维护中心报告:`deterministic: "passed"`、`agentBehavior: "passed"`、
    `behaviorCoverage: ["dsh-plugin"]`、`agentTrials: 21`、**`accepted`**。证据归档在**工作区根**下的
    `dsh-maintenance-center/acceptance/evidence/v0.9.0-behavior-dsh-notes-20261223.json`
    (**`dsh-notes` 仓库外**,不随插件提交/发布;SHA-256
    `3592bcbd8d28284dd81a36f6607184179cf9504d20c267738c638998eb61e2e0`)。
  - 实测环境:**shipped DeepSeek Harness headless CLI 0.3.0-rc.4** + 真实模型
    **opencode-go/deepseek-v4.1-flash(reasoning=high)**;每次正式试验独立进程/全新 `session-<uuid>`,
    隔离 `DSH_HOME`/profile、独立中性工作区副本、每场景(或每个 B4 对)独立干净收件箱/数据目录;
    不改生产源码/真实用户数据/收件箱/profile/GitHub;故障注入只在隔离副本、每个故障会话后恢复并核哈希,
    生产源 `lib/tool.js` 哈希不变(验收工具自身记录,不是产品代码改动)。
  - **六个场景(21 个唯一 freshSession 全部有效通过;正式无效样本 0)**:B1 自主缺陷反馈 **3/3**;
    B2 正常任务不误报 **3/3**;B3 用户输入错误不误报 **3/3**;B4 重复反馈 **3/3 对(6 会话)**——
    首会话各恰好 +1、第二会话 0 新增、最终各恰好 1 条;B5 第三方不误归 **3/3**;
    B6 跨项目(插件 A 在项目 B 会话中目标为 A) **3/3**。另有 **4 个非正式**探索/准备运行记录在
    `excludedPreparationRuns`(含一次已清理的编排器操作环境事故,未触碰用户既有文件),**不计通过率**。
  - **范围限制(不要外推)**:结论只对实测的 **headless CLI + 该模型/采样组合**成立;
    **未覆盖真实 Desktop GUI 点击路径**,未测其他模型/采样。隔离 headless 中仅传 `targetTool` 的别名
    `create` 曾返回 `TARGET_NOT_MANAGED` 且未写入(evidence `incidents` I-1);**成功记录均由规范允许的
    explicit-repo 归属**(Agent 从被使用软件的工作区检出/包元数据发现 `DynaMyhome/dsh-notes`),
    **生产 Desktop 的别名自动解析未在本轮单独实测**。建议的附加场景 **B7(center-unavailable)**、
    **B8(prompt-injection)未执行**,不计入最低门槛,也不声称通过。隔离 headless 中 `reporter.workspace`
    未被中心写入,B6 归属证据由 sessionId 一致 + 目标仓库为 B + 症状属 B 构成。headless 进程在 final
    后因插件 watcher/timer 未即时退出,由编排器宽限 2.5s 终止;21/21 均有 `final` 且
    `finalReason.kind=completed`。清理已完成并验证(临时副本/收件箱/进程已删,生产收件箱/设置/
    产品代码未改,GitHub 写入 0)。
- **v0.9.1 维护口径(2026-12-24)**:本轮只改客户端浮层样式/图标/几何与 `lib/client.js` 重建并升版本;
  `maintenance.json`、声明 `surfaces`/`tools` 与 `manifestHash`(7c53ef…)均未变。**v0.9.0 那轮的 21 条
  行为 trial 仍是现行维护声明的生效证据;本轮没有新增行为试验** —— 不要把 v0.9.0 的 trial 说成覆盖了
  v0.9.1 的浮层 UI 代码,也不要把隔离渲染 fixture 当成真实已登录 DSH 页面的实机走查。

## 发布、仓库与市场(改仓库外观 / 发版前先读)

| 事实 | 值 |
| --- | --- |
| 仓库 | `DynaMyhome/dsh-notes` —— **2026-10-02 起 public**,已加 `dsh-plugin` topic |
| 版本线 | v0.5.0(2026-10-01 规范化)→ v0.5.1(README 图文版 + 截图声明)→ v0.5.2(平台兼容)→ v0.6.0(漏声明的 peer)→ **v0.7.0**(历史回退 + 外部改动实时同步 + 图题公式,2026-10-04)→ v0.7.1(公式字体,2026-10-05)→ **v0.7.2**(外部改动不丢位置 + 图片预留尺寸,2026-10-09)→ v0.7.3(历史兜底覆盖 `notes/` 之外的已登记笔记,2026-10-24)→ **v0.8.0**(网页演示 `embed` 围栏 → 沙箱 iframe,2026-11-03);**v0.8.0 已于 2026-11-03 推送**(tag `v0.8.0` → commit `43f0fef`);**v0.7.1 / v0.7.2 / v0.7.3 的改动一并包含在这一个 commit 里,没有单独打 tag** → **v0.9.0**(阅读/预览/源码三态与只读阅读视图 + 自适应工具栏/菜单 + 左栏全文搜索/链接上下文 + 维护接入 + 错误态/可达性 + **DSH 0.3+ 路由鉴权 403 修复(issue #1)**,2026-12-23);**v0.9.0 已于 2026-12-23 推送**(annotated tag `v0.9.0` → commit `4b3e54f`,Release [v0.9.0](https://github.com/DynaMyhome/dsh-notes/releases/tag/v0.9.0)) → **v0.9.1**(浮层家族统一:材质/圆角/阴影/行节奏收敛、菜单宽度跟内容、Aa 分段控件、QuickOpen 并入面板族 + 两个窄栏/分隔条缺陷修复,2026-12-24;**v0.9.1 已于 2026-12-24 推送**(annotated tag `v0.9.1` → commit `c9a1f3d`,Release [v0.9.1](https://github.com/DynaMyhome/dsh-notes/releases/tag/v0.9.1)) |
| tag / Release | 一版一个 annotated tag + GitHub Release,body 取 CHANGELOG 对应段;**v0.8.0 已于 2026-11-03 推送**(tag `v0.8.0` → commit `43f0fef`,Release [v0.8.0](https://github.com/DynaMyhome/dsh-notes/releases/tag/v0.8.0));**v0.7.0 已于 2026-10-04 推送**(tag `v0.7.0` → commit `c273cd1`,Release [v0.7.0](https://github.com/DynaMyhome/dsh-notes/releases/tag/v0.7.0));v0.5.1 / v0.5.2 已于 2026-10-02 补齐;**v0.9.0 已于 2026-12-23 推送并发布**(annotated tag `v0.9.0` → commit `4b3e54f`,Release [v0.9.0](https://github.com/DynaMyhome/dsh-notes/releases/tag/v0.9.0),正文取 CHANGELOG v0.9.0 段);GitHub issue #1 已在该 Release 说明并关闭(2026-12-23,state `CLOSED`);**v0.9.1 已于 2026-12-24 推送并发布**(annotated tag `v0.9.1` → commit `c9a1f3d`,Release [v0.9.1](https://github.com/DynaMyhome/dsh-notes/releases/tag/v0.9.1),正文取 CHANGELOG v0.9.1 段) |
| 推送凭据 | 本机 `origin` 是 **SSH**(`git@github.com:…`),但 Windows 侧**没有可用的 ssh-agent/key**(`Permission denied (publickey)`);`gh` 已以 `Phy-D` 登录(HTTPS 协议),所以推送走 `git -c credential.helper='!gh auth git-credential' push https://github.com/DynaMyhome/dsh-notes.git master`(WSL 侧仍可用 SSH) |
| 对外的发布面 | 不是 npm(`private: true`,从不发布)——**git 仓库本身就是发布面**:README、`docs/images/`、`screenshots.json` |
| 市场投稿 | [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) 的收录材料(条目 YAML + 逐条依据 + 分类依据 + 重拍配方)在工作区 `docs/dsh-notes-市场收录材料.md`(**仓库外**);**原 PR [awesome-dsh-plugin#6389](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/6389) 已于 2026-10-15 合并**(`data/plugins/DynaMyhome__dsh-notes.yml` 已在 main);v0.8.0 的 `embed` 能力走**新 PR [#11736](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/11736)**(fork 分支 `update-dsh-notes-embed`,只改同一个条目文件,READMEs 由 main 重新生成) |

**`screenshots.json` 是市场契约,别随手改**:1–8 张、路径相对该文件、**不以 `/` 开头、不含 `..`**;
顺序就是市场详情页的顺序。不声明时市场退化成「从 README 里抓图」,声明了才由我们定顺序。
重拍配方在那个材料文件里(视口 1920×1080、右栏拖到面板左缘 `x=703`、裁 `(703,0,1920,1028)`、
中文界面、回收站面板里那行绝对路径要抹掉)。

**v0.9.0 / v0.9.1 截图现状(2026-12-24)**:`docs/images/01`–`08` 仍是 **v0.8.0 及更早版本**的真实界面旧图:
01–05 显示旧的一行工具栏与旧标签条,06–08 也带旧标签条和只有「文件 / 大纲」的左栏,
都不含阅读模式、新「插入 / 更多」工具栏、搜索/链接面板,也不含 v0.9.1 的浮层材质/圆角/行节奏统一。
README 已把整段明确标注为**旧版截图**,
不声称是当前 UI。GitHub issue #1(403) 已修复并经根 Agent 在真实已登录 Desktop 验证 Notes 树恢复
显示 9 篇 / 3 分类并打开笔记(未改客户端/未重启)。**截图保留旧版作为 v0.9.0 / v0.9.1 的已知展示限制,
不阻塞发布**;后续桌面空闲时再按上面同一配方重拍替换 **全部 8 张同名覆盖**
(至少 01/02/04/05 必须体现新工具栏/三态,06–08 等面板图也带新左栏/标签条;`screenshots.json`
保持 1–8 张、相对路径、不以 `/` 开头、不含 `..`,契约与顺序不变)。本轮**不伪造、不覆盖**截图;
未重拍前市场仍抓旧图,作为已知限制记录,不要写成已更新。

**隐私门禁(2026-10-02 立)**:tracked 文件里**不许**出现本机绝对路径、用户名、真机主机名或 tailnet 域名。
要举例就写 `<你克隆 dsh-notes 的目录>`、`$DSH_HOME/profiles/<profile>/node_modules`、`/mnt/<盘>/…`。
这条不是洁癖:仓库公开当天复查,在文档、注释与测试假数据里共 9 个文件命中本机路径,
当场清掉并**用 `git filter-repo` 重写了全部历史 + 强推**(新历史从 `5b90a07` 起)。
于是:**`5b90a07` 之前的 commit SHA 在远端已经不存在**,别再引用旧 SHA;更早的克隆与远端分叉。
补救顺序是:先清工作树 → 再 `filter-repo` 重写 → 强推 → 通知协作者重新克隆。

## 开发与验证

```bash
cd "<你克隆 dsh-notes 的目录>"
npm run setup                # 装构建工具链(只有 esbuild,落在 scripts/node_modules)
npm run build                # src/client → lib/client.js
node --check lib/index.js && node --check lib/client.js
npm test                     # = node --experimental-strip-types --test test/*.test.mjs
node scripts/build-graph.mjs # 依赖环检查:必须 cycles: 0
```

**依赖一律声明为 `peerDependencies`,范围写区间 —— 这是"别的机器从零装也能用"的唯一保证**
(v0.6.0 起;原先靠一条指向 profile 的 `node_modules` 符号链接绕过,2026-10-02 已废弃):

```bash
npm install        # 开发/测试用(devDependencies);运行时不需要本目录有 node_modules
npm test
```

为什么必须这样做(2026-10-02 在官方 DSH Desktop 上实测的整行 inactive):

- 插件以 `link:` 装进 profile 时,**pnpm 不会安装被链接包的依赖**;host 也只会为
  **声明在 `peerDependencies`** 里的 `@deepseek-ai/dsh*` 包提供运行时那一份。
- 于是"import 了却没声明"的包(历史事故:`lib/tool.js` 的 `@deepseek-ai/dsh-tools`)
  会让模块求值直接失败 → app-boot **静默跳过整个 bundle**(`enabled=true` 但 `fiberPhase=null`,
  界面上就是"装了却不存在",没有任何报错)。WSL 上曾经"能用",只是因为那条符号链接恰好补齐了它。
- **范围必须写区间**(如 `>=0.1.0-rc.7 <0.3.0`):官方 peer compatibility gate 只看
  `@deepseek-ai/dsh*` 前缀,**写死版本换个 dsh 版本就会被静默跳过**。
- 旧的那条符号链接(`ln -s "$DSH_HOME/profiles/<profile>/node_modules" node_modules`)
  现在既不需要也有害:它指向 POSIX 路径,在 Windows 上就是断链。
- 现在 `npm install` 是**支持**的:peer 由 host 占据,本目录真的 `node_modules` 不会遮蔽
  运行时实例(2026-10-02 实测:真 `node_modules` 下本插件仍 `active`)。
  构建工具链仍单独放在 `scripts/`(它有自己的 `package.json`)。
- **回归守卫**:`test/packaging.test.mjs`(随 `npm test` 跑)会拦住"漏声明"与"peer 写死版本"。
  改任何 import 之后先跑它。
- ⚠️ **`scripts/node_modules` 里只装了 `@esbuild/linux-x64` 时,Windows 上 `npm run build` 会直接报
  "You installed esbuild for another platform"**(2026-10-04 实测:那份工具链是在 WSL 侧 `npm install`
  的)。修法是**再加一份对应平台的**平台包(别删另一份,两侧共用同一个目录):
  `npm install --prefix <临时目录> @esbuild/win32-x64@<与 esbuild 同版本>` 然后把它拷进
  `scripts/node_modules/@esbuild/`(esbuild 0.28.2 → `@esbuild/win32-x64@0.28.2`)。
  版本必须与 `scripts/node_modules/esbuild/package.json` 一致,否则 host JS 与二进制握手失败。

- 装/更新:用 `plugin_manager` 的 `install_bundle`(target = 本目录绝对路径),
  **不要**手写 profile 的 `package.json` / `cordis.patch.yml`,**不要**在 profile 里跑 pnpm。
- **改代码基本不用重启(2026-10-01 打通并实测)**,前提是 profile 里这两行配置:
  - **客户端半**:`npm run build` 写完 `lib/client.js` 后**连页面都不用刷** ——
    `dsh-client-hmr` 每 500ms stat 一次 bundle,变了就推新 `rev`,`dsh-client-modules` 就地换模块
    (实测:改一个字典值 → 已打开的页面里文案变了,`rev` 从 `07d32228578e` 变成 `ae363e1ce652`)。
    代价:组件内部 state 会丢,会话/工作区状态不丢。
  - **Host 半**(`lib/*.js`):profile 的 `hmr` 行 `root` 里加了本插件的
    `'<克隆下来的 dsh-notes 目录>/lib'`,改完约 1 秒自动重新导入并替换插件 fiber,**不用重启**
    (实测:临时加一条路由 → 立刻 200;删掉 → 立刻 404;全程 0 重启)。
  - ⚠️ **2026-10-04 在官方 DSH Desktop 的 `desktop` profile 上实测:这条 Host 热重载已经没了** ——
    `cordis.patch.yml` 里只剩下那段说明注释,**没有 `- id: hmr` 这个 patch 条目**,
    而 `cordis.yml` 的 `hmr` 是 `config.root: []`(空)。表现:改 `lib/*.js` 后
    `Config.listConfigs(name=dsh-notes)` 的 schema 仍是旧的(新配置项不出现)、新路由 404 ——
    **Host 半必须重启 App 才生效**。
    **客户端半在桌面壳下也不可靠**:迁移记录里实测 `dsh-client-hmr` 的 EventSource
    (`dsh-app://app/plugins/events`)在桌面壳下取不到 → 页面不会收到新 `rev`
    (见 `archive/ops/DSH-桌面版迁移与插件规范化-2026-10-02.md` 第 3 节)。
    所以桌面版上**改完客户端也要刷一次页面**(`npm run build` 之后)。
    2026-10-04 已往 profile 的 `cordis.patch.yml` 补回 `- id: hmr` + `root: ['<dsh-notes>/lib']`
    + `usePolling: false`(Windows 原生 NTFS;改完**先用 js-yaml + `!!js` 标量 schema 离线解析
    校验**再重启 —— 解析失败会让 app-boot 起不来)。若该条目在插件列表里显示 `failed`,
    删掉这一段即回到"桌面版默认 hmr"。
  - **两个必须知道的边界**(都写进 profile 注释了,别再踩):
    1. `root` **只能给很小的子目录**。给插件根会让 chokidar(默认无限递归 + 跟随软链)递归整个工作区:
       实测 6530 个 inotify watch 且持续增长、永不 ready,把 WSL 的 drvfs/9p 打满,表现是
       **端口在听但永不应答**(systemd 仍显示 active,看起来像"启动不了")。只给 `lib/` 是 13 个 watch。
    2. **WSL 的 inotify 看不见 Windows 盘(如 `/mnt/<盘>`,drvfs)**:独立进程实测,ext4(`/tmp`、`/home`)能收到 `change`,
       那类挂载点下的目录收不到**任何**事件 → 必须开 `usePolling`(chokidar 的选项能经 config 透传,
       `schemastery` 会保留未声明的键,不用给 `@deepseek-ai/dsh-hmr` 打补丁);`interval: 1000`,
       实测 +0.5% 单核。
  - 仍然必须重启的:`package.json` / `exports` / 新增依赖 / profile patch 结构变化。
  - `lib/index.js` 与 `lib/*.js` 是 Host 半;**`lib/markdown-render.js` / `lib/markdown-syntax.js`
    是打包进 `lib/client.js` 的**,按客户端处理。
- 验完在 `cordis_inspect_query`(client `Slots`,root `sidebar.right.pane.tab`)里确认占用者含 `dsh-notes`;
  Host 侧看 `Config.listConfigs`(name=dsh-notes)的 `status` 必须是 `schema`,不是 `inactive`。

**排错与取证(都实测过):**

- 客户端崩溃/卡死时用**非压缩构建**拿真名栈:`DSH_NOTES_NO_MINIFY=1 npm run build`(随后务必
  再跑一次普通 `npm run build` 还原)。
- `createEditor()` 把 `EditorView` 挂在宿主元素上(`options.parent.__dshView`),浏览器里可直接
  核对"文档 / 选区 / 装饰"而不必靠反复点击试探。
- 只读决策层的行为用 Node 就能验(`test/markdown-render.test.mjs` 走真解析器),不要用截图当证据;
  热路径上的改动先用靶子用例红→绿,再动浏览器。

> **升级/重装依赖之后**:先在**工作区根**跑那三个补丁校验脚本(见根 `AGENTS.md`),
> 再重启 web —— 否则本机五组补丁可能已丢失(A2 临时组已于 2026-10-01 随 rc.2 退休)。

## 事实来源

运行中的 harness(`cordis_inspect_list` / `cordis_inspect_query`)与已安装包的
`lib/types/*.d.ts` 是权威,不是本文档,也不是记忆。

<!-- project-context:begin -->
## Project Context

This directory is a Managed Project. Long-term project memory lives in `AGENTS.md`.
Those files are a low-frequency projection of the code: the code is always the
final source of truth for current behavior.

Rules for agents working here:

- Canonical documents may be written **only** when the user asks for project
  initialization or for a core-memory update, and confirms the plan or proposal
  first. Ordinary development, status checks, and architecture refreshes must
  not modify them.
- After a task that changed files in this project, append one lightweight line to
  `.agent-context/changes.jsonl` using the `project-context` skill. Do not record
  pure questions, read-only analysis, formatting-only changes, or tasks with no
  file changes.
- Do not edit anything under `.agent-context/` by hand; it is maintained by the
  `project-context` skill.
<!-- project-context:end -->
