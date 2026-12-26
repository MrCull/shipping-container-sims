/** #326 rendering-budget guard, the pure part: which counts are over budget and what the failure says. */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { RENDER_BUDGET_TODO, renderBudgetFailures, updateBudgetSource } from './browser/renderBudget'

const FILE = 'src/sims/terminal-twin/tests/browser/renderBudget.budget.ts'
const budget = { calls: 800, triangles: 1_000_000 }

describe('renderBudgetFailures', () => {
  it('passes counts at or under the budget plus its tolerance', () => {
    expect(renderBudgetFailures('overview', { calls: 800, triangles: 1_000_000 }, budget, 0.02, FILE)).toEqual([])
    expect(renderBudgetFailures('overview', { calls: 816, triangles: 1_020_000 }, budget, 0.02, FILE)).toEqual([])
  })

  it('names the camera, the measured value, the budget and the file to edit for each count over it', () => {
    const failures = renderBudgetFailures('yard-closeup', { calls: 817, triangles: 1_020_001 }, budget, 0.02, FILE)
    expect(failures).toEqual([
      `yard-closeup: 817 draw calls is over the budget of 800 (+2 % tolerance allows 816). A heavier scene is a reviewed change: raise the budget in ${FILE} in the same PR (RENDER_BUDGET_UPDATE=1 writes the measured counts there).`,
      `yard-closeup: 1020001 triangles is over the budget of 1000000 (+2 % tolerance allows 1020000). A heavier scene is a reviewed change: raise the budget in ${FILE} in the same PR (RENDER_BUDGET_UPDATE=1 writes the measured counts there).`,
    ])
  })
})

const SOURCE = `export const RENDER_BUDGETS: Record<'start' | 'overview' | 'yard-closeup', RenderCounts> = {
  // measured 21 Nov 2026 (#326).
  start: { calls: 805, triangles: 1_153_545 },
  overview: { calls: 324, triangles: 394_343 },
  'yard-closeup': { calls: 483, triangles: 761_423 },
}
`

describe('updateBudgetSource (RENDER_BUDGET_UPDATE=1)', () => {
  const measured = { start: { calls: 820, triangles: 1177681 }, overview: { calls: 326, triangles: 399487 }, 'yard-closeup': { calls: 498, triangles: 780413 } }

  it('writes every camera\'s measured counts, up or down', () => {
    const out = updateBudgetSource(SOURCE, measured, '6 Dec 2026')
    expect(out).toContain("start: { calls: 820, triangles: 1_177_681 },")
    expect(out).toContain("overview: { calls: 326, triangles: 399_487 },")
    expect(out).toContain("'yard-closeup': { calls: 498, triangles: 780_413 },")
    expect(out).not.toContain('calls: 805')
  })

  it('puts a reason placeholder naming the old and new counts in place of the last reason', () => {
    const out = updateBudgetSource(SOURCE, measured, '6 Dec 2026')
    const lines = out.split('\n')
    const todo = lines.findIndex((l) => l.includes(RENDER_BUDGET_TODO))
    expect(todo).toBe(lines.findIndex((l) => l.trimStart().startsWith('start:')) - 1)
    expect(lines[todo]).toContain('6 Dec 2026')
    expect(lines[todo]).toContain('start 805 to 820 calls')
    expect(todo).toBe(1)
    expect(out).not.toContain('21 Nov 2026')
  })

  it('does the same with Windows line endings', () => {
    const out = updateBudgetSource(SOURCE.replaceAll('\n', '\r\n'), measured, '6 Dec 2026')
    expect(out.replaceAll('\r\n', '\n')).toBe(updateBudgetSource(SOURCE, measured, '6 Dec 2026'))
  })

  it('leaves the source unchanged when every count already matches', () => {
    const same = { start: { calls: 805, triangles: 1153545 }, overview: { calls: 324, triangles: 394343 }, 'yard-closeup': { calls: 483, triangles: 761423 } }
    expect(updateBudgetSource(SOURCE, same, '6 Dec 2026')).toBe(SOURCE)
  })

  it('the committed budget file carries no unfilled reason placeholder', () => {
    expect(readFileSync(FILE, 'utf8')).not.toContain(RENDER_BUDGET_TODO)
  })
})
