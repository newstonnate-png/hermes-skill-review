// Tests for the selection-driven change-request helpers: quoteRange, quotePreview, addRange,
// handoffText, submitBlockReason and lineSpan. Same stub setup as remove-entry.test.mjs.
import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
const pluginPath = fileURLToPath(new URL('../../desktop/plugin.js', import.meta.url))

const host = {
  navigate() {},
  notify(toast) { this.toasts.push(toast) },
  notifyError() {},
  state: { profile: { get: () => 'default' } },
  reset() { this.toasts = [] }
}
host.reset()
globalThis.__host ??= host
globalThis.__queryClient ??= { fetchQuery: () => Promise.resolve({ items: [] }) }
register(pathToFileURL(here + 'stub-loader.mjs'))
const mod = await import(pathToFileURL(pluginPath).href)
const {
  REQUEST_KINDS, addRange, handoffText, lineSpan, quotePreview, quoteRange, submitBlockReason
} = mod

const range = (start, end, text) => ({ start, end, text })
const lines = s => s.split('\n')
const isReason = reason => {
  assert.equal(typeof reason, 'string')
  assert.ok(reason.trim().length > 0, 'reason must not be empty')
}

// --- REQUEST_KINDS -----------------------------------------------------------------------------
test('REQUEST_KINDS lists change and annotate', () => {
  assert.deepEqual(REQUEST_KINDS, ['change', 'annotate'])
})

// --- quoteRange --------------------------------------------------------------------------------
test('quoteRange resolves a whole single line', () => {
  const text = 'alpha\nbeta\ngamma'
  assert.deepEqual(quoteRange(text, 'beta'), { start: 2, end: 2 })
})

test('quoteRange resolves a selection starting partway through a line', () => {
  const text = 'alpha one\nbeta two\ngamma three'
  assert.deepEqual(quoteRange(text, 'ta t'), { start: 2, end: 2 })
  assert.deepEqual(quoteRange(text, 'pha'), { start: 1, end: 1 })
})

test('quoteRange covers a multi-line selection from first to last char', () => {
  const text = 'one two\nthree four\nfive six'
  assert.deepEqual(quoteRange(text, 'two\nthree fo'), { start: 1, end: 2 })
})

test('quoteRange covers a three-line selection including the last line', () => {
  const text = 'a\nb\nc\nd'
  assert.deepEqual(quoteRange(text, 'b\nc\nd'), { start: 2, end: 4 })
})

test('quoteRange treats the final line without trailing newline as its own line', () => {
  assert.deepEqual(quoteRange('one\ntwo', 'one'), { start: 1, end: 1 })
  assert.deepEqual(quoteRange('one\ntwo', 'two'), { start: 2, end: 2 })
})

test('quoteRange ignores a single trailing newline on the selection', () => {
  const text = 'alpha\nbeta\ngamma'
  assert.deepEqual(quoteRange(text, 'beta\n'), { start: 2, end: 2 })
  assert.deepEqual(quoteRange(text, 'beta\ngamma\n'), { start: 2, end: 3 })
})

test('quoteRange trims surrounding whitespace before matching', () => {
  const text = 'alpha\nbeta\ngamma'
  assert.deepEqual(quoteRange(text, '  gamma  '), { start: 3, end: 3 })
})

test('quoteRange tolerates CRLF line endings and counts lines', () => {
  const text = 'alpha\r\nbeta\r\ngamma'
  assert.deepEqual(quoteRange(text, 'beta'), { start: 2, end: 2 })
  assert.deepEqual(quoteRange(text, 'beta\r\ngamma'), { start: 2, end: 3 })
})

test('quoteRange locates indented text inside its line', () => {
  const text = 'root\n  indented line\nend'
  assert.deepEqual(quoteRange(text, '  indented'), { start: 2, end: 2 })
  assert.deepEqual(quoteRange(text, 'indented line'), { start: 2, end: 2 })
})

test('quoteRange returns null for empty, whitespace-only or missing input', () => {
  const text = 'alpha\nbeta'
  assert.equal(quoteRange(text, ''), null)
  assert.equal(quoteRange(text, '   \n\t  '), null)
  assert.equal(quoteRange(text, null), null)
  assert.equal(quoteRange(text, undefined), null)
})

test('quoteRange returns null when the selection is not in the text', () => {
  assert.equal(quoteRange('alpha\nbeta', 'gamma'), null)
  assert.equal(quoteRange('alpha\nbeta', 'beta\nalpha'), null)
})

// --- quotePreview ------------------------------------------------------------------------------
test('quotePreview keeps short quotes unchanged', () => {
  assert.equal(quotePreview('one line'), 'one line')
  assert.equal(quotePreview('a\nb\nc'), 'a\nb\nc')
})

test('quotePreview keeps exactly maxLines without a suffix', () => {
  assert.equal(quotePreview('l1\nl2\nl3', 3), 'l1\nl2\nl3')
  assert.equal(quotePreview('l1\nl2', 3), 'l1\nl2')
})

test('quotePreview collapses long quotes to first maxLines plus a count line', () => {
  const text = 'l1\nl2\nl3\nl4\nl5\nl6'
  assert.equal(quotePreview(text, 3), 'l1\nl2\nl3\n+3 more lines')
  assert.equal(quotePreview(text, 3), quotePreview(text), 'default maxLines is 3')
  const out = quotePreview(text, 1)
  assert.equal(out, 'l1\n+5 more lines')
  assert.ok(!out.includes('\u2026'), 'no ellipsis character')
  assert.ok(!out.includes('...'), 'no ascii ellipsis')
})

test('quotePreview reports singular omitted line count', () => {
  assert.equal(quotePreview('l1\nl2', 1), 'l1\n+1 more lines')
})

test('quotePreview returns an empty string for empty or whitespace input', () => {
  assert.equal(quotePreview(''), '')
  assert.equal(quotePreview('   \n\t  '), '')
})

// --- addRange ----------------------------------------------------------------------------------
test('addRange appends a range without mutating the original list', () => {
  const a = range(1, 1, 'alpha')
  const b = range(3, 4, 'beta\ngamma')
  const list = [a]
  const out = addRange(list, b)
  assert.notEqual(out, list)
  assert.deepEqual(list, [a])
  assert.deepEqual(out, [a, b])
})

test('addRange treats null and undefined lists as empty', () => {
  const a = range(1, 1, 'alpha')
  assert.deepEqual(addRange(null, a), [a])
  assert.deepEqual(addRange(undefined, a), [a])
})

test('addRange skips an identical range already present', () => {
  const a = range(2, 3, 'beta\ngamma')
  const out = addRange([a], { start: 2, end: 3, text: 'beta\ngamma' })
  assert.notEqual(out, undefined)
  assert.equal(out.length, 1)
  assert.deepEqual(out, [a])
})

test('addRange keeps ranges that differ in any field', () => {
  const a = range(2, 3, 'beta\ngamma')
  const sameLinesOtherText = range(2, 3, 'other')
  const otherLinesSameText = range(3, 4, 'beta\ngamma')
  const out = addRange([a], sameLinesOtherText)
  assert.equal(out.length, 2)
  const out2 = addRange([a], otherLinesSameText)
  assert.equal(out2.length, 2)
})

// --- lineSpan ----------------------------------------------------------------------------------
test('lineSpan returns null for an empty list', () => {
  assert.equal(lineSpan([]), null)
})

test('lineSpan spans all valid ranges and ignores null starts/ends', () => {
  const rs = [range(4, 5, 'd\ne'), range(2, 2, 'b'), range(null, 9, 'x'), { start: 7, end: null, text: 'y' }]
  assert.deepEqual(lineSpan(rs), { start: 2, end: 5 })
  assert.deepEqual(lineSpan([range(3, 3, 'c')]), { start: 3, end: 3 })
})

test('lineSpan returns null when no range has a usable start and end', () => {
  assert.equal(lineSpan([range(null, null, 'x')]), null)
})

// --- handoffText -------------------------------------------------------------------------------
const sampleRanges = [
  range(3, 3, 'always run the tests'),
  range(5, 6, 'first quoted line\nsecond quoted line')
]

test('handoffText builds a change request heading from kind and file', () => {
  const out = handoffText({ kind: 'change', file: 'MEMORY.md', profile: 'dev', text: 'Be more concise', ranges: [sampleRanges[0]] })
  assert.equal(typeof out, 'string')
  assert.equal(lines(out)[0], 'Change request for MEMORY.md')
  assert.ok(out.includes('Profile: dev'))
})

test('handoffText heads annotate blocks with Note on <file>', () => {
  const out = handoffText({ kind: 'annotate', file: 'MEMORY.md', profile: 'dev', text: 'Keep this context', ranges: [sampleRanges[0]] })
  assert.equal(lines(out)[0], 'Note on MEMORY.md')
})

test('handoffText renders single-line and multi-line range headers with quoted lines', () => {
  const out = handoffText({ kind: 'change', file: 'MEMORY.md', profile: 'dev', text: 'Do it', ranges: sampleRanges })
  const ls = lines(out)
  const single = ls.indexOf('> 3')
  const multi = ls.indexOf('> lines 5-6')
  assert.ok(single >= 0, 'single-line range header present')
  assert.ok(multi >= 0, 'multi-line range header present')
  assert.equal(ls[single + 1], '> always run the tests')
  assert.equal(ls[multi + 1], '> first quoted line')
  assert.equal(ls[multi + 2], '> second quoted line')
  assert.ok(single < multi, 'ranges stay in order')
})

test('handoffText places Summary before the ranges and Profile before Summary', () => {
  const out = handoffText({
    kind: 'change', file: 'MEMORY.md', profile: 'dev', summary: 'Tighten the memory entry',
    text: 'Shorten it', ranges: sampleRanges
  })
  const ls = lines(out)
  const profileAt = ls.indexOf('Profile: dev')
  const summaryAt = ls.indexOf('Summary: Tighten the memory entry')
  const firstRange = ls.findIndex(l => l.startsWith('> '))
  assert.ok(profileAt >= 0 && summaryAt > profileAt && firstRange > summaryAt, 'Profile < Summary < ranges')
})

test('handoffText omits Summary and Profile lines when they are absent', () => {
  const out = handoffText({ kind: 'change', text: 'Do it', ranges: [sampleRanges[0]] })
  assert.ok(!lines(out).some(l => l.startsWith('Summary:')))
  assert.ok(!lines(out).some(l => l.startsWith('Profile:')))
  assert.ok(!out.includes('undefined'))
})

test('handoffText ends change blocks with a blank line, Instruction: and the text', () => {
  const out = handoffText({ kind: 'change', file: 'MEMORY.md', profile: 'dev', text: 'Make it shorter please', ranges: [sampleRanges[0]] })
  const ls = lines(out)
  const at = ls.indexOf('Instruction:')
  assert.ok(at >= 0, 'Instruction: line present')
  assert.equal(ls[at - 1], '', 'blank line before Instruction:')
  assert.ok(ls.slice(at + 1).join('\n').includes('Make it shorter please'))
})

test('handoffText uses Note: instead of Instruction: for annotate', () => {
  const out = handoffText({ kind: 'annotate', file: 'MEMORY.md', profile: 'dev', text: 'This is important context', ranges: [sampleRanges[0]] })
  const ls = lines(out)
  const at = ls.indexOf('Note:')
  assert.ok(at >= 0, 'Note: line present')
  assert.equal(ls[at - 1], '', 'blank line before Note:')
  assert.ok(ls.slice(at + 1).join('\n').includes('This is important context'))
  assert.ok(!ls.includes('Instruction:'))
})

test('handoffText still returns a string when text and ranges are empty', () => {
  const change = handoffText({ kind: 'change', file: 'MEMORY.md', profile: 'dev', text: '', ranges: [] })
  assert.equal(typeof change, 'string')
  assert.equal(lines(change)[0], 'Change request for MEMORY.md')
  const annotate = handoffText({ kind: 'annotate', file: 'MEMORY.md', text: '', ranges: [] })
  assert.equal(typeof annotate, 'string')
  assert.equal(lines(annotate)[0], 'Note on MEMORY.md')
})

// --- submitBlockReason -------------------------------------------------------------------------
test('submitBlockReason allows a valid change or annotate submission', () => {
  assert.equal(submitBlockReason({ kind: 'change', text: 'Do it', ranges: [sampleRanges[0]], dirty: false }), null)
  assert.equal(submitBlockReason({ kind: 'annotate', text: 'Note it', ranges: sampleRanges }), null)
})

test('submitBlockReason rejects an unknown kind', () => {
  const bad = submitBlockReason({ kind: 'delete', text: 'Do it', ranges: [sampleRanges[0]], dirty: false })
  isReason(bad)
  const missing = submitBlockReason({ text: 'Do it', ranges: [sampleRanges[0]], dirty: false })
  isReason(missing)
})

test('submitBlockReason rejects empty or whitespace-only instruction text', () => {
  isReason(submitBlockReason({ kind: 'change', text: '', ranges: [sampleRanges[0]], dirty: false }))
  isReason(submitBlockReason({ kind: 'change', text: '   \n\t ', ranges: [sampleRanges[0]], dirty: false }))
  isReason(submitBlockReason({ kind: 'annotate', ranges: [sampleRanges[0]], dirty: false }))
})

test('submitBlockReason rejects a missing or empty range list', () => {
  isReason(submitBlockReason({ kind: 'change', text: 'Do it', ranges: [], dirty: false }))
  isReason(submitBlockReason({ kind: 'change', text: 'Do it', ranges: null, dirty: false }))
  isReason(submitBlockReason({ kind: 'change', text: 'Do it', dirty: false }))
})

test('submitBlockReason rejects dirty editors and names the dirty label', () => {
  const reason = submitBlockReason({
    kind: 'change', text: 'Do it', ranges: [sampleRanges[0]], dirty: true, dirtyLabel: 'MEMORY.md'
  })
  isReason(reason)
  assert.ok(reason.includes('MEMORY.md'), 'reason mentions the dirty label')
  isReason(submitBlockReason({ kind: 'change', text: 'Do it', ranges: [sampleRanges[0]], dirty: true }))
})
