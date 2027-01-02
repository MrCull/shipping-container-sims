/** How far a study is (#685): which run is going, what it is for, and the share of all its work that is done. Only reads the runs. */
import type { Simulation } from '../engine'
import type { ScenarioConfig } from '../scenario/types'
import type { CraneAlternative } from './craneAlternatives'
import type { SplitGroup } from './forecast/types'

export type StudyStep =
  | { kind: 'control' }
  | { kind: 'split'; change: CraneAlternative['change'] }
  | { kind: 'transfer' }
  | { kind: 'outage'; arm: 'A' | 'B' | 'C' }
  /** Made-up day `n` of the `of` in its group. */
  | { kind: 'day'; group: SplitGroup; n: number; of: number }

export interface StudyProgress {
  /** The run going on now, from 1. */
  run: number
  of: number
  /** Of all the work, 0 to 1. Never goes back. */
  share: number
  /** All the work, where a first run of its own weight counts as 1: 2.5 = two and a half such runs. */
  work: number
  /** With several seeds, the one this run belongs to; `run` and `of` then count within it. */
  seed?: number
  step: StudyStep
}
export type OnProgress = (p: StudyProgress) => void

/** At most this often (ms), and the clock is looked at only once in so many events. */
const EVERY_MS = 250
const EVERY_EVENTS = 128

/** Every box move the scenario's ships need. */
export const boxMoves = (s: ScenarioConfig): number =>
  s.vessels.reduce((n, v) => n + v.discharge + v.load + v.transshipment + (v.empties ?? []).reduce((k, r) => k + r.count, 0), 0)

/** Share of a run that is over: by its moves or by its clock, whichever is further. */
export function partOf(sim: Simulation, moves: number, horizonS: number | undefined): number {
  const endS = Math.min(horizonS ?? Infinity, sim.config.endConditions.simDurationS ?? Infinity)
  return Math.min(1, Math.max(moves > 0 ? sim.query.completed().moves / moves : 0, sim.now / endS))
}

export class StudyMeter {
  private share = 0
  private at: { run: number; step: StudyStep } | null = null

  /** `weights`: the work of each run, in any unit. */
  constructor(
    private readonly tell: OnProgress,
    private weights: number[],
    private readonly everyMs = EVERY_MS,
    private readonly everyEvents = EVERY_EVENTS,
  ) {}

  /** There turn out to be other runs to make, or smaller ones. */
  plan(weights: number[]): void {
    this.weights = weights
    this.say()
  }

  private total(): number {
    return this.weights.reduce((a, b) => a + b, 0)
  }

  private say(): void {
    if (this.at) this.tell({ ...this.at, of: this.weights.length, share: this.share, work: this.total() / this.weights[0] })
  }

  /** Run `i` (from 0) starts, from where `sim` stands. Tells so at once; call what comes back after every event. */
  run(i: number, step: StudyStep, sim: Simulation, horizonS?: number): () => void {
    const moves = boxMoves(sim.config)
    const from = partOf(sim, moves, horizonS)
    this.at = { run: i + 1, step }
    const say = (part: number): void => {
      const before = this.weights.slice(0, i).reduce((a, b) => a + b, 0)
      this.share = Math.max(this.share, Math.min(1, (before + this.weights[i] * part) / this.total()))
      this.say()
    }
    say(0)
    let events = 0
    let last = performance.now()
    return () => {
      if (++events % this.everyEvents !== 0) return
      const now = performance.now()
      if (now - last < this.everyMs) return
      last = now
      say(from < 1 ? (partOf(sim, moves, horizonS) - from) / (1 - from) : 1)
    }
  }
}
