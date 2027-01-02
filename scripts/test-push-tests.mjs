// Run: node --test scripts/test-push-tests.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { pushedCommits, pushPlan, TESTS } from './push-tests.mjs'

const push = { pushed: ['a1'], head: 'a1', files: ['src/sims/terminal-twin/i18n/messages.ts'], dirty: false, installed: true }

test('a push of the checked-out commit that changes the sim runs the tests', () => {
  assert.deepEqual(pushPlan(push), { run: true, why: '' })
})

test('a push that does not touch the sim, or only deletes a branch, says nothing', () => {
  assert.deepEqual(pushPlan({ ...push, files: ['docs/agents/tooling.md'] }), { run: false, why: '' })
  assert.deepEqual(pushPlan({ ...push, pushed: [] }), { run: false, why: '' })
})

test('a checkout that is not what goes out is not judged, and the reason is given', () => {
  for (const [change, why] of [[{ head: 'b2' }, /not the one checked out/], [{ dirty: true }, /uncommitted/], [{ installed: false }, /pnpm install/]]) {
    const plan = pushPlan({ ...push, ...change })
    assert.equal(plan.run, false)
    assert.match(plan.why, why)
  }
})

test('the pushed commits come from git, deletions left out', () => {
  assert.deepEqual(pushedCommits(`refs/heads/x a1 refs/heads/x 0000\n(delete) 0000 refs/heads/y b2\n`), ['a1'])
})

test('every test it names exists', () => {
  for (const file of TESTS) assert.ok(existsSync(new URL(`../${file}`, import.meta.url)), file)
})
