// Tests scripts/pr-status.mjs: node --test scripts/test-pr-status.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { conflictFiles, format, some } from './pr-status.mjs'

test('reads the conflicted files off merge-tree, not its messages', () => {
  assert.deepEqual(conflictFiles('abc123\na.ts\nb.md\n\nAuto-merging a.ts\nCONFLICT (content): Merge conflict in a.ts\n'), ['a.ts', 'b.md'])
})

test('says what is ready, what stops the rest, and which PRs meet', () => {
  const a = { number: 1, title: 'One', why: null, behind: 0, conflicts: [], files: ['x.ts', 'y.ts'] }
  const b = { number: 2, title: 'Two', why: 'not green: Lint (failure)', behind: 3, conflicts: ['z.ts'], files: ['x.ts', 'y.ts', 'z.ts'] }
  const text = format([a, b], [{ a, b, conflicts: ['x.ts'] }])
  assert.match(text, /#1 One\n {2}READY to merge\n {2}up to date with main\n/)
  assert.match(text, /not ready: not green: Lint \(failure\)\n {2}3 behind main, conflicts: z\.ts/)
  assert.match(text, /#1 and #2 CONFLICT: x\.ts\n#1 and #2 both change: y\.ts$/)
  assert.equal(format([], []), 'No open pull requests.')
})

test('cuts a long list', () => {
  assert.equal(some(['a', 'b', 'c'], 2), 'a, b and 1 more')
})
