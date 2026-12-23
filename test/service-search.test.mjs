import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve as resolveNative } from 'node:path'

import { NoteService } from '../lib/service.js'
import { foldSearchCase, NOTE_SCAN_MAX_BYTES, scanNoteText, SEARCH_DEFAULT_LIMIT, SEARCH_MAX_MATCHES, SEARCH_MAX_MATCHES_PER_NOTE } from '../lib/search.js'

/**
 * 跨笔记全文检索(`service.searchNotes`)的 Host 侧靶子。
 *
 * 用**真实临时文件** + 与运行时同构的假 fs(带版本、readText/stat);索引由真实的
 * `service.register` 登记(测试准备阶段允许写,被测调用本身只读)。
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
  const base = await mkdtemp(join(tmpdir(), 'dsh-notes-search-'))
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

async function writeNote(base, root, rel, id, body, { raw = false } = {}) {
  const file = join(root, rel)
  await mkdir(dirname(file), { recursive: true })
  const text = raw ? body : `---\ndsh-note-id: ${id}\n---\n${body}`
  await writeFile(file, text, 'utf8')
  return { file, path: norm(file), id, text }
}

async function addNote(base, root, service, rel, id, body, options) {
  const created = await writeNote(base, root, rel, id, body, options)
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
/* 纯匹配函数                                                             */
/* -------------------------------------------------------------------- */

test('纯匹配:空查询、逐行不重叠、CRLF/孤立 CR 行号、长行上下文有界', () => {
  assert.deepEqual(scanNoteText('anything', ''), { matches: [], truncated: false })
  const repeated = scanNoteText('aaaa\r\naaaa', 'aa')
  assert.deepEqual(repeated.matches.map((m) => [m.line, m.column, m.end, m.match]), [
    [1, 0, 2, 'aa'],
    [1, 2, 4, 'aa'],
    [2, 0, 2, 'aa'],
    [2, 2, 4, 'aa'],
  ])
  assert.equal(repeated.truncated, false)
  // 不跨行:查询含换行不会按"任意换行"匹配
  assert.deepEqual(scanNoteText('甲\n乙', '甲\n乙').matches, [])
  // limit 只在"确实还有下一条"时置 truncated
  assert.equal(scanNoteText('a a', 'a', { limit: 2 }).truncated, false)
  const capped = scanNoteText('a a', 'a', { limit: 1 })
  assert.equal(capped.matches.length, 1)
  assert.equal(capped.truncated, true)
  // 大小写折叠保持 UTF-16 长度(İ 折叠会变长,因此保留原样,不产生错位列号)
  assert.equal(foldSearchCase('İA').length, 'İA'.length)
  assert.equal(foldSearchCase('ABC'), 'abc')
  const turkish = scanNoteText('İx abc', 'abc')
  assert.deepEqual(turkish.matches.map((m) => [m.column, m.match]), [[3, 'abc']])
})

/* -------------------------------------------------------------------- */
/* Host:输入与空查询                                                     */
/* -------------------------------------------------------------------- */

test('searchNotes:空 / 纯空白查询返回空结果且一篇正文都不读;仍先解析工作区', async (t) => {
  const { base, root, service } = await setup(t)
  await addNote(base, root, service, 'notes/a.md', 'n_a', 'Needle here\n')
  const fs = service.ctx.fs
  let reads = 0
  const realRead = fs.readText
  fs.readText = async (...args) => {
    reads += 1
    return realRead(...args)
  }
  for (const query of ['', '   ', '\t\r\n ']) {
    const result = await service.searchNotes({ sessionId: 'session-1', query })
    assert.deepEqual(result, {
      query: '',
      scanned: 0,
      skipped: 0,
      truncated: false,
      limit: SEARCH_DEFAULT_LIMIT,
      matches: [],
      errors: [],
    })
  }
  assert.equal(reads, 0, '空查询不能读正文,更不能回全库')
  // 鉴权先于"空查询早退":给不出会话 / 未登记工作区照常拒绝
  await assert.rejects(() => service.searchNotes({ sessionId: 'nobody', query: '' }), (error) => error.code === 'WORKSPACE_UNAVAILABLE')
  await assert.rejects(
    () => service.searchNotes({ sessionId: 'session-1', workspaceKey: 'not-registered', query: 'needle' }),
    (error) => error.code === 'WORKSPACE_UNKNOWN',
  )
})

test('searchNotes:中英文大小写不敏感,命中带准确行列、原文大小写与上下文', async (t) => {
  const { base, root, service } = await setup(t)
  const alpha = await addNote(base, root, service, 'notes/Alpha.md', 'n_1', 'Alpha beta\nline two\nALPHA upper\nalpha lower\n')
  const chinese = await addNote(base, root, service, 'notes/中文.md', 'n_zh', '这里研究跨阻放大器(TIA)。\n另一个 tia 与 Tia。\n')
  const result = await service.searchNotes({ sessionId: 'session-1', query: 'alpha' })
  assert.equal(result.query, 'alpha')
  assert.equal(result.scanned, 2)
  assert.equal(result.skipped, 0)
  assert.equal(result.truncated, false)
  assert.equal(result.errors.length, 0)
  assert.deepEqual(result.matches.map((m) => [m.noteId, m.title, m.line, m.column, m.match]), [
    ['n_1', 'Alpha', 4, 0, 'Alpha'],
    ['n_1', 'Alpha', 6, 0, 'ALPHA'],
    ['n_1', 'Alpha', 7, 0, 'alpha'],
  ])
  const first = result.matches[0]
  assert.equal(first.path, alpha.path)
  assert.equal(first.relPath, 'notes/Alpha.md')
  assert.equal(first.start, 0)
  assert.equal(first.end, 5)
  assert.equal(first.prefix, '')
  assert.equal(first.suffix, ' beta')
  assert.equal(first.prefixTruncated, false)
  assert.equal(first.suffixTruncated, false)
  assert.equal('lineText' in first, false, '不返回整行/整篇正文')

  const tia = await service.searchNotes({ sessionId: 'session-1', query: 'TIA' })
  const chineseLines = ['这里研究跨阻放大器(TIA)。', '另一个 tia 与 Tia。']
  assert.deepEqual(tia.matches.map((m) => [m.noteId, m.title, m.line, m.column, m.match]), [
    ['n_zh', '中文', 4, chineseLines[0].indexOf('TIA'), 'TIA'],
    ['n_zh', '中文', 5, chineseLines[1].indexOf('tia'), 'tia'],
    ['n_zh', '中文', 5, chineseLines[1].indexOf('Tia'), 'Tia'],
  ])
  const zh = tia.matches[0]
  assert.equal(zh.path, chinese.path)
  assert.equal(zh.relPath, 'notes/中文.md')
  assert.equal(zh.prefix, '这里研究跨阻放大器(')
  assert.equal(zh.suffix, ')。')
  assert.equal(zh.match, 'TIA')
  // 查询两端空白被 trim,响应回显生效的查询
  const trimmed = await service.searchNotes({ sessionId: 'session-1', query: '  alpha  ' })
  assert.equal(trimmed.query, 'alpha')
  assert.equal(trimmed.matches.length, 3)
})

test('searchNotes:正则元字符按字面,Markdown 符号可搜', async (t) => {
  const { base, root, service } = await setup(t)
  const content = [
    'a.b axb a+b aab',
    'plain (paren) [bracket] $x$ *star* _under_ `tick`',
    '[[链接目标]] 和 **粗体** 以及 | 竖线 ^ 脱字符 \\ 反斜线 ? 问号 + 加号 ( ) {2}',
    'regex literal .* 和 a.*b',
  ].join('\n')
  await addNote(base, root, service, 'notes/符号.md', 'n_symbols', `${content}\n`)
  const lines = content.split('\n')
  const query = async (q) => {
    const result = await service.searchNotes({ sessionId: 'session-1', query: q })
    return result.matches.map((m) => [m.line, m.column, m.match])
  }
  // `.` / `+` / `*` 不是量词:只命中字面出现的位置
  assert.deepEqual(await query('a.b'), [[4, 0, 'a.b']])
  assert.deepEqual(await query('a+b'), [[4, 8, 'a+b']])
  assert.deepEqual(await query('(paren)'), [[5, lines[1].indexOf('(paren)'), '(paren)']])
  assert.deepEqual(await query('[bracket]'), [[5, lines[1].indexOf('[bracket]'), '[bracket]']])
  assert.deepEqual(await query('$x$'), [[5, lines[1].indexOf('$x$'), '$x$']])
  const stars = []
  lines.forEach((line, index) => {
    for (let column = 0; column < line.length; column += 1) {
      if (line[column] === '*') stars.push([index + 4, column, '*'])
    }
  })
  assert.ok(stars.length >= 8, '测试数据里应同时有强调、粗体和正则式里的 *')
  assert.deepEqual(await query('*'), stars)
  // `.*` / `a.*b` 若当正则会匹配整行/axb,这里只匹配字面
  assert.deepEqual(await query('.*'), [
    [7, lines[3].indexOf('.*'), '.*'],
    [7, lines[3].indexOf('a.*b') + 1, '.*'],
  ])
  assert.deepEqual(await query('a.*b'), [[7, lines[3].indexOf('a.*b'), 'a.*b']])
  assert.deepEqual(await query('[[链接目标]]'), [[6, 0, '[[链接目标]]']])
  assert.deepEqual(await query('**粗体**'), [[6, lines[2].indexOf('**粗体**'), '**粗体**']])
  assert.deepEqual(await query('^'), [[6, lines[2].indexOf('^'), '^']])
  assert.deepEqual(await query('\\'), [[6, lines[2].indexOf('\\'), '\\']])
  assert.deepEqual(await query('|'), [[6, lines[2].indexOf('|'), '|']])
  // 不存在的正则式子不会匹配别的东西
  assert.deepEqual(await query('a.{1,2}b'), [])
  assert.deepEqual(await query('\\d+'), [])
})

test('searchNotes:检索范围是磁盘原文全篇(frontmatter 也参与;只有链接解析才排除 frontmatter)', async (t) => {
  const { base, root, service } = await setup(t)
  const raw = ['---', 'dsh-note-id: n_fm', 'title: 跨阻放大器', 'tags: [TIA]', '---', '正文第一行'].join('\n')
  const created = await writeNote(base, root, 'notes/属性.md', 'n_fm', raw, { raw: true })
  await service.register({ sessionId: 'session-1', path: created.file })
  const result = await service.searchNotes({ sessionId: 'session-1', query: 'tia' })
  assert.deepEqual(result.matches.map((m) => [m.line, m.column, m.match]), [[4, 7, 'TIA']])
  const title = await service.searchNotes({ sessionId: 'session-1', query: '跨阻放大器' })
  assert.deepEqual(title.matches.map((m) => [m.line, m.column, m.match]), [[3, 7, '跨阻放大器']])
})

test('searchNotes:多行、多命中、重复命中与长行截断(有界上下文,不返整行)', async (t) => {
  const { base, root, service } = await setup(t)
  const longLine = `${'x'.repeat(100)}NEEDLE${'y'.repeat(100)}NEEDLE${'z'.repeat(20)}`
  const body = [longLine, '第二行', '多行 needle 与 Needle'].join('\n')
  await addNote(base, root, service, 'notes/长行.md', 'n_long', `${body}\n`)
  const result = await service.searchNotes({ sessionId: 'session-1', query: 'needle' })
  assert.equal(result.scanned, 1)
  assert.equal(result.truncated, false)
  assert.deepEqual(result.matches.map((m) => [m.line, m.column, m.end, m.match]), [
    [4, 100, 106, 'NEEDLE'],
    [4, 206, 212, 'NEEDLE'],
    [6, 3, 9, 'needle'],
    [6, 12, 18, 'Needle'],
  ])
  const first = result.matches[0]
  assert.equal(first.prefix, 'x'.repeat(40))
  assert.equal(first.suffix, 'y'.repeat(40))
  assert.equal(first.prefix.length, 40)
  assert.equal(first.suffix.length, 40)
  assert.equal(first.prefixTruncated, true)
  assert.equal(first.suffixTruncated, true)
  const second = result.matches[1]
  assert.equal(second.prefix, 'y'.repeat(40))
  assert.equal(second.suffix, 'z'.repeat(20))
  assert.equal(second.prefixTruncated, true)
  assert.equal(second.suffixTruncated, false, '行尾只有 20 个字符,后缀未被截断')
  assert.equal(first.start, 100)
  // 返回对象里没有任何字段携带整行(prefix/match/suffix 合起来远小于行宽)
  const bodyLines = [longLine, '第二行', '多行 needle 与 Needle']
  for (const match of result.matches) {
    assert.ok(match.prefix.length <= 40 && match.suffix.length <= 40)
    assert.equal(match.end - match.start, match.match.length)
    const sourceLine = bodyLines[match.line - 4]
    assert.equal(sourceLine.slice(match.start, match.end), match.match)
    assert.equal(Object.values(match).includes(longLine), false)
  }
  // 第三行的前缀/后缀就是原行片段
  assert.equal(result.matches[2].prefix, '多行 ')
  assert.equal(result.matches[2].suffix, ' 与 Needle')

  const repeated = await service.searchNotes({ sessionId: 'session-1', query: 'aa' })
  assert.deepEqual(repeated.matches, [], '长行/中文行里没有字面 aa')
  await addNote(base, root, service, 'notes/重复.md', 'n_rep', 'aaaa\naaaa\n')
  const again = await service.searchNotes({ sessionId: 'session-1', query: 'aa' })
  assert.deepEqual(again.matches.map((m) => [m.noteId, m.line, m.column, m.end, m.match]), [
    ['n_rep', 4, 0, 2, 'aa'],
    ['n_rep', 4, 2, 4, 'aa'],
    ['n_rep', 5, 0, 2, 'aa'],
    ['n_rep', 5, 2, 4, 'aa'],
  ])
})

/* -------------------------------------------------------------------- */
/* Host:失败隔离 / 边界                                                  */
/* -------------------------------------------------------------------- */

test('searchNotes:单篇读取失败/文件丢失只计入 skipped+errors,其它命中照常返回', async (t) => {
  const { base, root, service } = await setup(t)
  await addNote(base, root, service, 'notes/a-good.md', 'n_good_a', 'needle A\n')
  await addNote(base, root, service, 'notes/b-good.md', 'n_good_b', 'needle B\n')
  const bad = await addNote(base, root, service, 'notes/c-bad.md', 'n_bad', 'needle bad\n')
  const gone = await addNote(base, root, service, 'notes/d-gone.md', 'n_gone', 'needle gone\n')
  await rm(gone.file)
  const fs = service.ctx.fs
  const realRead = fs.readText
  fs.readText = async (target, ...rest) => {
    if (norm(target.path).endsWith('/c-bad.md')) {
      const error = new Error('permission denied')
      error.code = 'FS_PERMISSION_DENIED'
      throw error
    }
    return realRead(target, ...rest)
  }
  try {
    const result = await service.searchNotes({ sessionId: 'session-1', query: 'needle' })
    assert.equal(result.scanned, 2)
    assert.equal(result.skipped, 2)
    assert.equal(result.truncated, false)
    assert.deepEqual(result.matches.map((m) => m.noteId), ['n_good_a', 'n_good_b'])
    assert.equal(result.errors.length, 2)
    assert.deepEqual(
      result.errors.map((entry) => [entry.noteId, entry.path, entry.code]),
      [
        ['n_bad', bad.path, 'FS_PERMISSION_DENIED'],
        ['n_gone', gone.path, 'NOT_FOUND'],
      ],
    )
  } finally {
    fs.readText = realRead
  }
})

test('searchNotes:全部不可读时清晰汇报(scanned=0 + skipped/errors),不静默假成功', async (t) => {
  const { base, root, service } = await setup(t)
  const gone = await addNote(base, root, service, 'notes/only.md', 'n_only', 'needle\n')
  await rm(gone.file)
  const result = await service.searchNotes({ sessionId: 'session-1', query: 'needle' })
  assert.equal(result.scanned, 0)
  assert.equal(result.skipped, 1)
  assert.equal(result.matches.length, 0)
  assert.equal(result.truncated, false)
  assert.deepEqual(result.errors, [{ noteId: 'n_only', path: gone.path, code: 'NOT_FOUND' }])
})

test('searchNotes:超过单文件上限的笔记跳过并计入 skipped/errors,其它笔记照常', async (t) => {
  const { base, root, service } = await setup(t)
  await addNote(base, root, service, 'notes/a-small.md', 'n_small', 'needle small\n')
  const huge = await addNote(
    base,
    root,
    service,
    'notes/b-huge.md',
    'n_huge',
    `needle ${'x'.repeat(NOTE_SCAN_MAX_BYTES)}`,
  )
  const result = await service.searchNotes({ sessionId: 'session-1', query: 'needle' })
  assert.equal(result.scanned, 1)
  assert.equal(result.skipped, 1)
  assert.deepEqual(result.matches.map((m) => m.noteId), ['n_small'])
  assert.deepEqual(result.errors, [{ noteId: 'n_huge', path: huge.path, code: 'TOO_LARGE' }])
  assert.equal(result.truncated, false)
  // 只读:超大文件本身未被改写
  const info = await stat(huge.file)
  assert.ok(info.size > NOTE_SCAN_MAX_BYTES)
})

test('searchNotes:只扫当前工作区已登记笔记;未登记/插件数据/回收站/其它工作区/越界一律不读', async (t) => {
  const { base, root, service } = await setup(t)
  const registered = await addNote(base, root, service, 'notes/已登记.md', 'n_ok', 'NEEDLE 已登记\n')
  await writeNote(base, root, 'notes/未登记候选.md', 'n_unregistered', 'NEEDLE 未登记\n')
  await writeNote(base, root, '.dsh-notes/plugin-secret.md', 'n_secret', 'NEEDLE 插件数据\n')
  await writeNote(base, root, '.dsh-notes/.trash/t_1-回收.md', 'n_trash_bin', 'NEEDLE 回收站\n')
  await writeNote(base, root, '.trash/rec.md', 'n_trash', 'NEEDLE 根 trash\n')
  const outside = await writeNote(base, base, 'outside.md', 'n_outside2', 'NEEDLE 外部\n')

  const otherBase = join(base, 'other')
  const otherRoot = join(otherBase, 'ws')
  await mkdir(join(otherRoot, 'notes'), { recursive: true })
  const otherFile = await writeNote(otherBase, otherRoot, 'notes/Other.md', 'n_other', 'NEEDLE other\n')
  // 用同一个 session 打开另一个已登记工作区(与真实"面板切工作区"一致)
  const opened = await service.openWorkspace({ sessionId: 'session-1', root: otherRoot })
  // 临时把 ctx.sessions 指向另一个根来登记其它工作区的文件
  const originalContext = service.ctx
  const savedSessions = originalContext.sessions
  originalContext.sessions = { get: (id) => (id === 'session-other' ? { header: { cwd: otherRoot } } : undefined) }
  try {
    await service.register({ sessionId: 'session-other', path: otherFile.file, workspaceKey: opened.key })
  } finally {
    originalContext.sessions = savedSessions
  }
  // 防御:即使索引里混进了插件数据/回收站/工作区外甚至其它工作区的条目,也只按边界与 workspaceKey 过滤
  const own = await service.workspaceOf('session-1')
  const registry = await service.registryFor(own.key, { root: own.root, name: own.name })
  registry.addNote({ id: 'n_protected', path: norm(join(root, '.dsh-notes', 'plugin-secret.md')), workspaceKey: own.key, title: 'plugin-secret' })
  registry.addNote({ id: 'n_trash_root', path: norm(join(root, '.trash', 'rec.md')), workspaceKey: own.key, title: 'rec' })
  registry.addNote({ id: 'n_outside', path: outside.path, workspaceKey: own.key, title: 'outside' })
  registry.addNote({ id: 'n_other_in_own', path: otherFile.path, workspaceKey: opened.key, title: 'Other' })

  const fs = service.ctx.fs
  const realRead = fs.readText
  const readPaths = []
  fs.readText = async (target, ...rest) => {
    readPaths.push(norm(target.path))
    return realRead(target, ...rest)
  }
  let ownResult
  let otherResult
  try {
    ownResult = await service.searchNotes({ sessionId: 'session-1', query: 'needle' })
    otherResult = await service.searchNotes({ sessionId: 'session-1', workspaceKey: opened.key, query: 'needle' })
  } finally {
    fs.readText = realRead
  }
  assert.deepEqual(ownResult.matches.map((m) => m.noteId), ['n_ok'])
  assert.equal(ownResult.scanned, 1)
  assert.equal(ownResult.skipped, 3)
  assert.equal(ownResult.matches[0].path, registered.path)
  assert.equal(ownResult.matches[0].relPath, 'notes/已登记.md')
  assert.equal(ownResult.errors.length, 3)
  const byId = Object.fromEntries(ownResult.errors.map((entry) => [entry.noteId, entry.code]))
  assert.deepEqual(byId, { n_protected: 'PROTECTED_PATH', n_trash_root: 'PROTECTED_PATH', n_outside: 'OUTSIDE' })
  // readText 从未碰过插件数据、回收站、工作区外或其它工作区(其它工作区那次只读它自己的文件)
  assert.equal(readPaths.some((path) => path.includes('.dsh-notes') || path.includes('.trash')), false)
  assert.equal(readPaths.some((path) => path === outside.path), false)
  assert.equal(readPaths.includes(registered.path), true)
  // 另一个已登记工作区的调用只看到它自己的已登记笔记
  assert.deepEqual(otherResult.matches.map((m) => m.noteId), ['n_other'])
  assert.equal(otherResult.scanned, 1)
  assert.equal(otherResult.skipped, 0)
  assert.equal(otherResult.matches[0].relPath, 'notes/Other.md')
  assert.equal(readPaths.some((path) => path.endsWith('/notes/未登记候选.md')), false)
})

/* -------------------------------------------------------------------- */
/* Host:上限/截断、无缓存、只读                                           */
/* -------------------------------------------------------------------- */

test('searchNotes:结果上限 / limit 夹取 / 单篇上限 / 截断标志', async (t) => {
  const { base, root, service } = await setup(t)
  await addNote(base, root, service, 'notes/a-many.md', 'n_many', `${Array.from({ length: 60 }, () => 'Hit').join('\n')}\n`)
  // 默认:每篇最多 50 条;还有第 51 条 → truncated
  const byDefault = await service.searchNotes({ sessionId: 'session-1', query: 'hit' })
  assert.equal(byDefault.limit, SEARCH_DEFAULT_LIMIT)
  assert.equal(byDefault.matches.length, SEARCH_MAX_MATCHES_PER_NOTE)
  assert.equal(byDefault.truncated, true)
  assert.deepEqual(byDefault.matches.map((m) => m.line), Array.from({ length: 50 }, (_, i) => i + 4))
  assert.equal(byDefault.scanned, 1)
  // 显式 limit 更小 → 只回 limit 条,仍然 truncated
  const byLimit = await service.searchNotes({ sessionId: 'session-1', query: 'hit', limit: 10 })
  assert.equal(byLimit.limit, 10)
  assert.equal(byLimit.matches.length, 10)
  assert.equal(byLimit.truncated, true)
  assert.deepEqual(byLimit.matches.map((m) => m.line), Array.from({ length: 10 }, (_, i) => i + 4))
  // limit 大于硬顶 → 夹到 200
  const clamped = await service.searchNotes({ sessionId: 'session-1', query: 'hit', limit: 9999 })
  assert.equal(clamped.limit, SEARCH_MAX_MATCHES)
  assert.equal(clamped.matches.length, 50)
  assert.equal(clamped.truncated, true)
  // 字符串形式(路由 query 传进来的)也按数值处理
  const asString = await service.searchNotes({ sessionId: 'session-1', query: 'hit', limit: '3' })
  assert.equal(asString.limit, 3)
  assert.equal(asString.matches.length, 3)
  for (const bad of [0, -1, 0.5, 'abc', Number.NaN, Number.POSITIVE_INFINITY]) {
    await assert.rejects(
      () => service.searchNotes({ sessionId: 'session-1', query: 'hit', limit: bad }),
      (error) => error.code === 'INVALID',
      `limit=${String(bad)} 应报 INVALID`,
    )
  }
})

test('searchNotes:limit 恰好等于命中数时 truncated=false;跨笔记达到全局上限即停止', async (t) => {
  const { base, root, service } = await setup(t)
  await addNote(base, root, service, 'notes/a.md', 'n_a', 'hit hit\n')
  const exact = await service.searchNotes({ sessionId: 'session-1', query: 'hit', limit: 2 })
  assert.equal(exact.matches.length, 2)
  assert.equal(exact.truncated, false, '没有第 3 条命中,就不算截断')
  assert.equal(exact.scanned, 1)
  await addNote(base, root, service, 'notes/b.md', 'n_b', `${Array.from({ length: 6 }, () => 'hit').join('\n')}\n`)
  await addNote(base, root, service, 'notes/c.md', 'n_c', `${Array.from({ length: 6 }, () => 'hit').join('\n')}\n`)
  const untouched = await addNote(base, root, service, 'notes/d.md', 'n_d', `${Array.from({ length: 6 }, () => 'hit').join('\n')}\n`)
  const fs = service.ctx.fs
  const realRead = fs.readText
  const readPaths = []
  fs.readText = async (target, ...rest) => {
    readPaths.push(norm(target.path))
    return realRead(target, ...rest)
  }
  let capped
  try {
    capped = await service.searchNotes({ sessionId: 'session-1', query: 'hit', limit: 10 })
  } finally {
    fs.readText = realRead
  }
  assert.equal(capped.matches.length, 10)
  assert.equal(capped.truncated, true)
  assert.equal(capped.scanned, 3, '达到全局上限后停止;d 不再读')
  assert.deepEqual(capped.matches.slice(0, 2).map((m) => [m.noteId, m.line]), [
    ['n_a', 4],
    ['n_a', 4],
  ])
  assert.deepEqual(capped.matches.slice(2).map((m) => m.noteId), [...Array(6).fill('n_b'), ...Array(2).fill('n_c')])
  assert.equal(readPaths.includes(untouched.path), false, '到上限后不再读后面的笔记')
})

test('searchNotes:CRLF 文件的行号与列号按 CM6 口径(1-based 行,CR 不算进上下文)', async (t) => {
  const { base, root, service } = await setup(t)
  const raw = '---\r\ndsh-note-id: n_crlf\r\n---\r\n第一行\r\nNeedle 中间\r\n第三行 Needle\r\n'
  const created = await writeNote(base, root, 'notes/CRLF.md', 'n_crlf', raw, { raw: true })
  await service.register({ sessionId: 'session-1', path: created.file })
  const result = await service.searchNotes({ sessionId: 'session-1', query: 'needle' })
  assert.deepEqual(result.matches.map((m) => [m.line, m.column, m.end, m.match]), [
    [5, 0, 6, 'Needle'],
    [6, 4, 10, 'Needle'],
  ])
  assert.equal(result.matches[0].prefix, '')
  assert.equal(result.matches[0].suffix, ' 中间')
  assert.equal(result.matches[1].prefix, '第三行 ')
  assert.equal(result.matches[1].suffix, '')
  assert.equal(result.matches.some((m) => `${m.prefix}${m.match}${m.suffix}`.includes('\r')), false)
})

test('searchNotes:无持久缓存 —— 外部修改后同一 service 下一次搜索立刻读取新内容', async (t) => {
  const { base, root, service } = await setup(t)
  const note = await addNote(base, root, service, 'notes/Fresh.md', 'n_fresh', '旧词 alpha\n')
  const before = await service.searchNotes({ sessionId: 'session-1', query: '旧词' })
  assert.deepEqual(before.matches.map((m) => [m.line, m.column, m.match]), [[4, 0, '旧词']])

  // 模拟 Obsidian / 外部编辑器直接改盘(不经过插件保存)
  await writeFile(
    note.file,
    '---\ndsh-note-id: n_fresh\n---\n第一行\n新词 beta\n新词 gamma 旧词\n',
    'utf8',
  )
  const after = await service.searchNotes({ sessionId: 'session-1', query: '旧词' })
  assert.deepEqual(after.matches.map((m) => [m.line, m.column, m.match]), [[6, 9, '旧词']])
  assert.equal(after.matches[0].prefix, '新词 gamma ')
  const fresh = await service.searchNotes({ sessionId: 'session-1', query: '新词' })
  assert.deepEqual(fresh.matches.map((m) => [m.line, m.column]), [[5, 0], [6, 0]])
  assert.equal(fresh.scanned, 1)
})

test('searchNotes:只读 —— 搜索不写任何文件、不调用 writeText、不改索引/历史/快照', async (t) => {
  const { base, root, service } = await setup(t)
  await addNote(base, root, service, 'notes/甲.md', 'n_jia', 'needle 甲\n')
  await addNote(base, root, service, 'notes/乙.md', 'n_yi', '另一篇\n')
  // 预热一次,确保 sessionWorkspace 已记住(与已有读路由相同的一次性机器状态更新不混进来)
  await service.searchNotes({ sessionId: 'session-1', query: '' })
  const before = await snapshot(base)
  let writes = 0
  const fs = service.ctx.fs
  const realWrite = fs.writeText
  fs.writeText = async (...args) => {
    writes += 1
    return realWrite(...args)
  }
  try {
    const hit = await service.searchNotes({ sessionId: 'session-1', query: 'NEEDLE' })
    assert.equal(hit.matches.length, 1)
    await service.searchNotes({ sessionId: 'session-1', query: '没有这个词' })
    await service.searchNotes({ sessionId: 'session-1', query: '   ' })
  } finally {
    fs.writeText = realWrite
  }
  const after = await snapshot(base)
  assert.deepEqual(after, before, '搜索前后工作区/机器存储里的文件集合、大小、mtime 必须完全一致')
  assert.equal(writes, 0, '搜索不调用 fs.writeText')
})
