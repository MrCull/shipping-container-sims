// Tests scripts/merge-pr.mjs: node --test scripts/test-merge-pr.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fromRest, refusal, squashMessage } from './merge-pr.mjs'

const session = 'Claude-Session: https://claude.ai/code/session_1'

test('one commit: its body, no co-author, the session link kept', () => {
  const m = squashMessage({ number: 7, title: 'Add water', commits: [{ messageHeadline: 'Add water', messageBody: `Waves.\n\nCo-Authored-By: A <a@example.invalid>\n${session}` }] })
  assert.deepEqual(m, { subject: 'Add water (#7)', body: `Waves.\n\n${session}` })
})

test('several commits: a list, with a shared session link once', () => {
  const commit = (h) => ({ messageHeadline: h, messageBody: `Why ${h}.\n\n${session}\nCo-authored-by: A <a@example.invalid>` })
  const { body } = squashMessage({ number: 7, title: 'T', commits: [commit('one'), commit('two')] })
  assert.equal(body, `* one\n\nWhy one.\n\n* two\n\nWhy two.\n\n${session}`)
})

test('leaves merges of main out of the message', () => {
  const merge = { messageHeadline: "Merge remote-tracking branch 'origin/main' into claude/x", messageBody: '' }
  const { body } = squashMessage({ number: 7, title: 'T', commits: [{ messageHeadline: 'T', messageBody: 'Why.' }, merge] })
  assert.equal(body, 'Why.')
})

test('merges only an open, ready, clean PR', () => {
  const ok = { state: 'OPEN', isDraft: false, mergeStateStatus: 'CLEAN' }
  assert.equal(refusal(ok), null)
  assert.match(refusal({ ...ok, state: 'MERGED' }), /merged/)
  assert.match(refusal({ ...ok, isDraft: true }), /draft/)
  assert.match(refusal({ ...ok, mergeStateStatus: 'UNSTABLE' }), /UNSTABLE/)
})

test('reads the REST shape: headline and body split, merged told from closed', () => {
  const rest = { number: 7, title: 'T', state: 'open', merged: false, draft: false, mergeable_state: 'clean', head: { sha: 'abc' } }
  const pr = fromRest(rest, [{ commit: { message: `One\n\nWhy.\n\n${session}` } }])
  assert.equal(refusal(pr), null)
  assert.equal(pr.headRefOid, 'abc')
  assert.deepEqual(squashMessage(pr), { subject: 'T (#7)', body: `Why.\n\n${session}` })
  assert.match(refusal(fromRest({ ...rest, state: 'closed', merged: true }, [])), /merged/)
  assert.match(refusal(fromRest({ ...rest, mergeable_state: 'unknown' }, [])), /UNKNOWN/)
})
