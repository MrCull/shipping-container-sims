import { describe, expect, it } from 'vitest'
import { buildBayTimes } from '../modules/bayTimes'
import type { CranePlanModel, PlanBar } from '../modules/cranePlanView'
import type { CraneWork } from '../modules/craneWork'

const MIN = 60
type Job = { kind: PlanBar['kind']; section?: 'deck' | 'hold'; plan: [number, number]; real: [number, number]; actual?: boolean }

/** A model with one bay (0) worked by STS108; times in minutes. */
function modelOf(jobs: Job[], nowMin: number): CranePlanModel {
  const bars = jobs.map(({ kind, section = 'hold', plan, real, actual = real[0] <= nowMin }, i) => ({
    id: `p${i}`,
    bay: 0,
    stsId: 'STS108',
    kind,
    section,
    actual,
    fromS: real[0] * MIN,
    toS: real[1] * MIN,
    details: { plannedStartS: plan[0] * MIN, plannedEndS: plan[1] * MIN },
  }))
  const planToS = Math.max(...jobs.map((j) => j.plan[1])) * MIN
  const toS = Math.max(...jobs.map((j) => j.real[1])) * MIN
  const slip = { bay: 0, stsId: 'STS108', planFromS: Math.min(...jobs.map((j) => j.plan[0])) * MIN, planToS, toS, done: toS <= nowMin * MIN, slipS: toS - planToS }
  return { bars, baySlips: [slip], nowS: nowMin * MIN } as unknown as CranePlanModel
}

const works = (waits: { kind: string; fromS: number; toS: number }[] = []): Map<string, CraneWork> =>
  new Map([['STS108', { stsId: 'STS108', waits } as unknown as CraneWork]])

/** The crane comes 60 min late and loads the hold 15 min slower than planned. */
const LATE: Job[] = [
  { kind: 'discharge', section: 'deck', plan: [0, 20], real: [60, 80] },
  { kind: 'hatch-remove', plan: [20, 24], real: [80, 84] },
  { kind: 'hatch-remove', plan: [24, 28], real: [84, 89] },
  { kind: 'load', plan: [28, 60], real: [89, 136] },
]

describe('one bay against its first plan', () => {
  it('splits the delay into before the crane got here and in the bay, and names the job that ran over', () => {
    const t = buildBayTimes(modelOf(LATE, 100), 0, works())!
    expect(t).toMatchObject({ stsId: 'STS108', started: true, done: false, dueS: 60 * MIN, endS: 136 * MIN, slipS: 76 * MIN, beforeS: 60 * MIN, inBayS: 16 * MIN })
    expect(t.beforeS + t.inBayS).toBe(t.slipS)
    expect(t.mostly).toEqual({ kind: 'load', section: 'hold' })
  })

  it('joins hatch covers that follow each other into one block, and marks how much of each block has happened', () => {
    const t = buildBayTimes(modelOf(LATE, 100), 0, works())!
    expect(t.blocks.map((b) => [b.kind, b.section])).toEqual([['discharge', 'deck'], ['hatch', null], ['load', 'hold']])
    expect(t.blocks[1]).toMatchObject({ plan: { fromS: 20 * MIN, toS: 28 * MIN }, real: { fromS: 80 * MIN, toS: 89 * MIN }, doneToS: 89 * MIN })
    expect(t.blocks[2].doneToS).toBe(100 * MIN)
  })

  it('counts time won as negative: a crane that comes early and a bay that catches up', () => {
    const t = buildBayTimes(modelOf([{ kind: 'load', plan: [30, 90], real: [10, 60] }], 40), 0, works())!
    expect(t).toMatchObject({ slipS: -30 * MIN, beforeS: -20 * MIN, inBayS: -10 * MIN, mostly: null })
    expect(t.t0).toBe(10 * MIN)
    expect(t.t1).toBe(90 * MIN)
  })

  it('names no job when none explains half of the time lost', () => {
    const even: Job[] = [
      { kind: 'discharge', section: 'deck', plan: [0, 10], real: [0, 15] },
      { kind: 'discharge', section: 'hold', plan: [10, 20], real: [15, 30] },
      { kind: 'load', plan: [20, 30], real: [30, 45] },
    ]
    expect(buildBayTimes(modelOf(even, 20), 0, works())).toMatchObject({ inBayS: 15 * MIN, mostly: null })
  })

  it('takes waiting as a share of the crane\'s time in this bay so far, not of its time elsewhere', () => {
    const waits = [
      { kind: 'box', fromS: 10 * MIN, toS: 50 * MIN }, // before this bay
      { kind: 'box', fromS: 90 * MIN, toS: 98 * MIN },
      { kind: 'lashing', fromS: 80 * MIN, toS: 82 * MIN },
    ]
    const t = buildBayTimes(modelOf(LATE, 100), 0, works(waits))!
    expect(t.waits.map((w) => [w.kind, Math.round(100 * w.share)])).toEqual([['box', 20], ['lashing', 5]])
  })

  it('has no waiting before the crane starts, and hides a now that is off the axis', () => {
    const t = buildBayTimes(modelOf(LATE, -30), 0, works())!
    expect(t).toMatchObject({ started: false, waits: [], nowS: null })
    expect(t.blocks.every((b) => b.doneToS === b.real.fromS)).toBe(true)
  })

  it('gives nothing for a bay without crane work', () => {
    expect(buildBayTimes(modelOf(LATE, 100), 2, works())).toBeNull()
  })
})
