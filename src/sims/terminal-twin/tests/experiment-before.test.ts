import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { executeReplicateHeadless, planBeforeAfter, type ExperimentFile } from '../cli/experiment'
import { executeBefore } from '../cli/experimentBefore'

/** `tt:experiment --before`: the same replicates with another checkout's code. The checkout itself is `cli/refWorktree.ts`. */
const file: ExperimentFile = {
  format: 'terminal-twin-experiment',
  version: 1,
  name: 'Tracer',
  base: { fixture: 'tracer-1sts-10-boxes' },
  horizonS: 3600,
  warmUpS: 0,
  seeds: [1, 2],
  primary: { kpi: 'grossMovesPerHour' },
}
const root = fileURLToPath(new URL('../../../..', import.meta.url))

describe('tt:experiment --before', () => {
  it('pairs the other commit with this one on the bare base, or on the one config of the file', () => {
    const plan = planBeforeAfter(file, { dir: '/x', commit: 'abc1234' })
    expect(plan.baseline).toBe('before')
    expect(plan.replicates.map((r) => [r.config, r.seed, r.before?.dir])).toEqual([['before', 1, '/x'], ['before', 2, '/x'], ['after', 1, undefined], ['after', 2, undefined]])
    expect(plan.replicates[0].command).toMatch(/ # at abc1234$/)
    const one = planBeforeAfter({ ...file, configs: [{ name: 'near', strategies: { shcDispatch: 'nearest-job' } }] }, { dir: '/x', commit: 'abc1234' })
    expect(one.configs).toEqual(['before', 'after'].map((name) => ({ name, strategies: { shcDispatch: 'nearest-job' } })))
    expect(() => planBeforeAfter({ ...file, configs: [{ name: 'A' }, { name: 'B' }] }, { dir: '/x', commit: 'abc1234' })).toThrow(/one config; this file has 2: A, B/)
  })

  it("runs with the code found in the other checkout, and reports it when that fails", async () => {
    const plan = planBeforeAfter(file, { dir: root, commit: 'abc1234' }).replicates[1]
    const own = executeReplicateHeadless(plan)
    expect((await executeBefore(plan, plan.before!)).summary?.eventLogHash).toBe(own.summary!.eventLogHash)

    const other = mkdtempSync(join(tmpdir(), 'tt-before-'))
    mkdirSync(join(other, 'src/sims/terminal-twin/cli'), { recursive: true })
    writeFileSync(
      join(other, 'src/sims/terminal-twin/cli/experiment.ts'),
      'export const planExperiment = (f) => ({ replicates: f.configs.map((c) => ({ config: c.name, seed: 2 })) })\nexport const executeReplicateHeadless = (p) => ({ kpis: { movesDone: 42 }, ran: p.config })\n',
    )
    expect(await executeBefore(plan, { ...plan.before!, dir: other })).toEqual({ kpis: { movesDone: 42 }, ran: 'before' })
    expect((await executeBefore(plan, { ...plan.before!, dir: '/no/such' })).error).toMatch(/^before: /)
  })
})
