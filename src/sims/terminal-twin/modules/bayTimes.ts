/**
 * One bay against its first plan (#512 part A): pure TS, no Vue. From the crane plan model (at the display time) and what
 * the bay's crane did: how late the bay runs, how much of that the crane brought with it and how much was lost in the
 * bay, on which job, its waiting there, and the bay's jobs on two time lanes, as first planned and as they really go.
 */
import type { PlanPackageView } from '../engine'
import { timeTicks, type CranePlanModel } from './cranePlanView'
import { waitShares, type CraneSummary, type CraneWork } from './craneWork'

export type JobKind = 'discharge' | 'load' | 'hatch'

/** Packages of one kind that follow each other, drawn as one block. Seconds of sim time. */
export interface JobBlock {
  id: string
  kind: JobKind
  /** The section worked; null for hatch covers. */
  section: 'deck' | 'hold' | null
  plan: { fromS: number; toS: number }
  /** What really happened, or is expected now. */
  real: { fromS: number; toS: number }
  /** How much of `real` has happened: up to here (`fromS` = nothing yet). */
  doneToS: number
}

export interface BayTimes {
  stsId: string
  /** Every job of the bay is finished: the times really happened. */
  done: boolean
  /** The crane has started in the bay. */
  started: boolean
  dueS: number
  endS: number
  /** Positive = late. `slipS` = `beforeS` + `inBayS`. */
  slipS: number
  /** Late when the crane got here (or should get here). */
  beforeS: number
  /** Lost in the bay itself. */
  inBayS: number
  /** The job that ran over by most, when it explains at least half of the time lost in the bay. */
  mostly: { kind: JobKind; section: 'deck' | 'hold' | null } | null
  /** Shares of the crane's time in the bay so far, longest first. */
  waits: CraneSummary['kinds']
  blocks: JobBlock[]
  /** Time axis: from the first start to the last finish, planned or real. */
  t0: number
  t1: number
  ticks: number[]
  /** Now, when it falls on the axis. */
  nowS: number | null
}

/** Losses under this are not worth a sentence (s). */
export const SMALL_LOSS_S = 60

const jobOf = (kind: PlanPackageView['kind']): JobKind => (kind === 'discharge' || kind === 'load' ? kind : 'hatch')

/** At most this many time labels fit under the lanes of a small panel. */
const MAX_TICKS = 6

/** The bay's times, or null when no crane has work planned in it. */
export function buildBayTimes(model: CranePlanModel, bay: number, works: ReadonlyMap<string, CraneWork>): BayTimes | null {
  const slip = model.baySlips.find((s) => s.bay === bay)
  if (!slip) return null
  const bars = model.bars.filter((b) => b.bay === bay).sort((a, b) => a.details.plannedStartS - b.details.plannedStartS)
  const now = model.nowS
  const blocks: JobBlock[] = []
  for (const b of bars) {
    const kind = jobOf(b.kind)
    const section = kind === 'hatch' ? null : b.section
    const plan = { fromS: b.details.plannedStartS, toS: b.details.plannedEndS }
    const doneToS = b.actual ? Math.min(b.toS, now) : b.fromS
    const last = blocks[blocks.length - 1]
    if (last && last.kind === kind && last.section === section) {
      last.plan.toS = Math.max(last.plan.toS, plan.toS)
      last.real = { fromS: Math.min(last.real.fromS, b.fromS), toS: Math.max(last.real.toS, b.toS) }
      if (b.actual) last.doneToS = Math.max(last.doneToS, doneToS)
    } else blocks.push({ id: b.id, kind, section, plan, real: { fromS: b.fromS, toS: b.toS }, doneToS })
  }

  const fromS = Math.min(...bars.map((b) => b.fromS))
  const beforeS = fromS - slip.planFromS
  const inBayS = slip.slipS - beforeS
  const over = (b: JobBlock): number => b.real.toS - b.real.fromS - (b.plan.toS - b.plan.fromS)
  const worst = blocks.reduce((a, b) => (over(b) > over(a) ? b : a))
  const started = bars.some((b) => b.actual)
  const workedToS = Math.min(now, slip.toS)

  const t0 = Math.min(slip.planFromS, fromS)
  const t1 = Math.max(slip.planToS, slip.toS, t0 + 1)
  const all = timeTicks(t0, t1)
  const every = Math.ceil(all.length / MAX_TICKS)
  return {
    stsId: slip.stsId,
    done: slip.done,
    started,
    dueS: slip.planToS,
    endS: slip.toS,
    slipS: slip.slipS,
    beforeS,
    inBayS,
    mostly: inBayS >= SMALL_LOSS_S && over(worst) >= inBayS / 2 ? { kind: worst.kind, section: worst.section } : null,
    waits: started && workedToS > fromS ? waitShares(works.get(slip.stsId)?.waits ?? [], fromS, workedToS) : [],
    blocks,
    t0,
    t1,
    ticks: all.filter((_, i) => i % every === 0),
    nowS: now >= t0 && now <= t1 ? now : null,
  }
}
