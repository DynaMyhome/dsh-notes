/**
 * dsh-notes — Client 半。
 *
 * P0 只做两件事:
 *   1. 注册右侧栏 tab 类型 `notes`(并在官方 guide 页留一枚入口胶囊);
 *   2. 把区域外壳注册进 `sidebar.right.pane.tab`,键 = 本包 id。
 *
 * 位置决定(实测依据):DSH 左栏只有一个内容区且已被 ui-workspace 独占,
 * 插件可用的加法插槽是右栏的 `sidebar.right.pane.tab`。因此笔记树与编辑区
 * 都放进这一个 tab 内部分栏,中央对话永不被遮挡。
 */

import React from 'react'

import { NotesPane } from './NotesPane'
import { IconNote } from './icons'
import { CSS } from './styles'

/** 本包名(= 模块加载器里的注册 id)。 */
const PKG = 'dsh-notes'
/** tab 类型身份:同时是 `sidebar.right.pane.tab` 的键。 */
const ID = 'dsh-notes'
/** tab 类型判别符:`ctx.sidebarRight.openTab('notes')` 用它。 */
const KIND = 'notes'
/** 文案命名空间。 */
const NS = 'dshNotes'

const ZH: Record<string, string> = {
  'tab.title': '笔记',
  'tab.guide': '打开笔记区域:左侧笔记树(分类 / 未归类),右侧 Markdown 编辑器。',
  'tree.collapse': '收起笔记树',
  'tree.expand': '展开笔记树',
  'tree.resize': '拖动调整笔记树宽度',
  'tree.title': '笔记树',
  'tree.loading': '读取中…',
  'tree.error': '读取失败',
  'tree.summary': '{n} 篇笔记 · {c} 个分类',
  'tree.empty': '这个工作区还没有笔记。点上方「新建笔记」,或让 Agent 写一篇 md 再登记。',
  'tree.hint': '「未归类文件」是笔记根下存在、但还没纳入笔记树的 md:点一下即可纳入。',
  'notesdir.title': '这个工作区还没有 {p}/ 目录',
  'notesdir.hint': '笔记默认放在 {p}/。你可以创建它,或把工作区里已有的目录(如 docs)设为笔记根 —— 只创建,不会动任何现有文件。',
  'notesdir.create': '创建 {p}/',
  'notesdir.apply': '设为笔记根',
  'notesdir.useExisting': '改用已有目录(工作区相对,如 docs)',
  'notesdir.later': '暂时忽略',
  'status.notesDirCreated': '已创建 {p}',
  'status.notesRootSet': '笔记根已设为 {p}',
  'tabs.close': '关闭标签(中键也可以)',
  'tabs.quickOpen': '快速打开(Ctrl/Cmd+P)',
  'tabs.openShort': '打开',
  'tabs.splitRight': '向右分屏(也可以把标签拖过去)',
  'tabs.moveLeft': '移到左栏',
  'tabs.closeSplit': '关闭分屏(标签并入左栏)',
  'tabs.mergeShort': '合并',
  'ws.switch': '切换工作区(笔记区域可以看别的已登记工作区)',
  'ws.sessionWorkspace': '会话工作区',
  'ws.sessionTag': '当前会话',
  'ws.openPath': '打开其它目录(绝对路径,回车)',
  'ws.backToSession': '回到会话自己的工作区',
  'status.workspaceOpened': '已打开工作区:{p}',
  'tree.unfiled': '未纳入',
  'tree.unfiledHint': '点开「纳入管理」:候选(未标记)/ 杂项 一览,可搜索、多选、批量纳入或忽略',
  'tree.ignoredBadge': '杂项 {n}',
  'menu.unregisterIgnore': '移出并忽略',
  'action.files': '纳入管理(未纳入的 md)',
  'files.title': '纳入管理',
  'files.close': '关闭',
  'files.stats': '笔记 {notes} · 候选 {candidates} · 杂项 {ignored} · 工作区 md {total}',
  'files.search': '搜索路径或文件名…',
  'files.seg.recent': '最近',
  'files.seg.folders': '按文件夹',
  'files.seg.ignored': '已忽略',
  'files.loading': '正在扫描工作区…',
  'files.empty': '没有未纳入的 md',
  'files.emptyIgnored': '没有已忽略的文件',
  'files.rootFolder': '(工作区根)',
  'files.more': '还有 {n} 个…',
  'files.rules': '批量忽略规则',
  'files.dropRule': '删除规则',
  'files.picked': '已选 {n} 个',
  'files.include': '纳入',
  'files.ignore': '忽略',
  'files.restore': '放回候选',
  'files.hint': '勾选后可批量纳入或忽略;忽略只做标记,不动文件',
  'files.hintIgnored': '勾选后可放回候选',
  'files.truncated': '文件过多,已截断',
  'files.scope': '扫描范围',
  'files.addRoot': '加目录(回车)…',
  'files.dropRoot': '不再扫这个目录',
  'files.wholeWorkspace': '整个工作区',
  'files.wholeHint': '扫整个工作区:目录多时很慢(本机实测每目录约 0.3s),会分批续扫',
  'files.scanning': '扫描中:已看 {dirs} 个目录 · {files} 个 md…',
  'files.back': '返回',
  'files.badge': '有 id',
  'files.hadId': '这个文件已有 dsh-note-id:纳入时沿用,跨改名/移动也认得出',
  // 排序(候选/杂项两段共用;时间用 Host 从 provider 版本号里解出的 mtime)
  'files.sort': '排序',
  'files.sortTime': '最近修改',
  'files.sortName': '名称',
  'files.sortPath': '路径',
  'files.sortSize': '大小',
  'files.dirAsc': '升序',
  'files.dirDesc': '降序',
  // 目录选择器(面板内浏览;数据来自官方 uiWorkspace.listDirectory)
  'files.pickDir': '选择目录…',
  'files.pickTitle': '选择要扫描的目录',
  'files.pickHint': '只能选本工作区内的目录;选中后会加进上面的「扫描范围」',
  'files.pickUse': '选择这个目录',
  'files.pickRoot': '整个工作区',
  'files.pickCancel': '取消',
  'files.pickLoading': '正在读取目录…',
  'files.pickEmpty': '这里没有子目录',
  'files.pickTruncated': '目录过多,只列出了前一部分',
  'files.pickOutside': '只能选择本工作区内的目录',
  'files.pickFailed': '目录读取失败:{m}',
  'files.pickUp': '上一级',
  'files.pickPick': '进入该目录',
  'status.included': '已纳入 {n} 篇',
  'status.includedSome': '已纳入 {n} 篇,{m} 篇失败',
  'status.ignored': '已标为杂项 {n} 项(可在「已忽略」放回)',
  'status.unignored': '已放回候选 {n} 项',
  'status.unregisteredIgnored': '「{p}」已移出笔记并标为杂项',
  'tree.collectionHint': '分类(可折叠;把笔记或分类拖到它上面)',
  'tree.refHint': '来自其它工作区:{name}(映射,不是副本)',
  'action.newNote': '新建笔记',
  'action.newCollection': '新建分类',
  'action.rescan': '重新扫描(按 dsh-note-id 重建映射)',
  'compose.note': '笔记标题,回车创建',
  'compose.collection': '分类名,回车创建',
  'compose.ok': '建',
  'status.untitled': '未命名',
  'status.newCollection': '新分类',
  'status.wikiMissing': '没有这篇笔记(不会自动新建)',
  'status.created': '已新建并登记',
  'status.collectionCreated': '已新建分类',
  'status.collectionRenamed': '已重命名分类',
  'status.collectionDeleted': '已删除分类(里面的笔记已上提到上级)',
  'status.collectionUnfiled': '已删除分类(里面的笔记已留为未归类)',
  'status.rootAdded': '已加入扫描范围:{p}',
  'status.registered': '已纳入笔记树',
  'status.moved': '已移动',
  'status.rescanned': '已重新扫描',
  // 重扫回显:告诉用户这次扫描到底改变了什么(以前按钮"看不出用处")
  'status.rescanReport': '扫描完成:md {scanned} 个 · 重绑 {rebound} · 移除 {dropped} · 未纳入 {unfiled}',
  'status.rescanTruncated': '(文件过多,已截断)',
  'status.noSession': '没有会话上下文,无法定位工作区',
  'editor.pending': '编辑器在 P2 接入(CodeMirror 6);现在这里显示选中笔记的路径。',
  'editor.noSelection': '在左侧选一篇笔记。',
  'editor.refFrom': '来自其它工作区:{name}(映射,不是副本)',
  'editor.loading': '载入中…',
  'editor.saving': '保存中…',
  'editor.dirty': '未保存',
  'editor.saved': '已保存',
  'editor.saveFailed': '保存失败',
  'editor.loadFailed': '打不开这篇笔记。',
  'editor.conflict': '文件已被外部修改(Agent / Obsidian / 另一个窗口)',
  'editor.reload': '重新载入',
  'editor.overwrite': '用我的覆盖',
  'editor.synced': '已同步磁盘上的外部修改',
  'editor.externalGone': '这个文件已经不在了(被移走或删除)',
  'editor.chars': '{n} 字符',
  'editor.bold': '粗体',
  'editor.italic': '斜体',
  'editor.highlight': '高亮 ==…==',
  'editor.heading': '二级标题',
  'editor.list': '列表',
  'editor.quote': '引用',
  'editor.code': '行内代码',
  'editor.image': '插入图片',
  'editor.idRestored': '已恢复 dsh-note-id(身份标识不能丢:改名/移动时靠它认人)',
  'editor.saveNow': '立即保存(Ctrl/Cmd+S)',
  'editor.previewMode': '切到源码模式(看到原始 markdown)',
  'editor.sourceMode': '切回预览模式(隐藏标记)',
  'editor.modeSourceShort': '源码',
  'editor.modePreviewShort': '预览',
  'editor.modeReadingShort': '阅读',
  'editor.modeGroup': '阅读、预览与源码模式',
  'editor.modeReading': '阅读模式(只读,不能编辑文档)',
  'editor.modePreview': '预览模式(可编辑,隐藏标记)',
  'editor.modeSource': '源码模式(可编辑,显示 Markdown 标记)',
  'editor.readingBadge': '阅读 · 只读',
  'editor.undo': '撤销(Ctrl/Cmd+Z)',
  'editor.redo': '重做(Ctrl/Cmd+Shift+Z)',
  'editor.headingMenu': '标题级别',
  'editor.toolbar': '编辑工具栏',
  'editor.moreMenu': '更多',
  'editor.moreMenuTitle': '更多编辑与插入命令',
  'editor.insertMenuTitle': '插入链接、图片、表格等',
  'editor.bodyText': '正文',
  'editor.strike': '删除线 ~~…~~',
  'editor.orderedList': '有序列表',
  'editor.taskList': '任务列表 - [ ]',
  'editor.indent': '增加缩进',
  'editor.outdent': '减少缩进',
  'editor.codeBlock': '代码块 ```',
  'editor.hr': '分隔线 ---',
  'editor.link': '插入链接',
  'editor.linkText': '链接文字(留空则用选中文本)',
  'editor.linkUrl': '网址 URL(可留空稍后填)',
  'editor.table': '插入表格',
  'editor.tableHint': '拖动选择行 × 列',
  'editor.tableSize': '{r} 行 × {c} 列',
  'editor.math': '插入公式',
  'editor.mathTex': 'TeX 代码,如 a^2+b^2=c^2',
  'editor.mathInline': '行内公式',
  'editor.mathBlock': '块级公式',
  'editor.wikiLink': '双链 [[笔记标题]]',
  'editor.confirm': '插入',
  'editor.cancel': '取消',
  'tree.into': '归入',
  'tree.before': '插到',
  'tree.after': '插到',
  'tree.topLevel': '放到顶层',
  'panel.files': '文件',
  'panel.outline': '大纲',
  'panel.search': '搜索',
  'panel.links': '链接',
  'panel.tabs': '左栏面板',
  'outline.empty': '这篇笔记还没有标题。写一行 `# 标题` 就会出现在这里。',
  'outline.jump': '跳到第 {n} 行',
  // 跨笔记全文搜索(左栏「搜索」页;只读,见 SearchPanel.tsx / lib/search.js)
  'search.label': '搜索笔记正文',
  'search.placeholder': '搜索已登记笔记…',
  'search.clear': '清空搜索',
  'search.hint': '在当前工作区已登记的笔记正文里做字面搜索(不区分大小写、逐行匹配)。不读取未登记文件、回收站或其它工作区。',
  'search.loading': '正在搜索…',
  'search.empty': '没有找到与「{q}」匹配的内容。试试更短的关键词。',
  'search.emptyPartial': '可读取的笔记里没有找到与「{q}」匹配的内容;另有 {n} 篇未能读取。',
  'search.error': '搜索失败:{message}',
  'search.retry': '重试',
  'search.results': '搜索结果',
  'search.summary': '共 {n} 处命中 · 扫描 {s} 篇笔记',
  'search.truncated': '结果已截断,仅显示前 {n} 条命中。缩小查询范围可看到更多。',
  'search.partial': '{n} 篇笔记未能读取,结果可能不完整。',
  'search.openHit': '打开「{title}」并跳到第 {line} 行',
  'search.hitLabel': '{title}({rel})第 {line} 行:{snippet} 点击打开笔记并跳到这一行。',
  // 当前笔记的链接上下文(左栏「链接」页;只读,见 LinksPanel.tsx / lib/links.js)
  'links.label': '链接上下文',
  'links.currentNote': '当前笔记',
  'links.loading': '正在分析链接…',
  'links.refreshing': '更新中…',
  'links.refresh': '刷新链接上下文',
  'links.retry': '重试',
  'links.error': '读取链接上下文失败:{message}',
  'links.partial': '{n} 篇笔记未能读取,链接结果可能不完整。',
  'links.backlinks': '被引用',
  'links.outgoing': '引用到',
  'links.noBacklinks': '还没有笔记链接到这一篇。',
  'links.noOutgoing': '这一篇还没有 [[双链]]。',
  'links.ambiguousCurrent': '当前工作区有多篇同名笔记「{title}」。无法唯一判断哪些笔记引用了本篇,因此不展示反向链接;请先给同名笔记区分文件名。',
  'links.ambiguousCurrentCandidates': '同名笔记({n}):',
  'links.statusResolved': '已解析',
  'links.statusAmbiguous': '重名 · 未自动选择',
  'links.statusUnresolved': '未解析',
  'links.unresolvedHint': '没有标题精确匹配的已登记笔记(不会自动新建目标)。',
  'links.chooseCandidate': '有 {n} 个同名候选,请选择一个打开:',
  'links.candidatesLabel': '「{target}」的同名候选笔记',
  'links.occurrences': '出现 {n} 次',
  'links.targetsMeta': '{n} 个目标',
  'links.backlinkAria': '来源笔记「{title}」({rel})第 {line} 行:{snippet} 点击打开来源并跳到这一行。',
  'links.openTarget': '打开目标笔记「{title}」',
  'links.targetResolvedAria': '已解析:打开目标笔记「{title}」({rel})',
  'links.candidateAria': '打开候选笔记「{title}」({rel})',
  'links.selfTag': '本篇',
  'links.countUnavailable': '标题重名,无法唯一统计反向链接',
  'links.waiting': '正在读取工作区…',
  'links.emptyNoNote': '当前活动栏没有打开笔记。先在右侧打开一篇已登记的笔记,这里会显示它的反向链接和出链。',
  'links.emptyRef': '当前标签是其它工作区的只读映射,不在本工作区的链接上下文里。',
  'links.emptyUnregistered': '当前笔记不在这个工作区的已登记笔记中(可能已移出笔记树或还没纳入)。链接上下文只分析当前工作区已登记的笔记。',
  'menu.pin': '置顶',
  'menu.rename': '重命名',
  'menu.unpin': '取消置顶',
  'menu.quoteHere': '引用此处(路径 + 行号 + 引文)',
  'menu.copyTitle': '复制标题',
  'menu.format': '文本格式',
  'menu.paragraph': '段落设置',
  'menu.paragraphText': '正文',
  'menu.clearFormat': '清除格式',
  'menu.insert': '插入',
  'editor.copied': '已复制到剪贴板',
  'editor.copyFailed': '复制失败(剪贴板不可用)',
  'editor.commandFailed': '编辑器命令失败:{message}',
  'table.rowAbove': '上方插入行',
  'table.rowBelow': '下方插入行',
  'table.colLeft': '左侧插入列',
  'table.colRight': '右侧插入列',
  'table.rowDelete': '删除本行',
  'table.colDelete': '删除本列',
  'menu.copyPath': '复制完整路径',
  'menu.reveal': '在文件树中定位',
  'menu.newNoteHere': '在此新建笔记',
  'menu.newSubCollection': '在此新建子分类',
  'menu.deleteCollection': '删除分类(不动文件)',
  'menu.deleteMoveUp': '笔记移到上级分类',
  'menu.deleteUnfile': '笔记留为未归类',
  'menu.newNote': '新建笔记',
  'menu.newCollection': '新建分类',
  'menu.unregister': '移出笔记树(不删文件)',
  'menu.trash': '删除(移入回收站)',
  'trash.title': '回收站',
  'trash.hint': '删除的笔记先放这里,随时可以恢复;只有「彻底删除」才会真的从磁盘移除。',
  'trash.root': '位置:{p}',
  'trash.empty': '回收站是空的。',
  'trash.loading': '读取中…',
  'trash.restore': '恢复',
  'trash.purge': '彻底删除',
  'trash.purgeAll': '清空回收站',
  'trash.close': '关闭',
  'trash.missing': '(文件已不在)',
  'trash.confirm': '确定彻底删除吗?',
  'action.trash': '回收站',
  'status.trashed': '已移入回收站:{p}(可在回收站恢复)',
  'status.restored': '已恢复到 {p}',
  'status.purged': '已彻底删除 {n} 项',
  'status.purgeAllHint': '再点一次「清空回收站」确认彻底删除 {n} 项',
  'status.pinned': '已置顶',
  'status.unpinned': '已取消置顶',
  'status.unregistered': '已移出笔记树(文件还在)',
  'status.pathCopied': '路径已复制:{p}',
  'status.copyFailed': '复制失败(浏览器没给剪贴板权限)',
  'status.revealHint': '已复制 {p} —— 粘到「文件」页即可定位(客户端没有切换官方文件页的接口)',
  'status.imported': '已导入 {n} 篇笔记',
  'status.importSkipped': '只支持 .md 文件',
  'status.dismiss': '关闭提示',
  // CM6 widget(命令式 DOM)与快速打开的文案:以前硬编码中文,英文界面里会露出中文
  'editor.chipMeta': '⋯ 元数据',
  'editor.chipExpand': '点击展开源码',
  'editor.codeCopy': '复制',
  'editor.codeCopied': '已复制',
  'editor.codeLang': '点击修改语言',
  'editor.htmlEmbed': '插入网页演示',
  'editor.embedSource': '源码',
  'editor.embedReload': '刷新',
  'editor.embedOpen': '在新标签打开',
  'editor.embedResize': '拖动调整高度',
  'editor.embedNoPath': '这个演示块里没有 HTML 路径',
  'editor.embedNotHtml': '只能嵌入 .html / .htm 文件',
  'editor.embedRemote': '只能嵌入工作区里的本地文件',
  'editor.embedBadConfig': '看不懂这段演示配置',
  'editor.embedNoDocument': '先打开一篇笔记',
  'quick.placeholder': '快速打开笔记…(Esc 关闭)',
  'quick.empty': '没有匹配的笔记',
  // 历史版本(agent 改坏了能回到改之前;见 lib/history.js 与 HistoryPanel.tsx)
  'history.title': '历史版本',
  'history.open': '历史版本(agent 改坏了可以回到改之前)',
  'history.menu': '历史版本…',
  'history.count': '{n} 个版本',
  'history.loading': '读取中…',
  'history.empty': '还没有历史版本:这篇笔记刚纳入管理,下一次改动之前会先留一份。',
  'history.hint': '每次改动**之前**的内容都会留一份(agent 写前快照 + 磁盘观察)。恢复是覆盖式写入,磁盘被外部改过时会报冲突。',
  'history.close': '关闭',
  'history.restore': '恢复此版本',
  'history.confirm': '确认恢复',
  'history.restored': '已恢复该历史版本',
  'history.pick': '选一条历史版本看内容',
  'history.blank': '这一份是空内容',
  'history.origin.baseline': '基线',
  'history.origin.agent': 'agent 改前',
  'history.origin.external': '磁盘观察',
  'history.origin.restore': '恢复前',
  'editor.undoExternal': '撤销这次外部改动',
  'editor.undoExternalConfirm': '确认撤销?',
  'editor.undoExternalDone': '已回到这次改动之前',
  'scale.open': '调整笔记区的字号与图标大小',
  'scale.title': '字号与图标大小',
  'scale.hint': '只作用于笔记区域;基准字号跟随「设置 → 通用 → 字体大小」,这里再叠一层微调。',
  'scale.reset': '复位',
}

const EN: Record<string, string> = {
  'tab.title': 'Notes',
  'tab.guide': 'Open the notes area: a notes tree (collections / unfiled) beside a Markdown editor.',
  'tree.collapse': 'Collapse notes tree',
  'tree.expand': 'Expand notes tree',
  'tree.resize': 'Drag to resize the notes tree',
  'tree.title': 'Notes tree',
  'tree.loading': 'Loading…',
  'tree.error': 'Load failed',
  'tree.summary': '{n} notes · {c} collections',
  'tree.empty': 'No notes in this workspace yet. Use “New note” above, or have the agent write a .md and register it.',
  'tree.hint': '“Unfiled files” are .md under the notes root that are not in the tree yet — click one to file it.',
  'notesdir.title': 'This workspace has no {p}/ yet',
  'notesdir.hint': 'Notes live in {p}/ by default. Create it, or point the notes root at an existing folder (e.g. docs) — we only create, never touch existing files.',
  'notesdir.create': 'Create {p}/',
  'notesdir.apply': 'Use as notes root',
  'notesdir.useExisting': 'Use an existing folder (workspace-relative, e.g. docs)',
  'notesdir.later': 'Not now',
  'status.notesDirCreated': 'Created {p}',
  'status.notesRootSet': 'Notes root set to {p}',
  'tabs.close': 'Close tab (middle-click works too)',
  'tabs.quickOpen': 'Quick open (Ctrl/Cmd+P)',
  'tabs.openShort': 'Open',
  'tabs.splitRight': 'Split right (or drag the tab over)',
  'tabs.moveLeft': 'Move to left pane',
  'tabs.closeSplit': 'Close split (tabs merge into the left pane)',
  'tabs.mergeShort': 'Merge',
  'ws.switch': 'Switch workspace (the notes pane can look at another registered workspace)',
  'ws.sessionWorkspace': 'Session workspace',
  'ws.sessionTag': 'this session',
  'ws.openPath': 'Open another folder (absolute path, Enter)',
  'ws.backToSession': 'Back to the session workspace',
  'status.workspaceOpened': 'Opened workspace: {p}',
  'tree.unfiled': 'Not filed',
  'tree.unfiledHint': 'Opens the intake manager: candidates (unmarked) and ignored files, with search, multi-select and bulk actions',
  'tree.ignoredBadge': 'ignored {n}',
  'menu.unregisterIgnore': 'Remove and ignore',
  'action.files': 'Intake manager (md not filed yet)',
  'files.title': 'Intake manager',
  'files.close': 'Close',
  'files.stats': 'notes {notes} · candidates {candidates} · ignored {ignored} · workspace md {total}',
  'files.search': 'Search path or file name…',
  'files.seg.recent': 'Recent',
  'files.seg.folders': 'By folder',
  'files.seg.ignored': 'Ignored',
  'files.loading': 'Scanning the workspace…',
  'files.empty': 'No unfiled md',
  'files.emptyIgnored': 'Nothing ignored',
  'files.rootFolder': '(workspace root)',
  'files.more': '{n} more…',
  'files.rules': 'Bulk ignore rules',
  'files.dropRule': 'Drop rule',
  'files.picked': '{n} selected',
  'files.include': 'File it',
  'files.ignore': 'Ignore',
  'files.restore': 'Back to candidates',
  'files.hint': 'Select rows to file or ignore in bulk; ignoring only marks, never deletes',
  'files.hintIgnored': 'Select rows to put them back into candidates',
  'files.truncated': 'Too many files — truncated',
  'files.scope': 'Scan scope',
  'files.addRoot': 'Add folder (Enter)…',
  'files.dropRoot': 'Stop scanning this folder',
  'files.wholeWorkspace': 'Whole workspace',
  'files.wholeHint': 'Scan the whole workspace: slow with many folders (~0.3s per folder here); runs in chunks',
  'files.scanning': 'Scanning: {dirs} folders · {files} md…',
  'files.back': 'Back',
  'files.badge': 'has id',
  'files.hadId': 'Already carries a dsh-note-id: filing reuses it, so renames/moves stay recognisable',
  'files.sort': 'Sort',
  'files.sortTime': 'Last modified',
  'files.sortName': 'Name',
  'files.sortPath': 'Path',
  'files.sortSize': 'Size',
  'files.dirAsc': 'Ascending',
  'files.dirDesc': 'Descending',
  'files.pickDir': 'Choose a folder…',
  'files.pickTitle': 'Choose a folder to scan',
  'files.pickHint': 'Only folders inside this workspace; the choice is added to the scan scope above',
  'files.pickUse': 'Use this folder',
  'files.pickRoot': 'Whole workspace',
  'files.pickCancel': 'Cancel',
  'files.pickLoading': 'Reading the folder…',
  'files.pickEmpty': 'No subfolders here',
  'files.pickTruncated': 'Too many folders — only the first part is listed',
  'files.pickOutside': 'Only folders inside this workspace can be chosen',
  'files.pickFailed': 'Could not read the folder: {m}',
  'files.pickUp': 'Up one level',
  'files.pickPick': 'Open this folder',
  'status.included': 'Filed {n} note(s)',
  'status.includedSome': 'Filed {n}, {m} failed',
  'status.ignored': 'Marked {n} as ignored (restore from the Ignored tab)',
  'status.unignored': 'Put {n} back into candidates',
  'status.unregisteredIgnored': '“{p}” removed from notes and ignored',
  'tree.collectionHint': 'Collection (collapsible; drop a note or collection on it)',
  'tree.refHint': 'From another workspace: {name} (a mapping, not a copy)',
  'action.newNote': 'New note',
  'action.newCollection': 'New collection',
  'action.rescan': 'Rescan (rebuild the mapping from dsh-note-id)',
  'compose.note': 'Note title, Enter to create',
  'compose.collection': 'Collection name, Enter to create',
  'compose.ok': 'OK',
  'status.wikiMissing': 'No such note (nothing created)',
  'status.created': 'Created and registered',
  'status.untitled': 'Untitled',
  'status.newCollection': 'New collection',
  'status.collectionCreated': 'Collection created',
  'status.collectionRenamed': 'Collection renamed',
  'status.collectionDeleted': 'Collection deleted (its notes moved to the parent)',
  'status.collectionUnfiled': 'Collection deleted (its notes are now unfiled)',
  'status.rootAdded': 'Added to the scan scope: {p}',
  'status.registered': 'Added to the notes tree',
  'status.moved': 'Moved',
  'status.rescanned': 'Rescanned',
  'status.rescanReport': 'Scan done: {scanned} md · rebound {rebound} · removed {dropped} · unfiled {unfiled}',
  'status.rescanTruncated': '(truncated: too many files)',
  'status.noSession': 'No session context — cannot resolve a workspace',
  'tree.into': 'Into',
  'tree.before': 'Before',
  'tree.after': 'After',
  'tree.topLevel': 'To top level',
  'menu.pin': 'Pin',
  'menu.rename': 'Rename',
  'menu.unpin': 'Unpin',
  'menu.quoteHere': 'Quote here (path + lines + quote)',
  'menu.copyTitle': 'Copy title',
  'menu.format': 'Text format',
  'menu.paragraph': 'Paragraph',
  'menu.paragraphText': 'Body text',
  'menu.clearFormat': 'Clear formatting',
  'menu.insert': 'Insert',
  'editor.copied': 'Copied to clipboard',
  'editor.copyFailed': 'Copy failed (clipboard unavailable)',
  'editor.commandFailed': 'Editor command failed: {message}',
  'table.rowAbove': 'Insert row above',
  'table.rowBelow': 'Insert row below',
  'table.colLeft': 'Insert column left',
  'table.colRight': 'Insert column right',
  'table.rowDelete': 'Delete row',
  'table.colDelete': 'Delete column',
  'menu.copyPath': 'Copy full path',
  'menu.reveal': 'Reveal in file tree',
  'menu.newNoteHere': 'New note here',
  'menu.newSubCollection': 'New sub-collection',
  'menu.deleteCollection': 'Delete collection (keeps files)',
  'menu.deleteMoveUp': 'Move its notes to the parent',
  'menu.deleteUnfile': 'Leave its notes unfiled',
  'menu.newNote': 'New note',
  'menu.newCollection': 'New collection',
  'menu.unregister': 'Remove from notes tree (keeps the file)',
  'menu.trash': 'Delete (move to trash)',
  'trash.title': 'Trash',
  'trash.hint': 'Deleted notes land here first and can be restored; only “Delete forever” removes them from disk.',
  'trash.root': 'Location: {p}',
  'trash.empty': 'Trash is empty.',
  'trash.loading': 'Loading…',
  'trash.restore': 'Restore',
  'trash.purge': 'Delete forever',
  'trash.purgeAll': 'Empty trash',
  'trash.close': 'Close',
  'trash.missing': '(file is gone)',
  'trash.confirm': 'Delete forever?',
  'action.trash': 'Trash',
  'status.trashed': 'Moved to trash: {p} (restorable)',
  'status.restored': 'Restored to {p}',
  'status.purged': 'Deleted {n} item(s) forever',
  'status.purgeAllHint': 'Click “Empty trash” again to permanently delete {n} item(s)',
  'status.pinned': 'Pinned',
  'status.unpinned': 'Unpinned',
  'status.unregistered': 'Removed from the notes tree (file kept)',
  'status.pathCopied': 'Path copied: {p}',
  'status.copyFailed': 'Copy failed (no clipboard permission)',
  'status.revealHint': 'Copied {p} — paste it in the Files tab to locate it (no public API to switch that tab)',
  'status.imported': 'Imported {n} note(s)',
  'status.importSkipped': 'Only .md files are supported',
  'status.dismiss': 'Dismiss',
  // CM6 widgets (imperative DOM) and quick open: these used to be hard-coded Chinese
  'editor.chipMeta': '⋯ Metadata',
  'editor.chipExpand': 'Click to show source',
  'editor.codeCopy': 'Copy',
  'editor.codeCopied': 'Copied',
  'editor.codeLang': 'Click to change language',
  'editor.htmlEmbed': 'Insert HTML demo',
  'editor.embedSource': 'Source',
  'editor.embedReload': 'Reload',
  'editor.embedOpen': 'Open in tab',
  'editor.embedResize': 'Drag to resize',
  'editor.embedNoPath': 'No HTML path in this demo block',
  'editor.embedNotHtml': 'Only .html / .htm files can be embedded',
  'editor.embedRemote': 'Only local workspace files can be embedded',
  'editor.embedBadConfig': 'Cannot parse this demo block',
  'editor.embedNoDocument': 'Open a note first',
  'quick.placeholder': 'Quick open a note… (Esc to close)',
  'quick.empty': 'No matching note',
  'scale.open': 'Adjust the notes area text and icon size',
  'scale.title': 'Text & icon size',
  'scale.hint': 'Notes area only; the base size follows Settings → General → Font size, and this adds a fine-tune factor on top.',
  'scale.reset': 'Reset',
  'editor.pending': 'The editor arrives in P2 (CodeMirror 6); for now this shows the selected note path.',
  'editor.noSelection': 'Pick a note on the left.',
  'editor.refFrom': 'From another workspace: {name} (a mapping, not a copy)',
  'editor.loading': 'Loading…',
  'editor.saving': 'Saving…',
  'editor.dirty': 'Unsaved',
  'editor.saved': 'Saved',
  'editor.saveFailed': 'Save failed',
  'editor.loadFailed': 'Could not open this note.',
  'editor.conflict': 'The file changed outside this editor (agent / Obsidian / another window)',
  'editor.reload': 'Reload',
  'editor.overwrite': 'Overwrite with mine',
  'editor.synced': 'Synced an external change from disk',
  'editor.externalGone': 'This file is gone (moved or deleted)',
  'editor.chars': '{n} chars',
  'editor.bold': 'Bold',
  'editor.italic': 'Italic',
  'editor.highlight': 'Highlight ==…==',
  'editor.heading': 'Heading 2',
  'editor.list': 'List',
  'editor.quote': 'Quote',
  'editor.code': 'Inline code',
  'editor.image': 'Insert image',
  'editor.idRestored': 'Restored dsh-note-id (the note identity must survive renames/moves)',
  'editor.saveNow': 'Save now (Ctrl/Cmd+S)',
  'editor.previewMode': 'Switch to source mode (raw markdown)',
  'editor.sourceMode': 'Back to preview mode (markers hidden)',
  'editor.modeSourceShort': 'Source',
  'editor.modePreviewShort': 'Preview',
  'editor.modeReadingShort': 'Read',
  'editor.modeGroup': 'Reading, preview and source modes',
  'editor.modeReading': 'Reading mode (read-only, cannot edit)',
  'editor.modePreview': 'Preview mode (editable, markers hidden)',
  'editor.modeSource': 'Source mode (editable, raw Markdown)',
  'editor.readingBadge': 'Reading · read-only',
  'editor.undo': 'Undo (Ctrl/Cmd+Z)',
  'editor.redo': 'Redo (Ctrl/Cmd+Shift+Z)',
  'editor.headingMenu': 'Heading level',
  'editor.toolbar': 'Editor toolbar',
  'editor.moreMenu': 'More',
  'editor.moreMenuTitle': 'More editing and insert commands',
  'editor.insertMenuTitle': 'Insert links, images, tables and more',
  'editor.bodyText': 'Body text',
  'editor.strike': 'Strikethrough ~~…~~',
  'editor.orderedList': 'Ordered list',
  'editor.taskList': 'Task list - [ ]',
  'editor.indent': 'Increase indent',
  'editor.outdent': 'Decrease indent',
  'editor.codeBlock': 'Code block ```',
  'editor.hr': 'Horizontal rule ---',
  'editor.link': 'Insert link',
  'editor.linkText': 'Link text (empty = selection)',
  'editor.linkUrl': 'URL (may stay empty)',
  'editor.table': 'Insert table',
  'editor.tableHint': 'Drag to pick rows × columns',
  'editor.tableSize': '{r} rows × {c} columns',
  'editor.math': 'Insert math',
  'editor.mathTex': 'TeX source, e.g. a^2+b^2=c^2',
  'editor.mathInline': 'Inline math',
  'editor.mathBlock': 'Block math',
  'editor.wikiLink': 'Wiki link [[note title]]',
  'editor.confirm': 'Insert',
  'editor.cancel': 'Cancel',
  'panel.files': 'Files',
  'panel.outline': 'Outline',
  'panel.search': 'Search',
  'panel.links': 'Links',
  'panel.tabs': 'Sidebar panels',
  'outline.empty': 'No headings in this note yet. Write a `# heading` line to see it here.',
  'outline.jump': 'Jump to line {n}',
  'search.label': 'Search note text',
  'search.placeholder': 'Search registered notes…',
  'search.clear': 'Clear search',
  'search.hint': 'Literal, case-insensitive line search across registered notes in this workspace. Unregistered files, the trash and other workspaces are not searched.',
  'search.loading': 'Searching…',
  'search.empty': 'No matches for "{q}". Try a shorter keyword.',
  'search.emptyPartial': 'No matches for "{q}" in readable notes; skipped unreadable notes: {n}.',
  'search.error': 'Search failed: {message}',
  'search.retry': 'Retry',
  'search.results': 'Search results',
  'search.summary': 'Matches: {n} · notes scanned: {s}',
  'search.truncated': 'Results truncated: showing the first {n} matches. Narrow the query to see more.',
  'search.partial': 'Some notes could not be read (skipped: {n}); results may be incomplete.',
  'search.openHit': 'Open "{title}" and jump to line {line}',
  'search.hitLabel': '"{title}" ({rel}) line {line}: {snippet} Open the note and jump to this line.',
  'links.label': 'Link context',
  'links.currentNote': 'Current note',
  'links.loading': 'Analyzing links…',
  'links.refreshing': 'Updating…',
  'links.refresh': 'Refresh link context',
  'links.retry': 'Retry',
  'links.error': 'Could not load link context: {message}',
  'links.partial': 'Some notes could not be read (skipped: {n}); link results may be incomplete.',
  'links.backlinks': 'Backlinks',
  'links.outgoing': 'Outgoing links',
  'links.noBacklinks': 'No notes link to this one yet.',
  'links.noOutgoing': 'This note has no [[wiki links]] yet.',
  'links.ambiguousCurrent': 'Several notes in this workspace share the title "{title}". Backlinks cannot be attributed uniquely, so none are shown. Rename or move the duplicates to tell them apart.',
  'links.ambiguousCurrentCandidates': 'Notes with the same title ({n}):',
  'links.statusResolved': 'Resolved',
  'links.statusAmbiguous': 'Duplicate title · not auto-resolved',
  'links.statusUnresolved': 'Unresolved',
  'links.unresolvedHint': 'No registered note has this exact title (nothing is created automatically).',
  'links.chooseCandidate': '{n} notes share this title. Choose one to open:',
  'links.candidatesLabel': 'Notes with the title "{target}"',
  'links.occurrences': 'Occurrences: {n}',
  'links.targetsMeta': 'Targets: {n}',
  'links.backlinkAria': 'Source note "{title}" ({rel}) line {line}: {snippet} Open the source and jump to this line.',
  'links.openTarget': 'Open target note "{title}"',
  'links.targetResolvedAria': 'Resolved: open target note "{title}" ({rel})',
  'links.candidateAria': 'Open candidate note "{title}" ({rel})',
  'links.selfTag': 'this note',
  'links.countUnavailable': 'Duplicate title: unique backlinks cannot be counted',
  'links.waiting': 'Loading workspace…',
  'links.emptyNoNote': 'No note is open in the active pane. Open a registered note on the right to see its backlinks and outgoing links.',
  'links.emptyRef': 'This tab is a read-only reference from another workspace and is not part of this workspace link context.',
  'links.emptyUnregistered': 'The current note is not registered in this workspace (it may have been removed from the notes tree or not included yet). Link context only analyzes registered notes in the current workspace.',
  'history.title': 'History',
  'history.open': 'History (revert what an agent changed)',
  'history.menu': 'Version history…',
  'history.count': '{n} versions',
  'history.loading': 'Loading…',
  'history.empty': 'No versions yet: this note was just registered, so the next change will snapshot the content before it.',
  'history.hint': 'The content **before** each change is kept (agent pre-write snapshot + disk observation). Restoring overwrites the file; a conflicting external change is reported instead of being overwritten.',
  'history.close': 'Close',
  'history.restore': 'Restore this version',
  'history.confirm': 'Confirm restore',
  'history.restored': 'Restored that version',
  'history.pick': 'Pick a version to preview',
  'history.blank': 'This version is empty',
  'history.origin.baseline': 'baseline',
  'history.origin.agent': 'before agent edit',
  'history.origin.external': 'disk observation',
  'history.origin.restore': 'before restore',
  'editor.undoExternal': 'Undo this external change',
  'editor.undoExternalConfirm': 'Confirm undo?',
  'editor.undoExternalDone': 'Back to the state before this change',
}

/**
 * 装载客户端插件。
 * @param ctx - 客户端根上下文。
 */
export function apply(ctx: any): void {
  ctx.effect(
    () => ctx.locale.register(NS, { zh: ZH, en: EN }),
    'dsh-notes: dictionaries',
  )

  ctx.effect(() => {
    if (typeof document === 'undefined') return () => {}
    const tag = document.createElement('style')
    tag.dataset.plugin = PKG
    tag.textContent = CSS
    document.head.appendChild(tag)
    return () => {
      if (tag.parentNode !== null) tag.parentNode.removeChild(tag)
    }
  }, 'dsh-notes: styles')

  const t = ctx.locale.bind(NS)

  // 1) tab 类型:纯页面类型(按 kind 打开),并在 guide 页留一枚入口胶囊。
  //
  //    `keepMounted: true` —— 右侧栏默认**卸载**没在显示的 tab 正文(官方
  //    `SidebarRightTabDefinition.keepMounted` 的默认值是 false)。一旦卸载,NotesPane
  //    的 state(树、标签、光标、滚动)**全丢**,切回来只能从头拉树 → 界面上就是那句
  //    「读取中…」。官方文档的口径是:已经访问过的正文在切 tab / 切会话 / 收起 / 停靠
  //    期间保留(没访问过的不提前挂载)—— 正是这里要的。
  //    代价是隐藏期间组件还活着,所以轮询必须自己按可见性停下,见 NotesPane 的
  //    `tab.visible` 门控(dsh-browser 走的也是这一套)。
  ctx.effect(
    () =>
      ctx.sidebarRightTabs.register({
        id: ID,
        kind: KIND,
        keepMounted: true,
        title: () => t('tab.title'),
        guide: [
          {
            id: PKG,
            order: 40,
            title: () => t('tab.title'),
            description: () => t('tab.guide'),
            icon: IconNote,
          },
        ],
      }),
    'dsh-notes: tab type',
  )

  // 2) 侧栏标签(chip)的内容:往 `sidebar.right.pane.tab.title` 注册,渲染「图标 + 标题」。
  //    官方 tab 定义里**没有** icon 字段,chip 的文字/图标都由这个座位提供
  //    (参考 @deepseek-ai/dsh-client-ui-schedule 的做法);座位按 session 作用域,
  //    并注入 `useTabInfo` 让我们能拿到当前 tab 的标题。
  ctx.effect(
    () =>
      ctx.slots.inject('sidebar.right.pane.tab.title', () =>
        ctx.slots.register({ name: 'sidebar.right.pane.tab.title', key: ID, locale: NS }, NotesChipTitle as any),
      ),
    'dsh-notes: tab chip title',
  )

  // 3) tab 面板体:键必须是 tab 定义里的 id。
  //    外面再套一层错误边界:宿主插槽渲染失败时只会留一个空 div(实测踩到),
  //    空白面板极难排查;这里把错误直接画出来(平时正常渲染时零开销)。
  ctx.slots.inject('sidebar.right.pane.tab', () =>
    ctx.slots.register(
      {
        name: 'sidebar.right.pane.tab',
        key: ID,
        locale: NS,
      },
      ((slotProps: Record<string, unknown>) => (
        <PaneBoundary>
          <NotesPane {...(slotProps as never)} uiWorkspace={readUiWorkspace(ctx)} />
        </PaneBoundary>
      )) as never,
    ),
  )
}

/**
 * 读官方 `uiWorkspace` 服务(可选)。
 *
 * 只用它的 `listDirectory` —— 目录选择器靠这个原语在面板里自己拼浏览器。
 * **不要**用 `pickDirectory()`:那需要 `native` capability,本 profile 组合的是 `browse`
 * 后端,调用会被 `directory-picker/unavailable` 拒绝(实测)。
 *
 * 拿不到时返回 undefined,面板就不显示「选择目录…」(官方口径:藏起入口而不是失败)。
 * `listDirectory` 必须**包一层**(而不是直接把方法传出去)—— 服务方法依赖 `this`。
 * @param ctx - 客户端根上下文。
 * @returns 最小接口面,或 undefined。
 */
function readUiWorkspace(ctx: any): { listDirectory: (path?: string, signal?: AbortSignal) => Promise<unknown> } | undefined {
  let service: any
  try {
    service = typeof ctx.get === 'function' ? ctx.get('uiWorkspace') : undefined
  } catch {
    return undefined
  }
  if (service === undefined || service === null || typeof service.listDirectory !== 'function') return undefined
  return { listDirectory: (path?: string, signal?: AbortSignal) => service.listDirectory(path, signal) }
}

/** 只声明本插件真正读取的服务(硬依赖可选服务会在他处禁用该服务时拖垮整个 GUI)。 */
export const inject = ['slots', 'locale', 'sidebarRightTabs']

/**
 * 侧栏标签(chip)的内容:一个音符图标 + 当前 tab 的标题。
 *
 * props 由座位注入:`useTabInfo()` 给出当前 tab 记录(标题在里面),`t` 是本地化函数。
 * @param props - 座位注入的 props。
 */
function NotesChipTitle(props: { useTabInfo: () => { tab: { title: string } }; t: (key: string) => string }): React.ReactElement {
  const { tab } = props.useTabInfo()
  return (
    <span className="dsh-notes-chip">
      <IconNote size={16} />
      <span>{tab?.title ?? props.t('tab.title')}</span>
    </span>
  )
}

/**
 * 笔记面板的渲染兜底。
 *
 * 宿主插槽在渲染抛错时只留一个空 div(`data-slot-error`),界面上看不到任何信息。
 * 这一层把错误的栈直接画出来,顺带把上下文写进 console,免得再出现"面板莫名空白"。
 * 注册时必须是**带 children 的包装组件**(见注册处):直接把边界类注册上去,
 * children 是空的,面板什么都不渲染(实测踩到:整个笔记区域空白)。
 */
class PaneBoundary extends React.Component<{ children?: React.ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error }
  }

  componentDidCatch(error: Error): void {
    // eslint-disable-next-line no-console
    console.error('[dsh-notes] 面板渲染失败', error)
  }

  render(): React.ReactNode {
    if (this.state.error !== null) {
      return (
        <div className="dsh-notes-root">
          <div className="dsh-notes-header">
            <span className="dsh-notes-title">dsh-notes 渲染失败</span>
          </div>
          <pre className="dsh-notes-crash">{String(this.state.error?.stack ?? this.state.error)}</pre>
        </div>
      )
    }
    return this.props.children
  }
}
