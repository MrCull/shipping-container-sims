// Tests scripts/merge-pr.mjs: node --test scripts/test-merge-pr.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sceneFiles, sourcesAt } from './scene-graph.mjs'
import { describeMain, mainState, GATES, nearTimeouts, onlySmallJobsRunning, ownCommits, readArgs, refusal, splitMessage, squashMessage, staleReason, worthWaiting } from './merge-pr.mjs'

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

test('waits only when a small job is all that is missing', () => {
  const edited = [...green(), check('Em dash in title and body'), check('Em dash in title and body', null)]
  assert.equal(onlySmallJobsRunning(edited), true)
  assert.equal(onlySmallJobsRunning(green()), false)
  assert.equal(onlySmallJobsRunning([...green(), check('Build and Deploy Job', null)]), false)
  assert.equal(onlySmallJobsRunning([...edited, check('Something else', 'failure')]), false)
  assert.equal(onlySmallJobsRunning([check(GATES[0]), check(GATES[1], null), check('Something else', null)]), false)
})

test('a PR that GitHub blocks names the jobs it waits for (#668)', () => {
  const blocked = { ...pr, mergeable_state: 'blocked' }
  assert.match(refusal(blocked, [check(GATES[0]), check(GATES[1], null)]), /Browser smoke tests \(Terminal Twin\) \(in_progress\); none has failed.*--wait/)
  assert.doesNotMatch(refusal(blocked, [check(GATES[0], 'failure'), check(GATES[1], null)]), /--wait/)
})

test('--wait goes on while jobs run or a gate has not started, and stops at a failure', () => {
  assert.equal(worthWaiting(green()), false)
  assert.equal(worthWaiting([check(GATES[0]), check(GATES[1], null)]), true)
  assert.equal(worthWaiting([check('Unit tests (1/3)', null)]), true)
  assert.equal(worthWaiting([check(GATES[0]), check('Smoke build', 'failure'), check(GATES[1], null)]), false)
  assert.equal(worthWaiting([check(GATES[0], 'failure'), check(GATES[1], null)]), false)
  assert.equal(worthWaiting([...GATES.map((g) => check(g, 'failure')), ...GATES.map((g) => check(g, null))]), true)
  assert.equal(worthWaiting([...green(), check('Build and Deploy Job', null)]), false)
})

test('--wait goes on past the gates of an earlier run while its jobs run again', () => {
  for (const c of ['cancelled', 'failure']) assert.equal(worthWaiting([...GATES.map((g) => check(g, c)), check('Unit tests (1/3)', null)]), true, c)
  assert.equal(worthWaiting([check('Unit tests (1/3)', null), ...GATES.map((g) => check(g, 'failure'))]), false)
})

test('reads the number, then the options, and refuses anything else', () => {
  assert.deepEqual(readArgs(['668']), { number: '668', minutes: undefined })
  assert.deepEqual(readArgs(['668', '--wait']), { number: '668', minutes: 8 })
  assert.deepEqual(readArgs(['668', '--wait', '--dry-run']), { number: '668', minutes: 8 })
  assert.deepEqual(readArgs(['668', '--wait', '20', '--dry-run']), { number: '668', minutes: 20 })
  for (const bad of [[], ['--wait', '20'], ['--wait', '20', '668'], ['668', '--wait=20'], ['668', '20']]) assert.equal(readArgs(bad), null, bad.join(' '))
})

test('the newest run of a job counts, whatever the order, and replaced runs are passed over', () => {
  const old = GATES.map((name) => check(name, 'cancelled'))
  const stray = check('Browser smoke tests (shard)', 'cancelled')
  assert.equal(refusal(pr, [...green(), ...old, stray]), null)
  const passed = green()
  assert.match(refusal(pr, [check(GATES[1], 'failure'), ...passed]), /failure/)
})

const tt = 'src/sims/terminal-twin/'
const scene = sceneFiles(sourcesAt('HEAD'))
const same = { newerEngine: false, scene }
const newer = { newerEngine: true, scene }

test('a PR of the sim is stale once ENGINE_VERSION or a golden moved on main; other engine changes are not', () => {
  const engine = `${tt}engine/simulation.ts`
  const doc = `${tt}docs/rendering-3d.md`
  assert.match(staleReason([doc], [engine], newer), /newer terminal-twin engine.*sync-main/)
  assert.match(staleReason([doc], [`${tt}scenario/fixtures/yard-grouped.golden.json`], same), /newer terminal-twin engine/)
  assert.equal(staleReason([doc], [engine], same), null)
  assert.equal(staleReason([doc], [`${tt}modules/water.ts`], same), null)
  assert.equal(staleReason(['src/sims/yardshift/engine/a.ts', 'scripts/a.mjs'], [engine], newer), null)
  assert.equal(staleReason([doc], [], same), null)
})

test('a PR that changes what is drawn is stale once main has too; docs, tests and other sims are not', () => {
  const drawing = [`${tt}modules/water.ts`]
  assert.match(staleReason(drawing, [`${tt}assets/models/shc/shc.glb`], same), /changed what is drawn.*sync-main/)
  for (const f of ['stackShade', 'landsideRenderer']) assert.match(staleReason([`${tt}modules/${f}.ts`], [`${tt}modules/${f}.ts`], same), /changed what is drawn/)
  for (const other of [`${tt}docs/rendering-3d.md`, `${tt}tests/water.test.ts`, 'src/sims/yardshift/modules/board.ts', 'scripts/a.mjs']) {
    assert.equal(staleReason(drawing, [other], same), null)
    assert.equal(staleReason([other], drawing, same), null)
  }
})

test('a window PR (#511) needs no sync after a drawing PR (#510) or another window PR (#508)', () => {
  const at = (files) => files.map((f) => tt + f)
  const cranePlan = at(['components/CranePlanCard.vue', 'components/CranePlanView.vue', 'engine/index.ts', 'i18n/messages.ts', 'modules/cranePlanText.ts', 'modules/cranePlanView.ts', 'modules/craneWork.ts', 'skin.css', 'store/twinStore.ts', 'worker/craneWork.ts', 'worker/engineHost.ts', 'worker/protocol.ts'])
  const shading = at(['modules/containerInstancer.ts', 'modules/stackShade.ts', 'docs/rendering-3d.md', 'tests/stack-shade.test.ts'])
  const bookings = at(['TerminalTwin.vue', 'components/GatehousePanel.vue', 'components/OverlayToggles.vue', 'composables/useTwinScene.ts', 'engine/index.ts', 'engine/query.ts', 'modules/escape.ts', 'modules/gateBookings.ts', 'modules/picking.ts', 'store/twinStore.ts', 'worker/engineHost.ts', 'worker/protocol.ts'])
  assert.equal(staleReason(cranePlan, shading, same), null)
  assert.equal(staleReason(cranePlan, bookings, same), null)
  assert.match(staleReason(cranePlan, bookings, newer), /newer terminal-twin engine/)
})

test('a terminal counts as drawn by its layout and scenery, not by its names and pictures', () => {
  const drawing = [`${tt}modules/water.ts`]
  for (const f of ['tti-algeciras/scenery', 'tti-algeciras/layout.today']) assert.match(staleReason([`${tt}terminals/${f}.ts`], drawing, same), /changed what is drawn/)
  for (const f of ['tti-algeciras/texts', 'pictures']) assert.equal(staleReason([`${tt}terminals/${f}.ts`], drawing, same), null)
})

test('changes to two different terminals are never drawn together (#612 against #613)', () => {
  const at = (f) => `${tt}terminals/${f}.ts`
  const tti = [at('tti-algeciras/layout.2028'), `${tt}engine/landsideGraph.ts`]
  const london = [at('london-gateway/layout.today')]
  assert.equal(staleReason(tti, london, same), null)
  assert.match(staleReason(tti, [...london, at('tti-algeciras/scenery')], same), /changed what is drawn/)
  assert.match(staleReason(tti, [at('looks')], same), /changed what is drawn/)
  assert.match(staleReason(london, [`${tt}modules/water.ts`], same), /changed what is drawn/)
  assert.match(staleReason([`${tt}modules/water.ts`], london, same), /changed what is drawn/)
})

test('names the tests close to their time limit once each, and no other warning', () => {
  const slow = 'NEAR TIMEOUT: src/a.test.ts > a: 45 s of its 60 s'
  const annotations = [{ message: 'Node.js 20 is deprecated.' }, { message: slow }, { message: slow }, { message: null }]
  assert.deepEqual(nearTimeouts(annotations), [slow])
  assert.deepEqual(nearTimeouts([]), [])
})

test('main is red by its last finished run; cancelled runs say nothing and a newer one is mentioned', () => {
  const run = (id, status, conclusion) => ({ id, status, conclusion, head_sha: `${id}bcdef0123`, html_url: 'https://x/1' })
  const red = mainState([run(1, 'completed', 'success'), run(2, 'completed', 'failure'), run(3, 'completed', 'cancelled'), run(4, 'in_progress', null)])
  assert.equal(red.red, true)
  assert.equal(describeMain(red), 'main: RED at 2bcdef0, https://x/1 (a newer run is still going)')
  assert.equal(describeMain(mainState([run(5, 'completed', 'success')])), 'main: green at 5bcdef0')
  assert.equal(mainState([]).red, false)
})
