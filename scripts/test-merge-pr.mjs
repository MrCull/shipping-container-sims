// Tests scripts/merge-pr.mjs: node --test scripts/test-merge-pr.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { describeMain, mainState, GATES, ownCommits, refusal, splitMessage, squashMessage, staleReason } from './merge-pr.mjs'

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

test('splits a REST commit message into headline and body', () => {
  assert.deepEqual(splitMessage(`One\r\n\r\nWhy.\n\n${session}`), { messageHeadline: 'One', messageBody: `Why.\n\n${session}` })
  assert.deepEqual(splitMessage('One'), { messageHeadline: 'One', messageBody: '' })
})

test('takes the commits main lacks now, not those since the base GitHub last recorded', () => {
  const asked = []
  const list = (path, pick) => (asked.push(path), pick({ commits: [{ commit: { message: 'One\n\nWhy.' } }] }))
  const commits = ownCommits({ base: { ref: 'main', sha: 'old' }, head: { sha: 'abc' } }, list)
  assert.deepEqual(asked, ['compare/main...abc'])
  assert.deepEqual(commits, [{ messageHeadline: 'One', messageBody: 'Why.' }])
})

const pr = { state: 'open', draft: false, merged: false, mergeable_state: 'clean' }
let id = 0
const check = (name, conclusion = 'success') => ({ id: ++id, name, conclusion, status: conclusion ? 'completed' : 'in_progress' })
const green = () => GATES.map((name) => check(name))

test('merges an open, ready, green PR', () => {
  assert.equal(refusal(pr, green()), null)
  assert.match(refusal({ ...pr, state: 'closed', merged: true }, green()), /merged/)
  assert.match(refusal({ ...pr, draft: true }, green()), /draft/)
  for (const s of ['dirty', 'blocked', 'behind', 'unknown']) assert.match(refusal({ ...pr, mergeable_state: s }, green()), new RegExp(s))
})

test('a red or running Azure preview does not block a merge; any other red or running job does', () => {
  const unstable = { ...pr, mergeable_state: 'unstable' }
  assert.equal(refusal(unstable, [...green(), check('Build and Deploy Job', 'failure')]), null)
  assert.equal(refusal(unstable, [...green(), check('Build and Deploy Job', null)]), null)
  assert.match(refusal(unstable, [...green(), check('Something else', 'failure')]), /Something else \(failure\)/)
  assert.match(refusal(unstable, [...green(), check('Something else', null)]), /Something else \(in_progress\)/)
})

test('both gates must have passed, even when GitHub calls the PR clean', () => {
  for (const gate of GATES) {
    const others = GATES.filter((g) => g !== gate).map((g) => check(g))
    assert.match(refusal(pr, others), /no run/)
    for (const c of ['failure', 'cancelled', null]) assert.ok(refusal(pr, [...others, check(gate, c)]).includes(gate))
  }
})

test('the newest run of a job counts, whatever the order, and replaced runs are passed over', () => {
  const old = GATES.map((name) => check(name, 'cancelled'))
  const stray = check('Browser smoke tests (shard)', 'cancelled')
  assert.equal(refusal(pr, [...green(), ...old, stray]), null)
  const passed = green()
  assert.match(refusal(pr, [check(GATES[1], 'failure'), ...passed]), /failure/)
})

test('a PR of a sim whose engine moved on main is stale; other changes on main are not', () => {
  const engine = 'src/sims/terminal-twin/engine/simulation.ts'
  const doc = 'src/sims/terminal-twin/docs/rendering-3d.md'
  assert.match(staleReason([doc], [engine]), /newer terminal-twin engine.*sync-main/)
  assert.equal(staleReason([doc], ['src/sims/terminal-twin/modules/water.ts']), null)
  assert.equal(staleReason(['src/sims/yardshift/engine/a.ts', 'scripts/a.mjs'], [engine]), null)
  assert.equal(staleReason([doc], []), null)
})

test('a PR that changes what is drawn is stale once main has too; docs, tests and other sims are not', () => {
  const tt = 'src/sims/terminal-twin/'
  const drawing = [`${tt}modules/water.ts`]
  assert.match(staleReason(drawing, [`${tt}assets/models/shc/shc.glb`]), /changed what is drawn.*sync-main/)
  for (const other of [`${tt}docs/rendering-3d.md`, `${tt}tests/water.test.ts`, 'src/sims/yardshift/modules/board.ts', 'scripts/a.mjs']) {
    assert.equal(staleReason(drawing, [other]), null)
    assert.equal(staleReason([other], drawing), null)
  }
})

test('main is red by its last finished run; cancelled runs say nothing and a newer one is mentioned', () => {
  const run = (id, status, conclusion) => ({ id, status, conclusion, head_sha: `${id}bcdef0123`, html_url: 'https://x/1' })
  const red = mainState([run(1, 'completed', 'success'), run(2, 'completed', 'failure'), run(3, 'completed', 'cancelled'), run(4, 'in_progress', null)])
  assert.equal(red.red, true)
  assert.equal(describeMain(red), 'main: RED at 2bcdef0, https://x/1 (a newer run is still going)')
  assert.equal(describeMain(mainState([run(5, 'completed', 'success')])), 'main: green at 5bcdef0')
  assert.equal(mainState([]).red, false)
})
