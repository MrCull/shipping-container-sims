// Run: node --test scripts/test-merge-render-budget.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mergeRenderBudget } from './merge-render-budget.mjs'

const file = (comment, start, closeup, tail = '') => `/** Doc. */
export const RENDER_BUDGETS: Record<'start' | 'yard-closeup', RenderCounts> = {
  // ${comment}
  start: { calls: ${start[0]}, triangles: ${start[1]} },
  'yard-closeup': { calls: ${closeup[0]}, triangles: ${closeup[1]} },
}
${tail}`
const base = file('old', [700, '1_000_000'], [100, '500_000'])

test('adds what the branch added or took to the counts of main, and keeps both reasons', () => {
  const main = file('trains', [720, '1_050_500'], [100, '500_000'])
  const branch = file('racks', [705, '1_010_000'], [90, '490_000'])
  assert.equal(mergeRenderBudget(base, main, branch), file('racks\n  // trains', [725, '1_060_500'], [90, '490_000']))
})

test('a reason the branch only kept is not brought back', () => {
  assert.equal(mergeRenderBudget(base, file('trains', [720, 1], [1, 1]), base), file('trains', [720, 1], [1, 1]))
})

test('refuses a branch that changed more than the budgets, and other cameras', () => {
  assert.throws(() => mergeRenderBudget(base, base, file('old', [1, 1], [1, 1], 'more')), /more than the budgets/)
  assert.throws(() => mergeRenderBudget(base, base.replaceAll('start', 'begin'), base), /cameras differ/)
})

test('reads the budget file in the repository', () => {
  const now = readFileSync(new URL('../src/sims/terminal-twin/tests/browser/renderBudget.budget.ts', import.meta.url), 'utf8')
  assert.equal(mergeRenderBudget(now, now, now), now)
})
