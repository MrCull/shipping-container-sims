// Tests scripts/slow-unit-tests.mjs: node --test scripts/test-slow-unit-tests.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nearTimeout } from './slow-unit-tests.mjs'

const run = (durationMs, over = {}) => nearTimeout({ file: 'a.test.ts', name: 'runs', state: 'passed', durationMs, timeoutMs: 60_000, ...over })

test('names a passed test that used over half of its limit', () => {
  assert.equal(run(49_700), 'NEAR TIMEOUT: a.test.ts > runs: 50 s of its 60 s')
  assert.equal(run(30_000), null)
  assert.equal(run(49_700, { timeoutMs: 180_000 }), null)
})

test('leaves out a failed test, which says so itself, and one without a limit', () => {
  assert.equal(run(60_001, { state: 'failed' }), null)
  assert.equal(run(49_700, { timeoutMs: 0 }), null)
})
