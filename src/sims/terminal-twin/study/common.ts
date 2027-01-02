/**
 * What the what-if studies share (#663, #664, #665): a run that is rebuilt from its inputs up to a recorded point, and a
 * few figures. Every study makes its own simulations from a scenario and a seed, so the run on screen is never involved.
 * Runs in Node and in a browser worker; synchronous, so stopping the worker stops it.
 */
import { ENGINE_VERSION, HASH_SEED, createSimulation, hashDigest, hashUpdate, restoreSimulation, type EngineEvent, type Simulation } from '../engine'
import type { ScenarioConfig } from '../scenario/types'

/** A point in a run: after exactly this many events of its log, whatever else happens at the same second. */
export interface RunPoint {
  events: number
  hash: string
  t: number
}

/** The study cannot be made, or a replay did not come out as recorded. `code` is stable, for the screen's own words. */
export class StudyError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

export type OnProgress = (done: number, of: number, label: string) => void

/** Sweeps only, as the run on screen has it: the event log is the same either way. */
const CHECKS = { invariants: { perEvent: false } }

export const startRun = (scenario: ScenarioConfig, seed: number): Simulation => createSimulation(scenario, {}, { seed, ...CHECKS })

export const pointOf = (sim: Simulation): RunPoint => ({ events: sim.eventLog().length, hash: sim.eventLogHash(), t: sim.now })

/** A fresh run that stands at `point`; throws when it did not get there the same way. */
export function replayTo(scenario: ScenarioConfig, seed: number, point: RunPoint): Simulation {
  const sim = startRun(scenario, seed)
  while (sim.eventLog().length < point.events && sim.step()) {
    // the recorded part, event by event
  }
  if (sim.eventLog().length !== point.events || sim.eventLogHash() !== point.hash) throw new StudyError('prefix-mismatch', `the replay is not the recorded run after ${point.events} events (engine ${ENGINE_VERSION})`)
  // the clock can stand later than the last event
  if (sim.now < point.t) sim.runUntil({ time: point.t })
  if (sim.eventLog().length !== point.events || sim.now !== point.t) throw new StudyError('prefix-mismatch', `the replay does not stand at ${point.t} s after ${point.events} events`)
  return sim
}

/** One run that several go on from, each with its own state, without running the shared part again. */
export interface Fork {
  point: RunPoint
  /** The run as it stood at the point. Checked: nothing is changed in a run that is not the recorded one. */
  open(): Simulation
}

/** Keeps the state of `sim` as it is now; `sim` itself can go on. One copy is held, so that a long day fits in memory. */
export function forkOf(sim: Simulation): Fork {
  const point = pointOf(sim)
  const snapshot = sim.snapshot()
  return {
    point,
    open() {
      const run = restoreSimulation(snapshot, {}, CHECKS)
      const at = pointOf(run)
      if (at.events !== point.events || at.hash !== point.hash || at.t !== point.t) throw new StudyError('prefix-mismatch', `the run did not come back as it was after ${point.events} events`)
      return run
    },
  }
}

/** On to `horizonS`, or to the scenario's own end; `onEvent` sees every event after it was processed. */
export function runOn(sim: Simulation, horizonS: number | undefined, onEvent?: (ev: EngineEvent) => void): void {
  sim.runUntil({ ...(horizonS === undefined ? {} : { time: horizonS }), predicate: (ev) => (onEvent?.(ev), false) })
}

/** The run on screen as far as it got: a study of it must pass through the same point. */
export interface KnownRun {
  events: number
  hash: string
}

/** Call after every event of the undisturbed run. Something done by hand in the run on screen is not in its scenario and seed. */
export function checkKnown(sim: Simulation, known: KnownRun | undefined): void {
  if (known && sim.eventLog().length === known.events && sim.eventLogHash() !== known.hash) throw new StudyError('other-run', 'the run on screen was changed by hand, so it cannot be made again from its scenario and seed')
}

/** Hourly random arrivals are drawn as the run goes, from what the yard then holds: two runs do not get the same trucks. */
export const hasPairedTrucks = (s: ScenarioConfig): boolean => !s.landside || s.subsystems?.landside === 'off' || s.landside.appointments !== undefined || s.landside.hourlyProfile.every((n) => n === 0)

/** Ran to its horizon or end, without an engine error or a broken invariant. */
export const ranClean = (sim: Simulation): boolean => sim.firstError === null && sim.status !== 'failed' && sim.invariantReport().violations.length === 0

export const digest = (value: unknown): string => hashDigest(hashUpdate(HASH_SEED, JSON.stringify(value)))

/** The `p` quantile, interpolated between the two nearest of the sorted values (type 7); null without values. */
export function quantile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null
  const s = [...values].sort((a, b) => a - b)
  const at = (s.length - 1) * p
  const i = Math.floor(at)
  return s[i] + (at - i) * ((s[i + 1] ?? s[i]) - s[i])
}

export const mean = (values: readonly number[]): number | null => (values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length)
