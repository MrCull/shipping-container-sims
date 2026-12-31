// Run: node --test scripts/test-checked-code.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { codeHash } from './checked-code.mjs'

const tree = (files) => Object.entries(files).map(([path, id]) => `100644 blob ${id}\t${path}\0`).join('')
const BASE = { 'AGENTS.md': 'a1', 'src/a.ts': 'b1', 'src/sims/terminal-twin/docs/decision-points.md': 'c1' }
const hash = (files, extra) => codeHash(tree({ ...BASE, ...files }), extra)

test('Markdown changed, added or not there: the same code', () => {
  assert.equal(hash({ 'AGENTS.md': 'a2' }), hash({}))
  assert.equal(hash({ '.ai/plans/x/handover.md': 'd1' }), hash({}))
})

test('anything else is other code: a source file, a script, a workflow, a picture in docs/, a doc that a unit test reads', () => {
  for (const path of ['src/a.ts', 'scripts/new.mjs', '.github/workflows/pr-checks.yml', 'docs/a.png', 'src/sims/terminal-twin/docs/decision-points.md'])
    assert.notEqual(hash({ [path]: 'z9' }), hash({}), path)
})

test('other browser test groups are another check', () => {
  assert.notEqual(hash({}, '@core'), hash({}, '@core|@vessel'))
  assert.equal(hash({}, ''), hash({}))
})

test('CI reuses a pass on a pull request only, never on main, a manual run or a re-run by hand', () => {
  const yml = readFileSync(new URL('../.github/workflows/pr-checks.yml', import.meta.url), 'utf8')
  const lookups = yml.split('- name: ').filter((step) => step.includes('lookup-only: true'))
  assert.equal(lookups.length, 3)
  for (const step of lookups) assert.match(step, /if: .*github\.event_name == 'pull_request' && github\.run_attempt == 1/)
})
