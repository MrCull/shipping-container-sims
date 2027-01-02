// Run: node --test scripts/test-verify-tests.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { loadSelectionInputs, selectGroups } from './smoke-select.mjs'
import { changedLines, changedSmokeTests, smokePlan } from './verify-tests.mjs'

const selection = loadSelectionInputs(fileURLToPath(new URL('..', import.meta.url)))
const planFor = (files, hasBrowser = true) => smokePlan(selectGroups({ labels: [], files, ...selection }).groups.map((g) => g.group), hasBrowser)

test('a Terminal Twin module change runs the render budget and names the other groups', () => {
  const plan = planFor(['src/sims/terminal-twin/modules/water.ts', 'src/sims/terminal-twin/modules/gateBookings.ts'])
  assert.equal(plan.run, true)
  assert.deepEqual(plan.lines, ['Smoke groups this change also selects, left to CI: home-wall, analysis. To run them here: pnpm run test:smoke --grep "@home-wall|@analysis" --trace off'])
})

test('new boxes in view and a new engine version run it too (scripts/merge-ticket.sh relies on that)', () => {
  for (const f of ['tests/drawn-boxes.reference.json', 'engine/simulation.ts']) assert.equal(planFor([`src/sims/terminal-twin/${f}`]).run, true, f)
})

test('docs, scripts and other sims do not run it', () => {
  assert.deepEqual(planFor(['src/sims/terminal-twin/docs/rendering-3d.md', 'docs/agents/tooling.md', 'scripts/a.mjs']), { run: false, lines: [] })
  assert.equal(planFor(['src/sims/yardshift/modules/board.ts']).run, false)
})

test('without a browser it warns instead', () => {
  const plan = planFor(['src/sims/terminal-twin/modules/water.ts'], false)
  assert.equal(plan.run, false)
  assert.match(plan.lines[0], /^WARNING: no Chromium.*--grep "@weight"/)
})

const SPEC = ["import x from 'y'", '', "test('a', () => {", '  one', '})', '', "test('b', () => {", '  two', '})'].join('\n')

const linesOf = (source, changed) => changedSmokeTests(source, changed).map((t) => t.line)

test('a changed line selects the browser test it is in, and only that one', () => {
  assert.deepEqual(linesOf(SPEC, [8]), [7])
  assert.deepEqual(linesOf(SPEC, [4]), [3])
  assert.deepEqual(linesOf(SPEC, []), [])
  assert.deepEqual(linesOf(SPEC.replace("test('b'", "test.only('b'"), [8]), [7])
})

test('a change above the first test, or a new spec, selects them all', () => {
  assert.deepEqual(linesOf(SPEC, [1]), [3, 7])
  assert.deepEqual(linesOf(SPEC, 'all'), [3, 7])
})

test('a @load test is marked, since a plain run leaves it out', () => {
  assert.deepEqual(changedSmokeTests(SPEC.replace("'b'", "'b @load'"), 'all').map((t) => t.load), [false, true])
})

test('changed lines are read from the new side of a diff, removals included', () => {
  assert.deepEqual(changedLines('@@ -1 +1 @@\n-a\n+b\n@@ -10,0 +12,3 @@ test\n@@ -20,2 +24,0 @@'), [1, 12, 13, 14, 24])
})
