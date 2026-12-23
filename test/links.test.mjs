import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  groupOutgoingLinks,
  LINK_CONTEXT_CHARS,
  parseWikiLinksInMarkdown,
} from '../lib/links.js'

/**
 * 纯解析器(`lib/links.js`)的靶子:显式 wiki 链接的识别边界 + 出链分组/解析。
 * Host 层的反链/出链与边界见 `test/service-links.test.mjs`。
 */

/** 把解析结果压成 `[行, 目标, 别名]` 方便断言。 */
function brief(links) {
  return links.map((link) => [link.line, link.target, link.alias])
}

/** 每个命中都必须能在原行上按声明的列号原样切出 `raw`。 */
function assertPositions(text, links) {
  const lines = text.split(/\r\n?|\n/)
  for (const link of links) {
    const line = lines[link.line - 1]
    assert.equal(link.column, link.start, 'column 与 start 口径一致(列内 0-based)')
    assert.equal(link.start, link.column)
    assert.equal(line.slice(link.start, link.end), link.raw, `${link.line}:${link.column} 切片应等于 raw`)
    assert.equal(line.slice(link.start, link.start + 2), '[[', 'start 指向 [[ 的第一个字符')
    assert.equal(line.slice(link.end - 2, link.end), ']]', 'end 指向 ]] 之后')
    assert.equal(link.prefix + link.raw + link.suffix, line.slice(link.start - link.prefix.length, link.end + link.suffix.length))
    assert.equal(link.prefix.includes('\r'), false, '上下文里不能混进 CR')
    assert.equal(link.suffix.includes('\r'), false, '上下文里不能混进 CR')
    assert.ok(link.prefix.length <= LINK_CONTEXT_CHARS)
    assert.ok(link.suffix.length <= LINK_CONTEXT_CHARS)
    assert.equal(link.prefixTruncated, line.slice(0, link.start).length > link.prefix.length)
    assert.equal(link.suffixTruncated, line.slice(link.end).length > link.suffix.length)
  }
}

test('纯解析:普通链接 / 别名 / 一行多条 / 同行重复 / 去空白', () => {
  const text = [
    '前 [[目标]] 中 [[另一篇|显示文字]] 后 [[目标]]',
    '   [[  留白目标  |  别名带空格  ]]   [[A|]]',
    '空目标不算: [[   ]] [[]] [[|只有别名]] [[未闭合',
  ].join('\n')
  const links = parseWikiLinksInMarkdown(text)
  assert.deepEqual(brief(links), [
    [1, '目标', ''],
    [1, '另一篇', '显示文字'],
    [1, '目标', ''],
    [2, '留白目标', '别名带空格'],
    [2, 'A', ''],
  ])
  assertPositions(text, links)
  // 一行多条/同行重复的列号严格递增;raw 保留原文(含目标两侧的空白)
  assert.deepEqual(links.map((link) => link.column), [2, 11, 26, 3, 28])
  assert.equal(links[3].raw, '[[  留白目标  |  别名带空格  ]]')
  // [[目标]] 出现两次 → 解析器保留两次;去重是出链分组阶段的事
  assert.equal(links.filter((link) => link.target === '目标').length, 2)
})

test('纯解析:CRLF / 孤立 CR 与 LF 一样算行,行号与编辑器 1-based 一致', () => {
  const text = ['第一行', '第二行 [[目标|别名]] 尾巴', '第三行', '[[CRLF]]'].join('\r\n')
  const links = parseWikiLinksInMarkdown(text)
  assert.deepEqual(brief(links), [
    [2, '目标', '别名'],
    [4, 'CRLF', ''],
  ])
  assertPositions(text, links)
  assert.equal(links[0].column, '第二行 '.length)
  assert.equal(links[0].prefix, '第二行 ')
  assert.equal(links[0].suffix, ' 尾巴')
  assert.equal(links[0].prefix.includes('\r'), false)

  const loneCr = '甲\r[[乙]]\r丙'
  assert.deepEqual(brief(parseWikiLinksInMarkdown(loneCr)), [[2, '乙', '']])
  assertPositions(loneCr, parseWikiLinksInMarkdown(loneCr))
})

test('纯解析:忽略 frontmatter 里的链接(与 frontmatterRange 同一口径)', () => {
  const text = [
    '---',
    'title: [[不在正文]]',
    'links: ["[[也不在正文]]"]',
    '---',
    '正文 [[在内]]',
  ].join('\n')
  assert.deepEqual(brief(parseWikiLinksInMarkdown(text)), [[5, '在内', '']])

  // 不是文件最开头的 --- 不是 frontmatter;未闭合的也不按 frontmatter 吃
  const notFrontmatter = ['正文 [[一]]', '---', 'x: [[二]]', '---'].join('\n')
  assert.deepEqual(brief(parseWikiLinksInMarkdown(notFrontmatter)), [
    [1, '一', ''],
    [3, '二', ''],
  ])
  const unclosed = ['---', 'x: [[三]]', '正文'].join('\n')
  assert.deepEqual(brief(parseWikiLinksInMarkdown(unclosed)), [[2, '三', '']])
})

test('纯解析:忽略 ``` / ~~~ 围栏代码块(含缩进、信息串、更长围栏与未闭合)', () => {
  const text = [
    '[[开头]]',
    '```js',
    '[[反引号块]]',
    '```',
    '[[中间]]',
    '  ~~~',
    '[[波浪块]]',
    '~~~',
    '````md',
    '```',
    '[[还在四反引号块里]]',
    '```',
    '````',
    '~~~~',
    '[[四波浪块]]',
    '~~~~',
    '[[收尾]]',
  ].join('\n')
  assert.deepEqual(brief(parseWikiLinksInMarkdown(text)), [
    [1, '开头', ''],
    [5, '中间', ''],
    [17, '收尾', ''],
  ])

  const unclosed = ['正文', '~~~text', '[[里面]]', '```', '[[仍在里面]]'].join('\n')
  assert.deepEqual(brief(parseWikiLinksInMarkdown(unclosed)), [])
  // 收尾围栏必须同字符:``` 不能关 ~~~ 的块
  const mixed = ['~~~', '[[里面]]', '```', '[[还在里面]]', '~~~', '[[外面]]'].join('\n')
  assert.deepEqual(brief(parseWikiLinksInMarkdown(mixed)), [[6, '外面', '']])
})

test('纯解析:忽略行内 code(单/双反引号、多个 span),未配对反引号按字面', () => {
  const text = [
    '正文 `[[单反引号]]` 尾 [[真一]]',
    '',
    '双反引号 ``[[双反引号]]`` 和 ``含 ` 的 [[双二]]`` 之后 [[真二]]',
    '',
    '`[[码一]]` 与 `[[码二]]` 和 [[真三]] `未配对的码 [[真四]]',
    '',
    '一个结尾未配对的 ` 反引号 → [[真五]]',
    '',
    '然后 `[[码三]]` 是码',
    '',
    '跨行 `开头 [[跨行码一]]',
    '仍在码内 [[跨行码二]]` 结束 [[跨行后]]',
  ].join('\n')
  const links = parseWikiLinksInMarkdown(text)
  assert.deepEqual(brief(links), [
    [1, '真一', ''],
    [3, '真二', ''],
    [5, '真三', ''],
    [5, '真四', ''],
    [7, '真五', ''],
    [12, '跨行后', ''],
  ])
  assertPositions(text, links)
})

test('纯解析:排除 ![[嵌入]],但普通链接、自引用、前面有别的 ! 的链接照常识别', () => {
  const text = [
    '嵌入 ![[被嵌入]] 和 ![[被嵌入|别名]] 不算, [[普通]] 算',
    '感叹号隔开 ! [[隔开算]];x![[紧邻不算]] 后面 [[紧邻后算]]',
    '自引用 [[当前笔记]] 与 [[当前笔记|再次]]',
    '!![[两个感叹号]] 也不算(紧邻 !)',
  ].join('\n')
  const links = parseWikiLinksInMarkdown(text)
  assert.deepEqual(brief(links), [
    [1, '普通', ''],
    [2, '隔开算', ''],
    [2, '紧邻后算', ''],
    [3, '当前笔记', ''],
    [3, '当前笔记', '再次'],
  ])
  assertPositions(text, links)
})

test('纯解析:#标题 / ^块 不解析,整段保留为字面 target;解析只认标题完全相等', () => {
  const text = '[[NoteA#标题|别名]] [[NoteA^块]] [[NoteA]] [[NoteA.md]] [[notea]]'
  const links = parseWikiLinksInMarkdown(text)
  assert.deepEqual(brief(links), [
    [1, 'NoteA#标题', '别名'],
    [1, 'NoteA^块', ''],
    [1, 'NoteA', ''],
    [1, 'NoteA.md', ''],
    [1, 'notea', ''],
  ])
  const index = new Map([
    ['NoteA', [{ noteId: 'n_a', title: 'NoteA', path: '/ws/notes/NoteA.md', relPath: 'notes/NoteA.md' }]],
  ])
  const groups = groupOutgoingLinks(links, index)
  assert.deepEqual(
    groups.map((group) => [group.target, group.status, group.noteId]),
    [
      ['NoteA#标题', 'unresolved', null],
      ['NoteA^块', 'unresolved', null],
      ['NoteA', 'resolved', 'n_a'],
      ['NoteA.md', 'unresolved', null],
      ['notea', 'unresolved', null],
    ],
  )
  // 若真有一篇标题**字面**叫 `NoteA#标题`,才按精确标题匹配解析到它
  const literal = new Map([
    ['NoteA#标题', [{ noteId: 'n_hash', title: 'NoteA#标题', path: '/ws/notes/NoteA#标题.md', relPath: 'notes/NoteA#标题.md' }]],
  ])
  assert.equal(groupOutgoingLinks(links, literal)[0].status, 'resolved')
  assert.equal(groupOutgoingLinks(links, literal)[0].noteId, 'n_hash')
})

test('纯解析:目标/别名长度上限 200 与现有点击正则一致', () => {
  const ok = parseWikiLinksInMarkdown(`[[${'目'.repeat(200)}]] [[目标|${'别'.repeat(200)}]]`)
  assert.equal(ok.length, 2)
  assert.equal(ok[0].target.length, 200)
  assert.equal(ok[1].alias.length, 200)
  assert.equal(ok[1].target, '目标')

  const tooLongText = `[[${'目'.repeat(201)}]] [[目标|${'别'.repeat(201)}]] [[目标|${'别'.repeat(199)}]]`
  const tooLong = parseWikiLinksInMarkdown(tooLongText)
  assert.deepEqual(brief(tooLong), [[1, '目标', '别'.repeat(199)]])
  assertPositions(tooLongText, tooLong)
  // 超过上限的链接不是"截短后算链接":目标不匹配,也不产生出链
  assert.equal(tooLong.some((link) => link.target === '目'.repeat(200)), false)
})

test('纯解析:长行只返回命中附近的有界上下文,超长前缀/后缀带截断标记', () => {
  const before = '甲'.repeat(120)
  const after = '乙'.repeat(120)
  const line = `${before}[[目标|显示]]${after}`
  const [link] = parseWikiLinksInMarkdown(line)
  assert.equal(link.raw, '[[目标|显示]]')
  assert.equal(link.prefix, '甲'.repeat(LINK_CONTEXT_CHARS))
  assert.equal(link.suffix, '乙'.repeat(LINK_CONTEXT_CHARS))
  assert.equal(link.prefixTruncated, true)
  assert.equal(link.suffixTruncated, true)
  assert.equal(link.column, 120)
  assert.equal(link.end, 120 + '[[目标|显示]]'.length)
  // 不在返回里泄露整行(前缀/后缀/raw 都有界)
  assert.equal(link.prefix.includes('[[目标'), false)
  assert.equal(link.suffix.includes(link.raw), false)
  // 行首/行尾链接不截断
  const edge = parseWikiLinksInMarkdown('[[头]] 中间 [[尾]]')
  assert.equal(edge[0].prefixTruncated, false)
  assert.equal(edge[1].suffixTruncated, false)
})

test('出链分组:按声明 target 去重,保留首次出现顺序与每处位置/别名', () => {
  const text = [
    '[[A|甲]] 和 [[B]] 以及 [[A]]',
    '[[C|丙]] 然后 [[A|甲2]] 与 [[B|乙]]',
    '自引用 [[A]]',
  ].join('\n')
  const links = parseWikiLinksInMarkdown(text)
  const a = { noteId: 'n_a', title: 'A', path: '/ws/notes/A.md', relPath: 'notes/A.md' }
  const b2 = { noteId: 'n_b2', title: 'B', path: '/ws/z/B.md', relPath: 'z/B.md' }
  const b1 = { noteId: 'n_b1', title: 'B', path: '/ws/notes/B.md', relPath: 'notes/B.md' }
  const index = new Map([
    ['A', [a]],
    ['B', [b2, b1]],
  ])
  const groups = groupOutgoingLinks(links, index)
  assert.deepEqual(groups.map((group) => [group.target, group.status, group.noteId, group.count]), [
    ['A', 'resolved', 'n_a', 4],
    ['B', 'ambiguous', null, 2],
    ['C', 'unresolved', null, 1],
  ])
  const groupA = groups[0]
  assert.equal(groupA.resolved, true)
  assert.equal(groupA.title, 'A')
  assert.equal(groupA.path, '/ws/notes/A.md')
  assert.equal(groupA.relPath, 'notes/A.md')
  assert.equal(groupA.occurrences.length, 4)
  assert.deepEqual(groupA.occurrences.map((occ) => [occ.line, occ.column, occ.alias]), [
    [1, 0, '甲'],
    [1, 19, ''],
    [2, 11, '甲2'],
    [3, 4, ''],
  ])
  assert.ok(groupA.occurrences.every((occ) => occ.target === 'A'))
  // 重名不造假解析:noteId/title/path/relPath 全空,candidates 按相对路径码点序列出全部
  const groupB = groups[1]
  assert.equal(groupB.resolved, false)
  assert.equal(groupB.noteId, null)
  assert.equal(groupB.title, null)
  assert.equal(groupB.path, null)
  assert.equal(groupB.relPath, null)
  assert.deepEqual(groupB.candidates.map((note) => note.noteId), ['n_b1', 'n_b2'])
  assert.deepEqual(groupB.occurrences.map((occ) => [occ.line, occ.alias]), [
    [1, ''],
    [2, '乙'],
  ])
  // candidates 只暴露引用形状,不带内部 target
  assert.deepEqual(Object.keys(groupB.candidates[0]).sort(), ['noteId', 'path', 'relPath', 'title'])
  const groupC = groups[2]
  assert.deepEqual(groupC.candidates, [])
  assert.deepEqual(groupC.occurrences.map((occ) => [occ.line, occ.column, occ.alias]), [[2, 0, '丙']])
})

test('出链分组:大小写敏感、空白 target 已去、titleIndex 缺失时一律 unresolved', () => {
  const links = parseWikiLinksInMarkdown('[[Note]] [[note]] [[Note|别名]]')
  const index = new Map([
    ['Note', [{ noteId: 'n_note', title: 'Note', path: '/ws/notes/Note.md', relPath: 'notes/Note.md' }]],
  ])
  const groups = groupOutgoingLinks(links, index)
  assert.deepEqual(groups.map((group) => [group.target, group.status]), [
    ['Note', 'resolved'],
    ['note', 'unresolved'],
  ])
  assert.equal(groups[0].count, 2)
  assert.deepEqual(groupOutgoingLinks(links, undefined).map((group) => group.status), ['unresolved', 'unresolved'])
  assert.deepEqual(groupOutgoingLinks([], index), [])
})
