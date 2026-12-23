/**
 * 客户端 → Host 的薄封装。
 *
 * 写与树走自建同源路由(`/dsh-notes/*`,自带鉴权与 `{ok,value|error}` 信封);
 * **读文件内容不走这里** —— 编辑器用官方 Remote(`ctx.remote.workspaceFiles`)。
 */

/** 路由前缀(与 Host 的 routes.js 一致)。 */
const PREFIX = '/dsh-notes'

/** 一条分类节点。 */
export interface TreeNode {
  id: string
  name: string
  parentId: string | null
  order: number
  count: number
}

/** 一篇本工作区的笔记。 */
export interface TreeNote {
  id: string
  title: string
  path: string
  relPath: string
  collectionId: string | null
  /** 同级手动顺序(越小越靠前);未设过 = Number.MAX_SAFE_INTEGER。 */
  order?: number
  pinned: boolean
}

/** 一篇从别的工作区映射进来的笔记。 */
export interface TreeRef {
  noteId: string
  title: string
  path: string
  relPath: string
  workspaceKey: string
  workspaceName: string
  collectionId: string | null
}

/** 磁盘上存在、但还没纳入笔记树的 md。 */
export interface TreeUnfiled {
  path: string
  relPath: string
  title: string
  id: string | null
}

/** 一次对账/重扫的结果(重扫按钮用它回显"到底扫到了什么")。 */
export interface ScanReport {
  at: number
  scanned: number
  rebound: number
  dropped: number
  unfiled: number
  truncated: boolean
}

/** 一棵完整的笔记树。 */
export interface Tree {
  workspace: { key: string; root: string; name: string; notesRoot: string; notesDir: string }
  collections: TreeNode[]
  notes: TreeNote[]
  refs: TreeRef[]
  unfiled: TreeUnfiled[]
  unfiledTruncated: boolean
  pinned: string[]
  recent: string[]
  /** 最近一次扫描的报告;**普通取树(读缓存)时为 null**。 */
  scanReport?: ScanReport | null
  /** 这个工作区还没有笔记根目录(界面显示空态卡片,而不是报错)。 */
  notesDirMissing?: boolean
  stats: { notes: number; collections: number; refs: number; unfiled: number }
}

/**
 * 工作区里的一个 md 文件(三类分类的载体)。
 *
 * `at` 是 Host 给的版本号(本地 provider 就是 mtime),用于「最近」排序;
 * 拿不到时为 0。
 */
export interface FileEntry {
  path: string
  relPath: string
  title: string
  id: string | null
  folder: string
  bytes: number
  at: number
}

/** 三类分类结果(纳入管理面板的数据源)。 */
export interface FileScan {
  workspace: { key: string; root: string; name: string; notesRoot: string }
  notes: { id: string; title: string; path: string; relPath: string; collectionId: string | null }[]
  /** 未纳入、还没标记。 */
  candidates: FileEntry[]
  /** 未纳入、已标为杂项。 */
  ignored: FileEntry[]
  /** 批量忽略规则(glob)。 */
  ignoredGlobs: string[]
  stats: { notes: number; candidates: number; ignored: number; total: number; changed: number; dirs: number }
  truncated: boolean
  indexAt: number
  /** 扫描时的首个错误(provider 拒绝/超时);没有就是 null。 */
  scanError?: string | null
  /** 正向正在扫时的进度;不在扫时为 null。 */
  scanProgress?: { phase: string; dirs: number; files: number } | null
  /** 还有目录没走完:前端应继续拉(分块续扫),直到 false。 */
  scanning?: boolean
  /** 这次的扫描范围(工作区相对;`''` = 工作区根)。 */
  scanRoots?: string[]
  /** 走目录/读 frontmatter 各花了多久(诊断用)。 */
  timing?: { walkMs: number; readMs: number }
}

/**
 * 一篇笔记的稳定引用(服务端只返回工作区相对路径 `relPath`;`path` 是绝对路径,
 * **界面不展示它**,只用于沿用现有的 `openNote` / 编辑器读盘)。
 */
export interface NoteRef {
  noteId: string
  title: string
  path: string
  relPath: string
}

/** 检索/链接扫描里一篇笔记读取失败的摘要(不展示绝对 path)。 */
export interface NoteScanError {
  noteId: string
  path: string
  code: string
}

/** 跨笔记全文检索的一处命中(坐标口径与编辑器一致:行 1-based、列 0-based UTF-16)。 */
export interface SearchMatch extends NoteRef {
  line: number
  column: number
  start: number
  end: number
  /** 原文片段(不带省略号);是否补 `…` 看 `prefixTruncated` / `suffixTruncated`。 */
  prefix: string
  match: string
  suffix: string
  prefixTruncated: boolean
  suffixTruncated: boolean
}

/** `GET /dsh-notes/search` 的 value。 */
export interface SearchResult {
  query: string
  scanned: number
  skipped: number
  truncated: boolean
  limit: number
  matches: SearchMatch[]
  errors: NoteScanError[]
}

/** 一处显式 wiki 链接(`[[target]]` / `[[target|alias]]`)的出现位置与上下文。 */
export interface LinkOccurrence {
  line: number
  column: number
  start: number
  end: number
  target: string
  alias: string
  raw: string
  prefix: string
  suffix: string
  prefixTruncated: boolean
  suffixTruncated: boolean
}

/** 反向链接:来源笔记身份 + 出现位置。 */
export interface Backlink extends NoteRef, LinkOccurrence {}

/** 出链解析状态。`ambiguous` 时**绝不**自动选一个候选。 */
export type OutgoingStatus = 'resolved' | 'unresolved' | 'ambiguous'

/** 按声明的 `target` 去重后的出链组。 */
export interface OutgoingGroup {
  target: string
  status: OutgoingStatus
  resolved: boolean
  noteId: string | null
  title: string | null
  path: string | null
  relPath: string | null
  candidates: NoteRef[]
  count: number
  occurrences: LinkOccurrence[]
}

/** `GET /dsh-notes/links` 的 value。 */
export interface LinkContextResult {
  note: NoteRef
  scanned: number
  skipped: number
  ambiguous: boolean
  titleCandidates: NoteRef[]
  backlinks: Backlink[]
  outgoing: OutgoingGroup[]
  errors: NoteScanError[]
}

/** 路由错误(带 Host 的 code 与冲突时的当前版本/内容)。 */
export class RouteError extends Error {
  code: string
  currentVersion?: string
  currentText?: string

  constructor(message: string, code: string, extra: { currentVersion?: string; currentText?: string } = {}) {
    super(message)
    this.name = 'RouteError'
    this.code = code
    this.currentVersion = extra.currentVersion
    this.currentText = extra.currentText
  }
}

/** 展开信封;失败时抛 {@link RouteError}。 */
async function unwrap(response: Response): Promise<any> {
  let envelope: any = null
  try {
    envelope = await response.json()
  } catch {
    throw new RouteError(`路由返回了非 JSON(HTTP ${response.status})`, 'BAD_RESPONSE')
  }
  if (envelope === null || envelope.ok !== true) {
    throw new RouteError(
      String(envelope?.error ?? `路由失败(HTTP ${response.status})`),
      String(envelope?.code ?? 'ERROR'),
      { currentVersion: envelope?.currentVersion, currentText: envelope?.currentText },
    )
  }
  return envelope.value
}

/**
 * 笔记区域当前在看哪个工作区(`null` = 用会话自己的工作区)。
 *
 * 放在模块级是为了让**所有**写调用自动带上它 —— 否则每加一个动作都要记得传,
 * 迟早漏一个(漏了就会写到会话自己的工作区去)。
 */
let activeWorkspaceKey: string | null = null

/** 设置当前工作区(Host 侧只认已登记的 key)。 */
export function setActiveWorkspace(key: string | null): void {
  activeWorkspaceKey = key
}

/** 已登记的工作区(切换器用)。 */
export interface WorkspaceInfo {
  key: string
  root: string
  name: string
  notesRoot: string
  notes: number
  lastUsedAt: number
  isSession: boolean
  /** 这个工作区还没有笔记根目录。 */
  notesDirMissing?: boolean
}

/** 列出已登记工作区 + 会话自己的工作区。 */
export async function fetchWorkspaces(
  sessionId: string,
): Promise<{ current: string | null; workspaces: WorkspaceInfo[] }> {
  const query = new URLSearchParams({ sessionId })
  const response = await fetch(`${PREFIX}/workspaces?${query.toString()}`, { credentials: 'same-origin' })
  return (await unwrap(response)) as { current: string | null; workspaces: WorkspaceInfo[] }
}

/**
 * 改本工作区的笔记根(必须是工作区内**已存在**的目录)。
 * @param path - 工作区相对或绝对路径。
 */
export async function setNotesRoot(
  sessionId: string,
  path: string,
): Promise<{ workspaceKey: string; notesRoot: string }> {
  return call('notes-root', { sessionId, path })
}

/**
 * 创建工作区内的目录(默认就是当前笔记根)。只创建,永不删除或覆盖。
 * @param path - 省略 = 当前笔记根。
 */
export async function createNotesDir(
  sessionId: string,
  path?: string,
): Promise<{ workspaceKey: string; notesRoot: string; path: string; created: boolean }> {
  return call('notes-dir', { sessionId, ...(path === undefined ? {} : { path }) })
}

/** 打开一个绝对路径作为笔记工作区(登记到索引,之后所有调用都用它)。 */
export async function openWorkspace(sessionId: string, root: string): Promise<{ key: string; name: string }> {
  return call('workspace/open', { sessionId, root })
}

/** 读整棵树。 */
export async function fetchTree(sessionId: string, force = false): Promise<Tree> {
  const query = new URLSearchParams({ sessionId })
  if (activeWorkspaceKey !== null) query.set('workspaceKey', activeWorkspaceKey)
  if (force) query.set('force', '1')
  const response = await fetch(`${PREFIX}/tree?${query.toString()}`, { credentials: 'same-origin' })
  return (await unwrap(response)) as Tree
}

/**
 * 读工作区的三类分类(候选/杂项/统计)。
 * @param sessionId - 会话 id(决定工作区)。
 * @param options - `force` 忽略 Host 侧 TTL;`query`/`folder`/`sort`/`limit` 过滤。
 * @returns 分类结果。
 */
export async function fetchFiles(
  sessionId: string,
  options: { force?: boolean; query?: string; folder?: string; sort?: 'recent' | 'path'; limit?: number } = {},
): Promise<FileScan> {
  const query = new URLSearchParams({ sessionId })
  if (activeWorkspaceKey !== null) query.set('workspaceKey', activeWorkspaceKey)
  if (options.force) query.set('force', '1')
  if (options.query) query.set('query', options.query)
  if (options.folder) query.set('folder', options.folder)
  if (options.sort) query.set('sort', options.sort)
  if (options.limit !== undefined) query.set('limit', String(options.limit))
  const response = await fetch(`${PREFIX}/files?${query.toString()}`, { credentials: 'same-origin' })
  return (await unwrap(response)) as FileScan
}

/**
 * 跨笔记全文检索(只读 GET;字面、大小写不敏感、逐行)。
 *
 * 只扫 Host 当前工作区**已登记**的笔记;查询原样交给后端(别在这儿 `toLowerCase`/
 * 正则转义/拆词)。调用方负责用请求序号 + `AbortSignal` 丢弃过期响应。
 * @param sessionId - 会话 id(决定会话自己的工作区)。
 * @param query - 用户输入的字面查询。
 * @param options - `limit`(后端默认 100、硬顶 200);`signal` 取消;`workspaceKey`
 *   显式指定工作区(`undefined` = 沿用模块级活跃工作区;`null` = 会话自己的工作区)。
 * @returns 检索结果 value。
 */
export async function searchNotes(
  sessionId: string,
  query: string,
  options: { limit?: number; signal?: AbortSignal; workspaceKey?: string | null } = {},
): Promise<SearchResult> {
  const params = new URLSearchParams({ sessionId, query })
  const workspaceKey = options.workspaceKey === undefined ? activeWorkspaceKey : options.workspaceKey
  if (workspaceKey !== null) params.set('workspaceKey', workspaceKey)
  if (options.limit !== undefined) params.set('limit', String(options.limit))
  const response = await fetch(`${PREFIX}/search?${params.toString()}`, {
    method: 'GET',
    credentials: 'same-origin',
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  })
  return (await unwrap(response)) as SearchResult
}

/**
 * 读当前笔记的链接上下文(反向链接 + 出链;只读 GET,后端无缓存)。
 * @param sessionId - 会话 id。
 * @param noteId - 当前工作区已登记笔记的 id。
 * @param options - `signal` 取消;`workspaceKey`(`undefined` = 模块级活跃工作区)。
 * @returns 链接上下文 value。
 */
export async function linkContext(
  sessionId: string,
  noteId: string,
  options: { signal?: AbortSignal; workspaceKey?: string | null } = {},
): Promise<LinkContextResult> {
  const params = new URLSearchParams({ sessionId, noteId })
  const workspaceKey = options.workspaceKey === undefined ? activeWorkspaceKey : options.workspaceKey
  if (workspaceKey !== null) params.set('workspaceKey', workspaceKey)
  const response = await fetch(`${PREFIX}/links?${params.toString()}`, {
    method: 'GET',
    credentials: 'same-origin',
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  })
  return (await unwrap(response)) as LinkContextResult
}

/** 批量纳入(逐条等同 register;已纳入的幂等跳过)。 */
export async function includePaths(
  sessionId: string,
  paths: string[],
  collectionId: string | null = null,
): Promise<{ included: { id: string; path: string; title: string }[]; failed: { path: string; message: string }[] }> {
  return call('include', { sessionId, paths, collectionId })
}

/**
 * 设置扫描范围(工作区相对目录;空数组 = 回到 notesDir)。
 *
 * 本机实测一次 listDir 约 330ms,扫整个工作区要按分钟算 —— 所以"要多看哪里"
 * 由用户显式说出来(面板上的「扫描范围」一行)。
 */
export async function setScanRoots(sessionId: string, roots: string[]): Promise<{ scanRoots: string[] }> {
  return call('scan-roots', { sessionId, roots })
}

/** 批量标为杂项 / 放回候选(`on: false` = 撤销忽略)。 */
export async function ignorePaths(
  sessionId: string,
  payload: { paths?: string[]; globs?: string[]; on?: boolean },
): Promise<{ ignored: string[]; ignoredGlobs: string[] }> {
  return call('ignore', { sessionId, ...payload })
}

/** 读一篇笔记的正文 + 版本号(编辑器打开时用)。 */
export async function readNote(
  sessionId: string,
  path: string,
): Promise<{ text: string; version: string; absolutePath: string }> {
  return call('read', { sessionId, path })
}

/**
 * 版本探针(外部改动自动同步用):只 stat、不读正文。
 *
 * 客户端每 1.5s 把**本布局所有打开标签**的路径一次问完;返回的键与入参字符串
 * 一一对应,`null` = 文件不存在/不在本工作区(界面显示"已被移动或删除")。
 * @param paths - 绝对路径列表(上限 64 条,超出被 Host 截断)。
 */
export async function statNotes(sessionId: string, paths: string[]): Promise<Record<string, string | null>> {
  const result = await call<{ versions: Record<string, string | null> }>('stat', { sessionId, paths })
  return result.versions ?? {}
}

/** 历史快照的一条(界面列表用)。 */
export interface HistoryEntry {
  /** 快照文件名(相对 `<工作区>/.dsh-notes/.history/`,恢复/预览都点名它)。 */
  file: string
  /** 记录时间(毫秒)。 */
  at: number
  /** 内容 sha1(去重用;界面不显示)。 */
  hash: string
  /** 字节数(界面显示)。 */
  size: number
  /** **这份内容对应的磁盘版本** —— 「撤销这次改动」靠它定位。 */
  version: string
  /** 来源徽章:`baseline` 基线 / `agent` agent 写前 / `external` 磁盘观察 / `restore` 恢复前。 */
  origin: string
}

/** 某篇笔记的历史条目(从新到旧)。 */
export async function fetchHistory(
  sessionId: string,
  noteId: string,
): Promise<{ noteId: string; rel: string; version: string; entries: HistoryEntry[] }> {
  const query = new URLSearchParams({ sessionId, noteId })
  if (activeWorkspaceKey !== null) query.set('workspaceKey', activeWorkspaceKey)
  const response = await fetch(`${PREFIX}/history?${query.toString()}`, { credentials: 'same-origin' })
  return (await unwrap(response)) as { noteId: string; rel: string; version: string; entries: HistoryEntry[] }
}

/** 读一条历史快照的正文(预览用)。 */
export async function readHistoryEntry(
  sessionId: string,
  noteId: string,
  file: string,
): Promise<{ file: string; text: string }> {
  const query = new URLSearchParams({ sessionId, noteId, file })
  if (activeWorkspaceKey !== null) query.set('workspaceKey', activeWorkspaceKey)
  const response = await fetch(`${PREFIX}/history/read?${query.toString()}`, { credentials: 'same-origin' })
  return (await unwrap(response)) as { file: string; text: string }
}

/**
 * 恢复一个历史版本(守卫式写入:磁盘被外部改过就报 `FS_STALE_VERSION`,不覆盖)。
 * @returns 恢复后的版本号 + **LF 形态**的正文(给编辑器直接 adopt,不经过保存)。
 */
export async function restoreHistory(
  sessionId: string,
  noteId: string,
  file: string,
): Promise<{ version: string; text: string; file: string; absolutePath: string }> {
  return call('history/restore', { sessionId, noteId, file })
}

/**
 * 「撤销最近一次外部改动」:回到当前磁盘内容**之前**那一次观察到的状态。
 *
 * 语义在 Host 侧(按 entry 的 `version` 找,不是"倒数第二条")—— agent 写前钩子记的
 * 那条带的正是**写之前的版本**,所以命中的就是"这次 agent 修改之前"。
 */
export async function undoExternalChange(
  sessionId: string,
  noteId: string,
): Promise<{ version: string; text: string; file: string; absolutePath: string }> {
  return call('history/undo-external', { sessionId, noteId })
}

/** 守卫式保存:版本不符时抛 `RouteError('FS_STALE_VERSION')`,带上磁盘版本与内容。 */
export async function saveNote(
  sessionId: string,
  path: string,
  text: string,
  expectedVersion: string,
): Promise<{ version: string; path: string; restoredId?: boolean; text?: string }> {
  return call('save', { sessionId, path, text, expectedVersion })
}

/**
 * **尽力落盘**(关标签页 / 刷新 / 切到后台时用)。
 *
 * 与 {@link saveNote} 同一条路由、同一份 payload(含当前的 `workspaceKey`),但走
 * `navigator.sendBeacon`:那两个时机里普通 async fetch 可能被浏览器直接掐掉,beacon 不会。
 * 拿不到 beacon 就退回 `fetch(keepalive)`。响应与守卫失败都只能算了 —— 这是"最后一搏",
 * 真正的保证来自自动保存与卸载前的 flush。
 * @param sessionId - 会话 id。
 * @param path - 笔记路径(绝对)。
 * @param text - 当前编辑器内容。
 * @param expectedVersion - 打开时拿到的版本号(守卫式保存仍然生效)。
 * @returns 是否**发出**了请求(不代表 Host 接受)。
 */
export function saveNoteBeacon(sessionId: string, path: string, text: string, expectedVersion: string): boolean {
  const body = JSON.stringify({
    ...(activeWorkspaceKey === null ? {} : { workspaceKey: activeWorkspaceKey }),
    sessionId,
    path,
    text,
    expectedVersion,
  })
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([body], { type: 'application/json' })
      if (navigator.sendBeacon(`${PREFIX}/save`, blob)) return true
    }
  } catch {
    /* 落回 fetch */
  }
  try {
    void fetch(`${PREFIX}/save`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body,
      keepalive: true,
    })
    return true
  } catch {
    return false
  }
}

/** 重命名笔记(显式动作;Host 只做同目录 rename,目标存在则拒绝)。 */
export async function renameNote(
  sessionId: string,
  noteId: string,
  title: string,
): Promise<{ id: string; path: string; title: string }> {
  return call('rename', { sessionId, noteId, title })
}

/** 置顶 / 取消置顶。 */
export async function pinNote(sessionId: string, noteId: string, pinned: boolean): Promise<boolean> {
  return call('pin', { sessionId, noteId, pinned })
}

/** 回收站里的一条记录。 */
export interface TrashEntry {
  id: string
  noteId: string
  title: string
  originalPath: string
  file: string
  workspaceKey: string
  deletedAt: number
  /** 文件是否还在回收站目录里(可能被外部动过)。 */
  exists: boolean
}

/** 删除笔记 → 移入回收站(文件没被真删,可恢复)。 */
export async function trashNote(
  sessionId: string,
  noteId: string,
): Promise<{ id: string; title: string; path: string; file: string }> {
  return call('trash', { sessionId, noteId })
}

/**
 * 读回收站清单。
 *
 * 必须带 `sessionId`(甚至 `workspaceKey`):回收站现在**跟着工作区走**
 * (`<root>/.dsh-notes/.trash`),主机得先知道问的是哪个工作区。
 */
export async function fetchTrash(sessionId: string): Promise<{ root: string; entries: TrashEntry[] }> {
  const query = new URLSearchParams({ sessionId })
  if (activeWorkspaceKey !== null) query.set('workspaceKey', activeWorkspaceKey)
  const response = await fetch(`${PREFIX}/trash/list?${query.toString()}`, { credentials: 'same-origin' })
  return (await unwrap(response)) as { root: string; entries: TrashEntry[] }
}

/** 从回收站恢复(原位置被占用则报错)。 */
export async function restoreTrash(
  sessionId: string,
  id: string,
): Promise<{ path: string; note: TreeNote }> {
  return call('trash/restore', { sessionId, id })
}

/** 彻底删除(`all` = 清空回收站;回收站按工作区存在,所以要 sessionId)。 */
export async function purgeTrash(
  sessionId: string,
  id: string | null,
  all = false,
): Promise<{ removed: number }> {
  return call('trash/purge', all ? { sessionId, all: true } : { sessionId, id })
}

/** 把外部内容导入成笔记(拖进来的 `.md`)。 */
export async function importNote(
  sessionId: string,
  name: string,
  text: string,
  collectionId: string | null = null,
): Promise<TreeNote> {
  return call('import', { sessionId, name, text, collectionId })
}

/** 调一条写路由。 */export async function call<T = any>(action: string, payload: Record<string, unknown>): Promise<T> {
  const body = activeWorkspaceKey === null ? payload : { workspaceKey: activeWorkspaceKey, ...payload }
  const response = await fetch(`${PREFIX}/${action}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return (await unwrap(response)) as T
}

/** 上传一张图片,返回可写进 markdown 的相对链接。 */
export async function uploadAsset(
  sessionId: string,
  noteId: string | null,
  name: string,
  bytes: Blob,
): Promise<{ absolutePath: string; relative: string; markdown: string }> {
  const query = new URLSearchParams({ sessionId, name })
  if (activeWorkspaceKey !== null) query.set('workspaceKey', activeWorkspaceKey)
  if (noteId !== null) query.set('noteId', noteId)
  const response = await fetch(`${PREFIX}/asset?${query.toString()}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': bytes.type || 'application/octet-stream' },
    body: bytes,
  })
  return unwrap(response)
}
