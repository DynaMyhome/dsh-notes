import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve as resolveNative } from 'node:path'

import { NoteService } from '../lib/service.js'
import { NOTE_SCAN_MAX_BYTES } from '../lib/search.js'

/**
 * 链接上下文(`service.linkContext`)的 Host 侧靶子:反链 + 出链 + 只读/范围/无缓存。
 * 纯解析边界见 `test/links.test.mjs`。
 */

const norm = (value) => String(value).replace(/\\/g, '/')

function versionOf(text) {
  return createHash('sha1').update(text).digest('hex').slice(0, 12)
}

function realContext(root) {
  const session = { header: { cwd: root } }
  return {
    sessions: { get: (id) => (String(id) === 'session-1' ? session : undefined) },
    sandboxPolicy: { resolve: () => undefined },
    fs: {
      resolve: async (path, options) => ({ path: resolveNative(options?.cwd ?? root, String(path)) }),
      processPath: (target) => String(target?.path ?? target),
      stat: async (target) => {
        try {
          const value = await stat(target.path)
          if (value.isDirectory()) return { type: 'directory', version: 'dir', size: 0 }
          return { type: 'file', version: versionOf(await readFile(target.path, 'utf8')), size: value.size }
        } catch {
          return undefined
        }
      },
      readText: async (target) => readFile(target.path, 'utf8'),
      readByteRange: async (target, range) => {
        const value = await readFile(target.path)
        return value.subarray(range.offset, range.offset + range.length)
      },
      writeText: async (target, text) => {
        await writeFile(target.path, text, 'utf8')
        return { version: versionOf(Buffer.from(text, 'utf8')) }
      },
      listDir: async () => [],
      watch: async () => async () => {},
    },
    logger: undefined,
    inject: () => () => {},
  }
}

async function setup(t) {
  const base = await mkdtemp(join(tmpdir(), 'dsh-notes-links-'))
  const root = join(base, 'ws')
  const store = join(base, 'store')
  await mkdir(join(root, 'notes'), { recursive: true })
  const service = new NoteService(realContext(root), {
    notesDir: 'notes',
    assetsDir: '.dsh-assets',
    storeDir: store,
    scanTtlMs: 8000,
    unfiledMax: 200,
    autosaveMs: 800,
    pasteImage: 'copy',
    watch: false,
    history: false,
  })
  t.after(async () => {
    service.dispose()
    await rm(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  })
  return { base, root, store, service }
}

async function writeNote(root, rel, id, body, { raw = false } = {}) {
  const file = join(root, rel)
  await mkdir(dirname(file), { recursive: true })
  const text = raw ? body : `---\ndsh-note-id: ${id}\n---\n${body}`
  await writeFile(file, text, 'utf8')
  return { file, path: norm(file), id, text }
}

async function addNote(root, service, rel, id, body, options) {
  const created = await writeNote(root, rel, id, body, options)
  await service.register({ sessionId: 'session-1', path: created.file })
  return created
}

async function snapshot(dir) {
  const rows = {}
  async function walk(current) {
    let entries
    try {
      entries = await readdir(current, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const full = join(current, entry.name)
      const key = norm(relative(dir, full))
      if (entry.isDirectory()) {
        rows[`${key}/`] = 'dir'
        await walk(full)
      } else {
        const info = await stat(full)
        rows[key] = `${info.size}:${info.mtimeMs}`
      }
    }
  }
  await walk(dir)
  return rows
}

/* -------------------------------------------------------------------- */
/* 主场景:反链来源行 + 出链去重/解析/上下文                               */
/* -------------------------------------------------------------------- */

const CURRENT_BODY = [
  '# 当前',
  '自引用 [[当前]]',
  '引用 [[论文A]] 和 [[论文A|A 的别名]]',
  '引用 [[论文B|B]] 和 [[缺失]]',
  '锚点 [[论文A#方法]] 和 [[论文A^块]]',
  '嵌入 ![[论文A]] 和 `[[论文A]]`',
  '```',
  '[[论文A]]',
  '```',
  '重复 [[论文B]]',
]
const NOTE_A_BODY = [
  '来自 A 的引用 [[当前]]',
  '第二行 [[当前|当前别名]]',
  '[[论文A]] 自引用',
  '嵌入 ![[当前]] 和 `[[当前]]`',
  '```',
  '[[当前]]',
  '```',
]
const NOTE_B_BODY = ['[[当前]] 多次 [[当前]]', '引 [[论文A]] 和 [[论文A#方法]]']

test('linkContext:反链带来源 noteId/title/行号/上下文,出链按 target 去重并解析(自引用/别名/#锚点不解析)', async (t) => {
  const { root, service } = await setup(t)
  // 故意乱序登记,返回顺序必须只由相对路径码点序决定
  const current = await addNote(root, service, 'notes/当前.md', 'n_cur', `${CURRENT_BODY.join('\n')}\n`)
  const noteA = await addNote(root, service, 'notes/论文A.md', 'n_a', `${NOTE_A_BODY.join('\n')}\n`)
  const noteB = await addNote(root, service, 'notes/论文B.md', 'n_b', `${NOTE_B_BODY.join('\n')}\n`)
  const alphaSource = await addNote(root, service, 'notes/Alpha来源.md', 'n_alpha_src', '[[当前]] 来自字典序靠前的来源\n')

  const result = await service.linkContext({ sessionId: 'session-1', noteId: 'n_cur' })
  assert.deepEqual(result.note, {
    noteId: 'n_cur',
    title: '当前',
    path: current.path,
    relPath: 'notes/当前.md',
  })
  assert.equal(result.scanned, 4)
  assert.equal(result.skipped, 0)
  assert.equal(result.ambiguous, false)
  assert.deepEqual(result.titleCandidates, [{ noteId: 'n_cur', title: '当前', path: current.path, relPath: 'notes/当前.md' }])
  assert.deepEqual(result.errors, [])

  // ---- 反链:只认能唯一解析到当前标题「当前」的显式链接(含本篇自引用) ----
  assert.deepEqual(result.backlinks.map((entry) => [entry.relPath, entry.line, entry.column, entry.alias]), [
    ['notes/Alpha来源.md', 4, 0, ''],
    ['notes/当前.md', 5, 4, ''],
    ['notes/论文A.md', 4, '来自 A 的引用 '.length, ''],
    ['notes/论文A.md', 5, '第二行 '.length, '当前别名'],
    ['notes/论文B.md', 4, 0, ''],
    ['notes/论文B.md', 4, '[[当前]] 多次 '.length, ''],
  ])
  assert.deepEqual(result.backlinks[0], {
    noteId: 'n_alpha_src',
    title: 'Alpha来源',
    path: alphaSource.path,
    relPath: 'notes/Alpha来源.md',
    line: 4,
    column: 0,
    start: 0,
    end: 6,
    target: '当前',
    alias: '',
    raw: '[[当前]]',
    prefix: '',
    suffix: ' 来自字典序靠前的来源',
    prefixTruncated: false,
    suffixTruncated: false,
  })
  const self = result.backlinks[1]
  assert.equal(self.noteId, 'n_cur')
  assert.equal(self.raw, '[[当前]]')
  assert.equal(self.prefix, '自引用 ')
  const aliasBacklink = result.backlinks[3]
  assert.equal(aliasBacklink.noteId, 'n_a')
  assert.equal(aliasBacklink.title, '论文A')
  assert.equal(aliasBacklink.path, noteA.path)
  assert.equal(aliasBacklink.raw, '[[当前|当前别名]]')
  assert.equal(aliasBacklink.target, '当前')
  assert.equal(aliasBacklink.alias, '当前别名')
  assert.equal(aliasBacklink.prefix, '第二行 ')
  assert.equal(aliasBacklink.suffix, '')
  // 论文B 同行两处都保留;论文A 的嵌入 / 行内码 / 围栏里的 [[当前]] 都不算反链
  const fromB = result.backlinks.filter((entry) => entry.noteId === 'n_b')
  assert.equal(fromB.length, 2)
  assert.equal(fromB[0].suffix, ' 多次 [[当前]]')
  assert.equal(fromB[1].prefix, '[[当前]] 多次 ')
  assert.equal(fromB[1].suffix, '')
  assert.equal(result.backlinks.filter((entry) => entry.noteId === 'n_a').length, 2)
  assert.equal(result.backlinks.some((entry) => entry.noteId === 'n_b' && entry.target !== '当前'), false)
  // 行号口径:1-based、按 CM6 的换行切分;列号是行内 0-based
  const rawCurrentLines = current.text.split(/\r\n?|\n/)
  for (const entry of result.backlinks) {
    const sourceText = entry.noteId === 'n_cur' ? current.text : entry.noteId === 'n_a' ? noteA.text : entry.noteId === 'n_b' ? noteB.text : alphaSource.text
    const sourceLine = sourceText.split(/\r\n?|\n/)[entry.line - 1]
    assert.equal(sourceLine.slice(entry.start, entry.end), entry.raw)
    assert.equal(entry.start, entry.column)
  }
  assert.equal(rawCurrentLines[4], '自引用 [[当前]]')

  // ---- 出链:按声明 target 去重(首次出现顺序),保留每一处出现位置 ----
  assert.deepEqual(result.outgoing.map((group) => [group.target, group.status, group.resolved, group.noteId, group.count]), [
    ['当前', 'resolved', true, 'n_cur', 1],
    ['论文A', 'resolved', true, 'n_a', 2],
    ['论文B', 'resolved', true, 'n_b', 2],
    ['缺失', 'unresolved', false, null, 1],
    ['论文A#方法', 'unresolved', false, null, 1],
    ['论文A^块', 'unresolved', false, null, 1],
  ])
  const [selfGroup, groupA, groupB, missing, anchored, blocked] = result.outgoing
  assert.equal(selfGroup.title, '当前')
  assert.equal(selfGroup.path, current.path)
  assert.equal(selfGroup.relPath, 'notes/当前.md')
  assert.deepEqual(selfGroup.candidates.map((entry) => entry.noteId), ['n_cur'])
  assert.deepEqual(selfGroup.occurrences.map((occ) => [occ.line, occ.column, occ.target, occ.alias, occ.raw]), [
    [5, 4, '当前', '', '[[当前]]'],
  ])
  assert.equal(groupA.title, '论文A')
  assert.equal(groupA.path, noteA.path)
  assert.equal(groupA.relPath, 'notes/论文A.md')
  assert.deepEqual(groupA.candidates.map((entry) => entry.noteId), ['n_a'])
  assert.deepEqual(groupA.occurrences.map((occ) => [occ.line, occ.column, occ.alias, occ.raw]), [
    [6, '引用 '.length, '', '[[论文A]]'],
    [6, '引用 [[论文A]] 和 '.length, 'A 的别名', '[[论文A|A 的别名]]'],
  ])
  const firstA = groupA.occurrences[0]
  assert.equal(firstA.start, '引用 '.length)
  assert.equal(firstA.end, '引用 '.length + '[[论文A]]'.length)
  assert.equal(firstA.target, '论文A')
  assert.equal(firstA.prefix, '引用 ')
  assert.equal(firstA.suffix, ' 和 [[论文A|A 的别名]]')
  assert.equal(firstA.prefixTruncated, false)
  assert.equal(firstA.suffixTruncated, false)
  // 嵌入 ![[论文A]]、行内码 `[[论文A]]`、围栏里的 [[论文A]] 都没进组
  assert.equal(groupA.count, 2)
  assert.equal(groupA.occurrences.some((occ) => occ.line === 9 || occ.line === 10 || occ.line === 11 || occ.line === 12), false)
  assert.equal(groupB.title, '论文B')
  assert.equal(groupB.path, noteB.path)
  assert.deepEqual(groupB.occurrences.map((occ) => [occ.line, occ.column, occ.alias, occ.raw]), [
    [7, '引用 '.length, 'B', '[[论文B|B]]'],
    [13, '重复 '.length, '', '[[论文B]]'],
  ])
  assert.deepEqual(missing, {
    target: '缺失',
    status: 'unresolved',
    resolved: false,
    noteId: null,
    title: null,
    path: null,
    relPath: null,
    candidates: [],
    count: 1,
    occurrences: [{
      line: 7,
      column: CURRENT_BODY[3].indexOf('[[缺失]]'),
      start: CURRENT_BODY[3].indexOf('[[缺失]]'),
      end: CURRENT_BODY[3].indexOf('[[缺失]]') + '[[缺失]]'.length,
      target: '缺失',
      alias: '',
      raw: '[[缺失]]',
      prefix: '引用 [[论文B|B]] 和 ',
      suffix: '',
      prefixTruncated: false,
      suffixTruncated: false,
    }],
  })
  // # 与 ^ 原样作为 target 字面量,不拆成标题锚点、也不解析到论文A
  assert.equal(anchored.status, 'unresolved')
  assert.equal(anchored.occurrences[0].target, '论文A#方法')
  assert.equal(anchored.occurrences[0].raw, '[[论文A#方法]]')
  assert.equal(anchored.occurrences[0].line, 8)
  assert.equal(blocked.status, 'unresolved')
  assert.equal(blocked.occurrences[0].target, '论文A^块')
  assert.equal(blocked.occurrences[0].line, 8)
  // 顺序稳定:同一状态重复调用结果完全一致
  const again = await service.linkContext({ sessionId: 'session-1', noteId: 'n_cur' })
  assert.deepEqual(again, result)
})

/* -------------------------------------------------------------------- */
/* 重名 / 未知 target / 标题精确匹配                                       */
/* -------------------------------------------------------------------- */

test('linkContext:重名标题 → outgoing ambiguous + candidates;不挑第一篇,也不伪造反链', async (t) => {
  const { root, service } = await setup(t)
  const dupA = await addNote(root, service, 'notes/dup-a/同名.md', 'n_dup_a', '甲 【同名笔记】\n')
  const dupB = await addNote(root, service, 'notes/dup-b/同名.md', 'n_dup_b', '乙\n')
  const referrer = await addNote(root, service, 'notes/引用者.md', 'n_ref', '引用 [[同名]] 与 [[同名|别名]]\n[[引用者]]\n')
  await addNote(root, service, 'notes/源头.md', 'n_src', '给同名 [[同名]]\n')

  const refResult = await service.linkContext({ sessionId: 'session-1', noteId: 'n_ref' })
  assert.equal(refResult.ambiguous, false)
  assert.deepEqual(refResult.outgoing.map((group) => [group.target, group.status, group.count]), [
    ['同名', 'ambiguous', 2],
    ['引用者', 'resolved', 1],
  ])
  const ambiguous = refResult.outgoing[0]
  assert.equal(ambiguous.resolved, false)
  assert.equal(ambiguous.noteId, null)
  assert.equal(ambiguous.title, null)
  assert.equal(ambiguous.path, null)
  assert.equal(ambiguous.relPath, null)
  assert.deepEqual(ambiguous.candidates, [
    { noteId: 'n_dup_a', title: '同名', path: dupA.path, relPath: 'notes/dup-a/同名.md' },
    { noteId: 'n_dup_b', title: '同名', path: dupB.path, relPath: 'notes/dup-b/同名.md' },
  ])
  assert.deepEqual(ambiguous.occurrences.map((occ) => [occ.line, occ.column, occ.alias, occ.target]), [
    [4, '引用 '.length, '', '同名'],
    [4, '引用 [[同名]] 与 '.length, '别名', '同名'],
  ])
  assert.equal(refResult.outgoing[1].noteId, 'n_ref')

  // 两篇同名笔记都把自己标成 ambiguous:链接 [[同名]] 不能唯一归属,因此两边的 backlinks 都为空
  for (const id of ['n_dup_a', 'n_dup_b']) {
    const result = await service.linkContext({ sessionId: 'session-1', noteId: id })
    assert.equal(result.ambiguous, true, `${id}: 当前标题在已登记笔记里不唯一`)
    assert.deepEqual(result.backlinks, [], `${id}: 重名时不能把来源归给某一篇`)
    assert.deepEqual(result.titleCandidates.map((entry) => entry.noteId), ['n_dup_a', 'n_dup_b'])
    assert.deepEqual(result.titleCandidates.map((entry) => entry.relPath), ['notes/dup-a/同名.md', 'notes/dup-b/同名.md'])
    assert.equal(result.scanned, 4)
    assert.equal(result.skipped, 0)
  }
  // 从「源头」看:[[同名]] 明确报 ambiguous,不是 resolved
  const sourceResult = await service.linkContext({ sessionId: 'session-1', noteId: 'n_src' })
  assert.equal(sourceResult.outgoing.length, 1)
  assert.equal(sourceResult.outgoing[0].status, 'ambiguous')
  assert.equal(sourceResult.outgoing[0].noteId, null)
  assert.equal(sourceResult.outgoing[0].candidates.length, 2)
  void referrer
})

test('linkContext:标题大小写敏感、精确匹配(不去 .md、不剥 #/^);字面含 # 的标题才解析到那篇', async (t) => {
  const { root, service } = await setup(t)
  const noteA = await addNote(root, service, 'notes/NoteA.md', 'n_a', '内容 A\n')
  const literalHash = await addNote(root, service, 'notes/NoteA#Section.md', 'n_hash', '标题字面带井号\n')
  const current = await addNote(
    root,
    service,
    'notes/Current.md',
    'n_cur',
    '[[NoteA]] [[notea]] [[NoteA.md]] [[NoteA#Section]] [[NoteA^block]] [[ NoteA | 别名 ]]\n',
  )
  const result = await service.linkContext({ sessionId: 'session-1', noteId: 'n_cur' })
  assert.deepEqual(result.outgoing.map((group) => [group.target, group.status, group.noteId, group.count]), [
    ['NoteA', 'resolved', 'n_a', 2],
    ['notea', 'unresolved', null, 1],
    ['NoteA.md', 'unresolved', null, 1],
    ['NoteA#Section', 'resolved', 'n_hash', 1],
    ['NoteA^block', 'unresolved', null, 1],
  ])
  const resolvedA = result.outgoing[0]
  assert.equal(resolvedA.path, noteA.path)
  assert.deepEqual(resolvedA.occurrences.map((occ) => [occ.column, occ.alias, occ.raw]), [
    [0, '', '[[NoteA]]'],
    ['[[NoteA]] [[notea]] [[NoteA.md]] [[NoteA#Section]] [[NoteA^block]] '.length, '别名', '[[ NoteA | 别名 ]]'],
  ])
  const hashGroup = result.outgoing[3]
  assert.equal(hashGroup.title, 'NoteA#Section')
  assert.equal(hashGroup.path, literalHash.path)
  assert.equal(hashGroup.candidates[0].noteId, 'n_hash')
  assert.equal(hashGroup.occurrences[0].raw, '[[NoteA#Section]]')
  // NoteA 的反链只来自两处真正指向「NoteA」的链接;[[NoteA#Section]] 不算
  const backA = await service.linkContext({ sessionId: 'session-1', noteId: 'n_a' })
  assert.deepEqual(backA.backlinks.map((entry) => [entry.noteId, entry.alias, entry.raw]), [
    ['n_cur', '', '[[NoteA]]'],
    ['n_cur', '别名', '[[ NoteA | 别名 ]]'],
  ])
  // 字面标题含 # 的那篇,反链来自 [[NoteA#Section]]
  const backHash = await service.linkContext({ sessionId: 'session-1', noteId: 'n_hash' })
  assert.deepEqual(backHash.backlinks.map((entry) => [entry.noteId, entry.target, entry.raw]), [
    ['n_cur', 'NoteA#Section', '[[NoteA#Section]]'],
  ])
  assert.equal(current.path.endsWith('/notes/Current.md'), true)
})

/* -------------------------------------------------------------------- */
/* 工作区/登记范围约束                                                    */
/* -------------------------------------------------------------------- */

test('linkContext:只扫描当前工作区已登记笔记;拒绝跨工作区 noteId / 任意路径 / 插件数据与回收站条目', async (t) => {
  const { base, root, service } = await setup(t)
  const current = await addNote(root, service, 'notes/当前.md', 'n_cur', '[[目标]] [[未登记目标]] [[外部目标]]\n')
  const target = await addNote(root, service, 'notes/目标.md', 'n_t', '[[当前]]\n')
  await writeNote(root, 'notes/未登记来源.md', 'n_unreg', '[[当前]] [[目标]]\n')
  await writeNote(root, '.dsh-notes/secret.md', 'n_secret', '[[当前]] [[目标]]\n')
  await writeNote(root, '.dsh-notes/.trash/t_1-回收.md', 'n_trash_bin', '[[当前]] [[目标]]\n')
  await writeNote(root, '.trash/rec.md', 'n_trash', '[[当前]] [[目标]]\n')
  const outside = await writeNote(base, 'outside.md', 'n_outside', '[[当前]] [[目标]]\n')

  // 第二个已登记工作区(面板切工作区):同样登记一篇引用本工作区标题的笔记
  const otherRoot = join(base, 'other')
  await mkdir(join(otherRoot, 'notes'), { recursive: true })
  const otherFile = await writeNote(otherRoot, 'notes/Other.md', 'n_other', '[[当前]] [[目标]]\n')
  const opened = await service.openWorkspace({ sessionId: 'session-1', root: otherRoot })
  const savedSessions = service.ctx.sessions
  service.ctx.sessions = { get: (id) => (id === 'session-other' ? { header: { cwd: otherRoot } } : undefined) }
  try {
    await service.register({ sessionId: 'session-other', path: otherFile.file, workspaceKey: opened.key })
  } finally {
    service.ctx.sessions = savedSessions
  }

  // 防御:即使索引里混进这些路径/其它工作区条目,也绝不能读它们或让它们成为来源/目标
  const own = await service.workspaceOf('session-1')
  const registry = await service.registryFor(own.key, { root: own.root, name: own.name })
  registry.addNote({ id: 'n_protected', path: norm(join(root, '.dsh-notes', 'secret.md')), workspaceKey: own.key, title: 'secret' })
  registry.addNote({ id: 'n_trash_root', path: norm(join(root, '.trash', 'rec.md')), workspaceKey: own.key, title: 'rec' })
  registry.addNote({ id: 'n_outside', path: outside.path, workspaceKey: own.key, title: 'outside' })
  // 与「当前」同名、但路径在工作区外的条目不能参与标题解析(否则 [[当前]] 会变 ambiguous)
  registry.addNote({ id: 'n_fake_dup', path: norm(join(base, 'outside-dir', '当前.md')), workspaceKey: own.key, title: '当前' })

  const fs = service.ctx.fs
  const realRead = fs.readText
  let readPaths = []
  fs.readText = async (target, ...rest) => {
    readPaths.push(norm(target.path))
    return realRead(target, ...rest)
  }
  let result
  let otherResult
  let ownReads = []
  try {
    result = await service.linkContext({ sessionId: 'session-1', noteId: 'n_cur' })
    ownReads = readPaths.slice()
    readPaths = []
    otherResult = await service.linkContext({ sessionId: 'session-1', workspaceKey: opened.key, noteId: 'n_other' })
  } finally {
    fs.readText = realRead
  }
  assert.deepEqual(result.note, { noteId: 'n_cur', title: '当前', path: current.path, relPath: 'notes/当前.md' })
  assert.equal(result.scanned, 2, '只有「当前」与「目标」两篇被读')
  assert.equal(result.skipped, 4)
  assert.deepEqual(
    Object.fromEntries(result.errors.map((entry) => [entry.noteId, entry.code])),
    { n_protected: 'PROTECTED_PATH', n_trash_root: 'PROTECTED_PATH', n_outside: 'OUTSIDE', n_fake_dup: 'OUTSIDE' },
  )
  assert.deepEqual(result.outgoing.map((group) => [group.target, group.status, group.noteId]), [
    ['目标', 'resolved', 'n_t'],
    ['未登记目标', 'unresolved', null],
    ['外部目标', 'unresolved', null],
  ])
  assert.equal(result.ambiguous, false, '工作区外的同名条目不算候选')
  assert.deepEqual(result.titleCandidates.map((entry) => entry.noteId), ['n_cur'])
  assert.deepEqual(result.backlinks.map((entry) => [entry.noteId, entry.title, entry.relPath, entry.line, entry.column, entry.raw]), [
    ['n_t', '目标', 'notes/目标.md', 4, 0, '[[当前]]'],
  ])
  assert.equal(target.path.endsWith('/notes/目标.md'), true)
  assert.equal(ownReads.includes(outside.path), false)
  assert.equal(ownReads.some((path) => path.includes('.dsh-notes') || path.includes('/.trash/')), false)
  assert.equal(ownReads.some((path) => path.endsWith('/notes/未登记来源.md')), false)
  assert.equal(ownReads.some((path) => path.endsWith('/other/notes/Other.md')), false)
  assert.deepEqual(ownReads.slice().sort(), [current.path, target.path].sort())

  // 另一个工作区:只看到它自己的已登记笔记,不借用当前工作区的同名标题
  assert.equal(otherResult.note.noteId, 'n_other')
  assert.equal(otherResult.note.title, 'Other')
  assert.equal(otherResult.scanned, 1)
  assert.equal(otherResult.skipped, 0)
  assert.deepEqual(otherResult.backlinks, [])
  assert.deepEqual(otherResult.outgoing.map((group) => [group.target, group.status]), [
    ['当前', 'unresolved'],
    ['目标', 'unresolved'],
  ])

  // 不能借参数跨工作区/越界/读任意路径
  await assert.rejects(
    () => service.linkContext({ sessionId: 'session-1', noteId: 'n_other' }),
    (error) => error.code === 'NOT_FOUND',
    '其它工作区的 noteId 在当前工作区必须 NOT_FOUND',
  )
  for (const badId of ['n_secret', 'n_trash_root', 'n_outside', 'n_fake_dup', 'no-such-note', '../outside.md', current.path]) {
    await assert.rejects(
      () => service.linkContext({ sessionId: 'session-1', noteId: badId }),
      (error) => error.code === 'NOT_FOUND',
      `${badId} 不能命中`,
    )
  }
  await assert.rejects(() => service.linkContext({ sessionId: 'session-1', noteId: '' }), (error) => error.code === 'INVALID')
  await assert.rejects(() => service.linkContext({ sessionId: 'session-1' }), (error) => error.code === 'INVALID')
  await assert.rejects(
    () => service.linkContext({ sessionId: 'session-1', workspaceKey: 'not-registered', noteId: 'n_cur' }),
    (error) => error.code === 'WORKSPACE_UNKNOWN',
  )
  await assert.rejects(
    () => service.linkContext({ sessionId: 'nobody', noteId: 'n_cur' }),
    (error) => error.code === 'WORKSPACE_UNAVAILABLE',
  )
})

/* -------------------------------------------------------------------- */
/* 失败隔离、当前笔记错误、CRLF                                             */
/* -------------------------------------------------------------------- */

test('linkContext:来源笔记读取失败/丢失只计 skipped+errors,其它反链照常;当前笔记不可读则明确报错', async (t) => {
  const { root, service } = await setup(t)
  const current = await addNote(root, service, 'notes/Current.md', 'n_cur', '[[目标]]\n')
  await addNote(root, service, 'notes/目标.md', 'n_t', '[[当前]] [[Current]]\n')
  const bad = await addNote(root, service, 'notes/Bad.md', 'n_bad', '[[当前]] [[Current]]\n')
  const gone = await addNote(root, service, 'notes/Gone.md', 'n_gone', '[[当前]] [[Current]]\n')
  await rm(gone.file)
  const fs = service.ctx.fs
  const realRead = fs.readText
  fs.readText = async (target, ...rest) => {
    if (norm(target.path).endsWith('/Bad.md')) {
      const error = new Error('permission denied')
      error.code = 'FS_PERMISSION_DENIED'
      throw error
    }
    return realRead(target, ...rest)
  }
  let result
  try {
    result = await service.linkContext({ sessionId: 'session-1', noteId: 'n_cur' })
  } finally {
    fs.readText = realRead
  }
  assert.equal(result.scanned, 2)
  assert.equal(result.skipped, 2)
  assert.deepEqual(
    result.errors.map((entry) => [entry.noteId, entry.path, entry.code]),
    [
      ['n_bad', bad.path, 'FS_PERMISSION_DENIED'],
      ['n_gone', gone.path, 'NOT_FOUND'],
    ],
  )
  // 目标笔记里 [[当前]] 没有同名笔记,[[Current]] 才指向 Current 的标题
  assert.deepEqual(result.outgoing.map((group) => [group.target, group.status, group.noteId]), [['目标', 'resolved', 'n_t']])
  assert.deepEqual(result.backlinks.map((entry) => [entry.noteId, entry.target]), [['n_t', 'Current']])

  // 当前笔记本身被删 → 不能回一份空 outgoings 假装成功
  await rm(current.file)
  await assert.rejects(
    () => service.linkContext({ sessionId: 'session-1', noteId: 'n_cur' }),
    (error) => error.code === 'NOT_FOUND',
  )
})

test('linkContext:当前笔记超过读取上限 → FS_TOO_LARGE(其它来源的上限跳过已由搜索共用测试覆盖)', async (t) => {
  const { root, service } = await setup(t)
  await addNote(root, service, 'notes/Huge.md', 'n_huge', `开头 [[目标]] ${'x'.repeat(NOTE_SCAN_MAX_BYTES)}`)
  await assert.rejects(
    () => service.linkContext({ sessionId: 'session-1', noteId: 'n_huge' }),
    (error) => error.code === 'FS_TOO_LARGE',
  )
})

test('linkContext:CRLF 来源与当前笔记的行号/列号按 CM6 口径,上下文不带 CR', async (t) => {
  const { root, service } = await setup(t)
  const currentRaw = '---\r\ndsh-note-id: n_cur_crlf\r\n---\r\n\r\n第一行\r\n[[目标|别名]] 尾\r\n'
  const current = await writeNote(root, 'notes/当前CRLF.md', 'n_cur_crlf', currentRaw, { raw: true })
  await service.register({ sessionId: 'session-1', path: current.file })
  const sourceRaw = '---\r\ndsh-note-id: n_src_crlf\r\n---\r\n第一行\r\n前 [[当前CRLF|别名]] 中\r\n第三行\r\n[[当前CRLF]]\r\n'
  const source = await writeNote(root, 'notes/来源CRLF.md', 'n_src_crlf', sourceRaw, { raw: true })
  await service.register({ sessionId: 'session-1', path: source.file })
  await addNote(root, service, 'notes/目标.md', 'n_target', '目标正文\n')

  const result = await service.linkContext({ sessionId: 'session-1', noteId: 'n_cur_crlf' })
  assert.equal(result.note.title, '当前CRLF')
  assert.equal(result.note.relPath, 'notes/当前CRLF.md')
  // 当前笔记的出链:第 6 行 `[[目标|别名]]`(第 4 行空行不吞行号)
  assert.deepEqual(result.outgoing.map((group) => [group.target, group.status, group.noteId, group.occurrences.length]), [
    ['目标', 'resolved', 'n_target', 1],
  ])
  const occurrence = result.outgoing[0].occurrences[0]
  assert.deepEqual(
    [occurrence.line, occurrence.column, occurrence.start, occurrence.end, occurrence.alias, occurrence.raw, occurrence.prefix, occurrence.suffix, occurrence.prefixTruncated, occurrence.suffixTruncated],
    [6, 0, 0, '[[目标|别名]]'.length, '别名', '[[目标|别名]]', '', ' 尾', false, false],
  )
  // 反链:来源 CRLF 文件的第 5 行与第 7 行(1-based),上下文与 raw 不带 \r
  assert.deepEqual(result.backlinks.map((entry) => [entry.noteId, entry.line, entry.column, entry.alias, entry.raw, entry.prefix, entry.suffix]), [
    ['n_src_crlf', 5, '前 '.length, '别名', '[[当前CRLF|别名]]', '前 ', ' 中'],
    ['n_src_crlf', 7, 0, '', '[[当前CRLF]]', '', ''],
  ])
  for (const entry of [...result.backlinks, ...result.outgoing[0].occurrences]) {
    for (const field of [entry.raw, entry.target, entry.alias, entry.prefix, entry.suffix]) {
      assert.equal(String(field).includes('\r'), false)
    }
  }
  assert.equal(result.outgoing[0].occurrences[0].line, 6)
})

/* -------------------------------------------------------------------- */
/* 无缓存一致性:外部修改 / 重命名 / 移入回收站                              */
/* -------------------------------------------------------------------- */

test('linkContext:无缓存 —— 外部修改、重命名、移入回收站后下一次调用立刻反映磁盘与索引的新状态', async (t) => {
  const { root, service } = await setup(t)
  const current = await addNote(root, service, 'notes/当前.md', 'n_cur', '[[论文A]]\n')
  const noteA = await addNote(root, service, 'notes/论文A.md', 'n_a', '内容 A\n')
  const noteB = await addNote(root, service, 'notes/论文B.md', 'n_b', '内容 B\n')
  const source = await addNote(root, service, 'notes/来源.md', 'n_src', '第一行\n引用 [[当前]]\n')

  const initial = await service.linkContext({ sessionId: 'session-1', noteId: 'n_cur' })
  assert.deepEqual(initial.outgoing.map((group) => [group.target, group.status, group.noteId]), [['论文A', 'resolved', 'n_a']])
  assert.deepEqual(initial.backlinks.map((entry) => [entry.relPath, entry.line, entry.column, entry.raw]), [
    ['notes/来源.md', 5, '引用 '.length, '[[当前]]'],
  ])

  // 1) 外部编辑器直接改写来源笔记:旧行消失,新行号/别名/上下文立刻生效
  await writeFile(
    source.file,
    '---\ndsh-note-id: n_src\n---\n新的开头\n[[当前]] 被移动\n[[当前|别名]] 再次\n',
    'utf8',
  )
  const moved = await service.linkContext({ sessionId: 'session-1', noteId: 'n_cur' })
  assert.deepEqual(moved.backlinks.map((entry) => [entry.line, entry.column, entry.alias, entry.raw, entry.prefix, entry.suffix]), [
    [5, 0, '', '[[当前]]', '', ' 被移动'],
    [6, 0, '别名', '[[当前|别名]]', '', ' 再次'],
  ])

  // 2) 外部改写当前笔记:出链按新内容/新顺序重算
  await writeFile(current.file, '---\ndsh-note-id: n_cur\n---\n新 [[论文B]]\n[[论文A]]\n', 'utf8')
  const changed = await service.linkContext({ sessionId: 'session-1', noteId: 'n_cur' })
  assert.deepEqual(changed.outgoing.map((group) => [group.target, group.status, group.noteId, group.occurrences[0].line]), [
    ['论文B', 'resolved', 'n_b', 4],
    ['论文A', 'resolved', 'n_a', 5],
  ])
  assert.deepEqual(changed.backlinks.map((entry) => [entry.line, entry.alias]), [
    [5, ''],
    [6, '别名'],
  ])
  // 来源笔记仍指向旧标题「当前」(不影响论文A);而当前笔记刚改出的 [[论文A]] 立刻成为论文A 的反链
  assert.deepEqual(
    (await service.linkContext({ sessionId: 'session-1', noteId: 'n_a' })).backlinks.map((entry) => [entry.noteId, entry.line, entry.target]),
    [['n_cur', 5, '论文A']],
  )

  // 3) 重命名 论文A → 论文新名(显式用户动作,更新磁盘与索引):旧 target 变 unresolved
  const renamed = await service.renameNote({ sessionId: 'session-1', noteId: 'n_a', title: '论文新名' })
  assert.equal(renamed.path, noteA.path.replace('论文A.md', '论文新名.md'))
  const afterRename = await service.linkContext({ sessionId: 'session-1', noteId: 'n_cur' })
  assert.deepEqual(afterRename.outgoing.map((group) => [group.target, group.status, group.noteId]), [
    ['论文B', 'resolved', 'n_b'],
    ['论文A', 'unresolved', null],
  ])
  // 来源笔记外部补上 [[论文新名]]:重命名后的目标立刻可按新标题解析并形成其反链
  await writeFile(
    source.file,
    '---\ndsh-note-id: n_src\n---\n新的开头\n[[当前]] 被移动\n[[当前|别名]] 再次\n[[论文新名]] 和 [[论文A]]\n',
    'utf8',
  )
  const afterRenameSource = await service.linkContext({ sessionId: 'session-1', noteId: 'n_a' })
  assert.equal(afterRenameSource.note.title, '论文新名')
  assert.equal(afterRenameSource.note.relPath, 'notes/论文新名.md')
  assert.equal(afterRenameSource.note.path, renamed.path)
  assert.deepEqual(afterRenameSource.backlinks.map((entry) => [entry.line, entry.column, entry.target, entry.raw]), [
    [7, 0, '论文新名', '[[论文新名]]'],
  ])
  // 新标题当前笔记自身的出链不受影响
  assert.equal(afterRenameSource.outgoing.length, 0)
  // 旧标题 论文A 现在没有任何已登记笔记拥有,linkContext 旧 id 仍是同一篇(标题已变)
  assert.equal((await service.linkContext({ sessionId: 'session-1', noteId: 'n_cur' })).outgoing[1].status, 'unresolved')

  // 4) 移入回收站(显式用户动作):registry 移除 → 出链目标立刻变 unresolved,被删笔记查不到
  const trashed = await service.trashNote({ sessionId: 'session-1', noteId: 'n_b' })
  assert.equal(trashed.id.startsWith('t_'), true)
  assert.equal(trashed.title, '论文B')
  assert.equal(trashed.path, noteB.path)
  const afterTrash = await service.linkContext({ sessionId: 'session-1', noteId: 'n_cur' })
  assert.deepEqual(afterTrash.outgoing.map((group) => [group.target, group.status, group.noteId]), [
    ['论文B', 'unresolved', null],
    ['论文A', 'unresolved', null],
  ])
  // 回收站里的文件不再当来源参与扫描:来源笔记 CRLF? 这里只有正常文件,直接验证 n_b 不可查
  await assert.rejects(
    () => service.linkContext({ sessionId: 'session-1', noteId: 'n_b' }),
    (error) => error.code === 'NOT_FOUND',
  )
  assert.equal(noteB.path.endsWith('/notes/论文B.md'), true)
  void noteA
})

/* -------------------------------------------------------------------- */
/* 只读                                                                  */
/* -------------------------------------------------------------------- */

test('linkContext:只读 —— 调用前后工作区/索引/存储的文件集合、大小、mtime 完全一致,不调用 writeText', async (t) => {
  const { base, root, service } = await setup(t)
  const current = await addNote(root, service, 'notes/当前.md', 'n_cur', '参考 [[论文A|A]] 与 [[不存在]]\n自 [[当前]]\n')
  await addNote(root, service, 'notes/论文A.md', 'n_a', '回链 [[当前]]\n')
  // 预热一次,排除第一次进入工作区时既有读路由的机器状态更新
  await service.linkContext({ sessionId: 'session-1', noteId: 'n_cur' })
  const before = await snapshot(base)
  let writes = 0
  const fs = service.ctx.fs
  const realWrite = fs.writeText
  fs.writeText = async (...args) => {
    writes += 1
    return realWrite(...args)
  }
  try {
    const first = await service.linkContext({ sessionId: 'session-1', noteId: 'n_cur' })
    assert.equal(first.backlinks.length, 2, '来源 A 一条 + 自引用一条')
    assert.deepEqual(first.outgoing.map((group) => group.target), ['论文A', '不存在', '当前'])
    const second = await service.linkContext({ sessionId: 'session-1', noteId: 'n_a' })
    assert.equal(second.backlinks.length, 1)
    await assert.rejects(() => service.linkContext({ sessionId: 'session-1', noteId: 'nope' }), (error) => error.code === 'NOT_FOUND')
  } finally {
    fs.writeText = realWrite
  }
  const after = await snapshot(base)
  assert.deepEqual(after, before, '链接上下文不写任何用户内容/索引/历史/派生文件')
  assert.equal(writes, 0)
  assert.equal(current.path.endsWith('/notes/当前.md'), true)
})
