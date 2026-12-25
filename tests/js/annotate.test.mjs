// Tests for the selection-driven annotation helpers: quoteRange, quotePreview, clipQuote,
// noteRangeLabel, notesKey, applyPrompt, cleanRewrite and the page-marker attribute.
// Same stub setup as remove-entry.test.mjs.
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
  NOTE_PAGE_ATTR,
  NOTE_QUOTE_PREVIEW_LINES,
  applyPrompt,
  cleanRewrite,
  clipQuote,
  createAnnotateUi,
  noteRangeLabel,
  notesKey,
  quotePreview,
  quoteRange
} = mod

test('createAnnotateUi is exported and the page marker is the documented attribute', () => {
  assert.equal(typeof createAnnotateUi, 'function')
  assert.equal(NOTE_PAGE_ATTR, 'data-skill-review-page')
})

test('quoteRange finds 1-based inclusive line numbers for a selection', () => {
  const text = 'alpha\nbeta\ngamma\ndelta'
  assert.deepEqual(quoteRange(text, 'beta'), { start: 2, end: 2 })
  assert.deepEqual(quoteRange(text, 'beta\ngamma'), { start: 2, end: 3 })
  assert.deepEqual(quoteRange(text, 'alpha\nbeta\n'), { start: 1, end: 2 })
})

test('quoteRange tolerates CRLF text and a trimmed selection', () => {
  assert.deepEqual(quoteRange('one\r\ntwo\r\nthree', 'two'), { start: 2, end: 2 })
  assert.deepEqual(quoteRange('one\ntwo\nthree', '  two  '), { start: 2, end: 2 })
})

test('quoteRange is null for blank input or a selection not in the text', () => {
  assert.equal(quoteRange('alpha\nbeta', ''), null)
  assert.equal(quoteRange('alpha\nbeta', '   '), null)
  assert.equal(quoteRange('alpha\nbeta', 'gamma'), null)
  assert.equal(quoteRange('', 'alpha'), null)
})

test('quotePreview keeps short quotes whole and collapses long ones', () => {
  assert.equal(quotePreview('one line'), 'one line')
  assert.equal(quotePreview('a\nb\nc\nd'), 'a\nb\nc\nd')
  assert.equal(NOTE_QUOTE_PREVIEW_LINES, 4)
  assert.equal(quotePreview('1\n2\n3\n4\n5\n6'), '1\n2\n3\n4\n+2 more lines')
  assert.equal(quotePreview('a\nb\nc\nd', 2), 'a\nb\n+2 more lines')
  assert.equal(quotePreview('   '), '')
})

test('clipQuote cuts only quotes over the cap', () => {
  assert.equal(clipQuote('short'), 'short')
  assert.equal(clipQuote(null), '')
  const long = 'x'.repeat(9000)
  assert.equal(clipQuote(long).length, 8000)
})

test('noteRangeLabel names lines, a range, or just "selection"', () => {
  assert.equal(noteRangeLabel({ start: 3, end: 3 }), 'line 3')
  assert.equal(noteRangeLabel({ start: 2, end: 5 }), 'lines 2-5')
  assert.equal(noteRangeLabel({ start: null, end: 5 }), 'selection')
  assert.equal(noteRangeLabel({}), 'selection')
})

test('notesKey separates profiles, subsystems and keys', () => {
  assert.equal(notesKey({ profile: 'dev', subsystem: 'skills', key: 'abc' }), 'dev|skills|abc')
  assert.notEqual(notesKey({ key: 'a' }), notesKey({ key: 'b' }))
  assert.equal(notesKey(), '||')
})

test('applyPrompt carries the draft, each note with its quote, and asks for the file text', () => {
  const prompt = applyPrompt({
    file: 'MEMORY.md',
    text: 'Uses imperial units',
    notes: [{ start: 1, end: 1, quote: 'Uses imperial units', instruction: 'use metric units' }]
  })
  assert.match(prompt.instructions, /Return the complete updated text of the file and nothing else/)
  assert.match(prompt.input, /<draft-file name="MEMORY\.md">\nUses imperial units\n<\/draft-file>/)
  assert.match(prompt.input, /1\. \(line 1\) use metric units/)
  assert.match(prompt.input, /   \| Uses imperial units/)
  assert.equal(typeof prompt.temperature, 'number')
})

test('applyPrompt lists several notes in order and tolerates an unknown range', () => {
  const prompt = applyPrompt({
    file: 'SKILL.md',
    text: 'text',
    notes: [
      { start: 2, end: 4, quote: 'two', instruction: 'first' },
      { start: null, end: null, quote: '', instruction: 'second' }
    ]
  })
  const first = prompt.input.indexOf('first')
  const second = prompt.input.indexOf('second')
  assert.ok(first > 0 && second > first)
  assert.match(prompt.input, /\(lines 2-4\)/)
  assert.match(prompt.input, /2\. \(selection\) second/)
})

test('cleanRewrite unwraps a fenced block and trims blank space', () => {
  assert.equal(cleanRewrite('  hello\n '), 'hello')
  assert.equal(cleanRewrite('```markdown\nnew text\n```'), 'new text')
  assert.equal(cleanRewrite('```\nplain\n```'), 'plain')
  assert.equal(cleanRewrite({ text: 'from an object' }), 'from an object')
  assert.equal(cleanRewrite(null), '')
})
