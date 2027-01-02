/**
 * One yard crane of a twin block stands still for a while (#664): what does it cost, and does it help to send new import
 * boxes elsewhere? Three runs with the same ships, trucks and trains: A undisturbed, B with the stop, C with the stop and
 * with diversion. They are the same run up to the chosen moment; all figures end at one common time.
 */
import { ENGINE_VERSION, type AscOutageProblem, type AscOutageView, type Simulation } from '../engine'
import type { ScenarioConfig } from '../scenario/types'
import { StudyError, checkKnown, digest, forkOf, quantile, ranClean, replayTo, runOn, startRun, type KnownRun, type RunPoint, hasPairedTrucks } from './common'
import { StudyMeter, boxMoves, type OnProgress, type StudyStep } from './progress'
import { RECOVERY_HOLD_S, RECOVERY_JOBS, excessJobSeconds, queueRecoveryS, type QueueStep, valueAt } from './queue'

export const OUTAGE_INPUT_FORMAT = 'terminal-twin-outage-study'
export const OUTAGE_INPUT_VERSION = 1
export const DEFAULT_OUTAGE_S = 1800
/** Followed after the repair unless a horizon is given (s). */
export const FOLLOW_UP_S = 7200

/** Everything that makes the study again, apart from what came out of it. */
export interface OutageStudyInput {
  format: typeof OUTAGE_INPUT_FORMAT
  version: typeof OUTAGE_INPUT_VERSION
  engineVersion: string
  scenario: ScenarioConfig
  /** Digest of `scenario`. */
  scenarioDigest: string
  seed: number
  /** The stop is asked for after exactly these events. */
  point: RunPoint
  ascId: string
  durationS: number
  /** The runs are followed to here at most. */
  horizonS: number
  policies: { A: 'none'; B: 'outage'; C: 'outage-and-divert' }
}

export type ArmId = 'A' | 'B' | 'C'

export type Recovery =
  | { status: 'recovered'; afterS: number }
  | { status: 'unconfirmed' | 'repair-beyond-horizon' | 'not-observed' }

export interface OutageArm {
  id: ArmId
  hash: string
  events: number
  /** Where this run stopped, which may be before the horizon. */
  endedAtS: number
  clean: boolean
  error: string | null
  /** Digest of the ships, trucks and trains that were due; the same in all three, or nothing is compared. */
  demand: string
  stoppedAtS: number | null
  repairedAtS: number | null
  /** Unassigned yard crane jobs over time, in all blocks and per block, from the moment of the request. */
  queue: QueueStep[]
  blockQueues: Record<string, QueueStep[]>
  /** Everything below counts from the request to the common end. */
  moves: number
  /** Ship boxes not moved yet, over all calls of the scenario, and yard crane jobs not done. */
  shipBoxesLeft: number
  yardJobsLeft: number
  downtimeS: number
  /** While the crane stood still, its partner was free with waiting jobs it could not reach. */
  partnerBlockedS: number
  /** The other crane of the block while this one stood still: the bays it could get to, and the most jobs out of its reach at any moment it was free. Null without a stop. */
  partner: { id: string; bays: { from: number; to: number } | null; mostBlocked: number } | null
  diversions: number
  fallbacks: number
  returns: number
  trucks: { finished: number; inside: number; p95S: number | null }
  /** Boxes that missed the train they were booked on; null without trains. */
  trainBoxesMissed: number | null
  /** Against A; null for A itself. */
  recovery: Recovery | null
  /** Jobs waiting beyond A's, times minutes, from the stop to the common end: 0 for A, null without a stop. */
  excessJobMinutes: number | null
  wallMs: number
}

export type OutageMeasure = 'moves' | 'shipBoxesLeft' | 'yardJobsLeft' | 'excessJobMinutes' | 'partnerBlockedS' | 'truckP95S' | 'trucksInside' | 'trainBoxesMissed'

export interface OutageRow {
  measure: OutageMeasure
  better: 'higher' | 'lower'
  values: Record<ArmId, number | null>
  /** B − A: what the stop does. C − B: what diverting does. Null when a side is missing. */
  effect: number | null
  diversion: number | null
}

export interface OutageStudy {
  kind: 'outage'
  input: OutageStudyInput
  /** All three runs are measured up to here (s). */
  cutoffS: number
  arms: Record<ArmId, OutageArm>
  rows: OutageRow[]
  /** Why the figures may not be compared; empty = they may. */
  problems: ('not-clean' | 'demand-differs' | 'stop-differs' | 'not-observed')[]
  thresholds: { jobs: number; holdS: number }
  wallMs: number
}

export interface OutageRequest {
  scenario: ScenarioConfig
  seed: number
  ascId: string
  /** The moment of the request (s), after every event of that second; or the exact point of an earlier study. */
  at: number | RunPoint
  durationS?: number
  horizonS?: number
  /** The run on screen this is about, if any. */
  known?: KnownRun
}

const WHY: Record<AscOutageProblem, string> = {
  'unknown-crane': 'there is no such yard crane',
  'not-twin-block': 'its block does not have two cranes',
  'bad-duration': 'the duration must be above 0 seconds',
  'already-requested': 'a stop was asked for already',
  'not-real-mode': 'the yard cranes are not simulated in this scenario',
}

const scenarioDigest = digest

/** Watches one run from the request on. Traces change at most once per second of the run's events. */
class Watch {
  readonly queue: QueueStep[] = []
  readonly blocks: Record<string, QueueStep[]> = {}
  readonly jobs: QueueStep[] = []
  readonly moves: QueueStep[] = []
  /** 1 while the partner stands still for the stopped crane. */
  readonly blocked: QueueStep[] = []
  partner: OutageArm['partner'] = null
  constructor(private readonly sim: Simulation) {
    for (const b of sim.query.yardBlocks()) this.blocks[b.id] = []
    this.look()
  }
  look(): void {
    const { query } = this.sim
    const t = this.sim.now
    const per: Record<string, number> = {}
    const jobs = query.ascJobs()
    let waiting = 0
    for (const j of jobs) {
      if (j.ascId !== null) continue
      waiting++
      per[j.blockId] = (per[j.blockId] ?? 0) + 1
    }
    put(this.queue, t, waiting)
    put(this.jobs, t, jobs.length)
    put(this.moves, t, query.completed().moves)
    for (const id of Object.keys(this.blocks)) put(this.blocks[id], t, per[id] ?? 0)
    const o = this.sim.ascOutage()
    if (o && o.stoppedAt !== null && o.repairedAt === null) this.partner = { id: o.partnerId, bays: o.partnerBays, mostBlocked: Math.max(this.partner?.mostBlocked ?? 0, o.blocked.length) }
    put(this.blocked, t, o && o.blocked.length > 0 && o.reachable.length === 0 ? 1 : 0)
  }
}

/** The last state of a second wins; a value that did not change needs no step. */
function put(line: QueueStep[], t: number, n: number): void {
  const last = line[line.length - 1]
  if (last?.t === t) {
    last.n = n
    if (line.length > 1 && line[line.length - 2].n === n) line.pop()
  } else if (last?.n !== n) line.push({ t, n })
}

/** What is kept of a run once it is over: a long day's events would not fit in memory three times. */
interface RanArm {
  hash: string
  events: number
  endedAtS: number
  clean: boolean
  error: string | null
  outage: AscOutageView | null
  watch: Pick<Watch, 'queue' | 'blocks' | 'jobs' | 'moves' | 'blocked' | 'partner'>
  /** When trucks were due, came and left, and when boxes missed their train. */
  due: [t: number, appointment: string | null, job: string | null][]
  came: [t: number, truckId: string][]
  left: [t: number, truckId: string][]
  missed: number[] | null
  trains: [id: string, arriveS: number, departS: number][]
  wallMs: number
}

function runArm(sim: Simulation, horizonS: number, stop: { ascId: string; durationS: number; divert: boolean } | null, tick: () => void, known?: KnownRun): RanArm {
  const started = performance.now()
  const watch = new Watch(sim)
  if (stop) sim.inject('AscOutageRequested', sim.now, { equipment: [stop.ascId] }, stop)
  runOn(sim, horizonS, () => {
    watch.look()
    checkKnown(sim, known)
    tick()
  })
  const ran: RanArm = {
    hash: sim.eventLogHash(),
    events: sim.eventLog().length,
    endedAtS: sim.now,
    clean: ranClean(sim),
    error: sim.firstError?.message ?? null,
    outage: sim.ascOutage(),
    watch: { queue: watch.queue, blocks: watch.blocks, jobs: watch.jobs, moves: watch.moves, blocked: watch.blocked, partner: watch.partner },
    due: [],
    came: [],
    left: [],
    missed: sim.query.trains().length > 0 ? [] : null,
    trains: sim.query.trains().map((t) => [t.id, t.arriveS, t.departS]),
    wallMs: 0,
  }
  for (const e of sim.eventLog()) {
    if (e.type === 'TruckArrivalDue') ran.due.push([e.t, e.payload.appointmentId ?? null, e.payload.transaction ?? null])
    else if (e.type === 'TruckArrived') ran.came.push([e.t, e.payload.truckId])
    else if (e.type === 'TruckGateOut') ran.left.push([e.t, e.payload.truckId])
    else if (e.type === 'TrainBoxMoved') ran.missed?.push(e.t)
  }
  ran.wallMs = Math.round(performance.now() - started)
  return ran
}

function measure(id: ArmId, scenario: ScenarioConfig, ran: RanArm, from: number, cutoffS: number): OutageArm {
  const { watch, outage: o } = ran
  const stoppedAtS = o?.stoppedAt ?? null
  const backS = o && stoppedAtS !== null ? stoppedAtS + o.durationS : null
  const inside = new Map(ran.came.filter(([t]) => t <= cutoffS).map(([t, truckId]) => [truckId, t]))
  const visits: number[] = []
  for (const [t, truckId] of ran.left) {
    const at = inside.get(truckId)
    if (t > cutoffS || at === undefined) continue
    inside.delete(truckId)
    if (t > from) visits.push(t - at)
  }
  return {
    id,
    hash: ran.hash,
    events: ran.events,
    endedAtS: ran.endedAtS,
    clean: ran.clean,
    error: ran.error,
    // whatever the terminal made of it: ships, truck arrivals (with the drivers' delays) and trains
    demand: digest([scenario.vessels, ran.due.filter(([t]) => t <= cutoffS), ran.trains]),
    stoppedAtS,
    repairedAtS: backS !== null && backS <= cutoffS ? backS : null,
    queue: watch.queue,
    blockQueues: watch.blocks,
    moves: valueAt(watch.moves, cutoffS) - valueAt(watch.moves, from),
    shipBoxesLeft: boxMoves(scenario) - valueAt(watch.moves, cutoffS),
    yardJobsLeft: valueAt(watch.jobs, cutoffS),
    downtimeS: backS === null || stoppedAtS === null ? 0 : Math.max(0, Math.min(backS, cutoffS) - stoppedAtS),
    partnerBlockedS: excessJobSeconds([], watch.blocked, from, cutoffS),
    partner: watch.partner,
    diversions: o?.diversions ?? 0,
    fallbacks: o?.fallbacks ?? 0,
    returns: o?.returns ?? 0,
    trucks: { finished: visits.length, inside: inside.size, p95S: quantile(visits, 0.95) },
    trainBoxesMissed: ran.missed && ran.missed.filter((t) => t > from && t <= cutoffS).length,
    recovery: null,
    excessJobMinutes: null,
    wallMs: ran.wallMs,
  }
}

function recoveryOf(a: OutageArm, arm: OutageArm, cutoffS: number): Recovery {
  if (arm.stoppedAtS === null || arm.stoppedAtS > cutoffS) return { status: 'not-observed' }
  if (arm.repairedAtS === null) return { status: 'repair-beyond-horizon' }
  const afterS = queueRecoveryS(a.queue, arm.queue, arm.repairedAtS, cutoffS)
  return afterS === null ? { status: 'unconfirmed' } : { status: 'recovered', afterS }
}

const MEASURES: [OutageMeasure, 'higher' | 'lower', (a: OutageArm) => number | null][] = [
  ['moves', 'higher', (a) => a.moves],
  ['shipBoxesLeft', 'lower', (a) => a.shipBoxesLeft],
  ['yardJobsLeft', 'lower', (a) => a.yardJobsLeft],
  ['excessJobMinutes', 'lower', (a) => a.excessJobMinutes],
  ['partnerBlockedS', 'lower', (a) => a.partnerBlockedS],
  ['truckP95S', 'lower', (a) => a.trucks.p95S],
  ['trucksInside', 'lower', (a) => a.trucks.inside],
  ['trainBoxesMissed', 'lower', (a) => a.trainBoxesMissed],
]

const minus = (x: number | null, y: number | null): number | null => (x === null || y === null ? null : x - y)

/** A run that stands at the moment of the request, where the stop can be asked for. */
function standAt({ scenario, seed, ascId, at, known }: OutageRequest, durationS: number, watch: (sim: Simulation) => () => void): Simulation {
  const sim = typeof at === 'number' ? startRun(scenario, seed) : replayTo(scenario, seed, at, watch)
  if (typeof at === 'number') {
    const tick = watch(sim)
    const { reason } = sim.runUntil({ time: at, predicate: () => (tick(), false) })
    // ended exactly there is too late as well: nothing follows
    if (!(at >= 0) || reason === 'ended' || reason === 'failed' || sim.now < at) throw new StudyError('not-reached', `the run ends at ${Math.round(sim.now)} s, before the moment asked for (${at} s)`)
  }
  const why = sim.ascOutageProblem(ascId, durationS)
  if (why) throw new StudyError(why, `${ascId}: ${WHY[why]}`)
  checkKnown(sim, known)
  return sim
}

export function runOutageStudy(req: OutageRequest, onProgress: OnProgress = () => {}): OutageStudy {
  const started = performance.now()
  const { scenario, seed, ascId } = req
  const durationS = req.durationS ?? DEFAULT_OUTAGE_S
  if (!hasPairedTrucks(scenario)) throw new StudyError('random-trucks', 'the trucks of this scenario come at random, drawn from what the yard then holds: the runs would not get the same trucks. Use a scenario with booked trucks.')
  const askedS = typeof req.at === 'number' ? req.at : req.at.t
  const endS = req.horizonS ?? askedS + durationS + FOLLOW_UP_S
  // the first run also covers the time up to the stop
  const meter = new StudyMeter(onProgress, [endS, endS - askedS, endS - askedS].map((s) => Math.max(1, s)))
  const run = (i: number, arm: ArmId) => (s: Simulation) => meter.run(i, { kind: 'outage', arm } satisfies StudyStep, s, endS)
  let tickA = (): void => {}
  let sim: Simulation | null = standAt(req, durationS, (s) => (tickA = run(0, 'A')(s)))
  const fork = forkOf(sim)
  const { point } = fork
  const horizonS = req.horizonS ?? point.t + durationS + FOLLOW_UP_S
  if (!(horizonS > point.t)) throw new StudyError('bad-horizon', `the horizon (${horizonS} s) is not after the moment of the stop (${point.t} s)`)
  const input: OutageStudyInput = {
    format: OUTAGE_INPUT_FORMAT,
    version: OUTAGE_INPUT_VERSION,
    engineVersion: ENGINE_VERSION,
    scenario,
    scenarioDigest: scenarioDigest(scenario),
    seed,
    point,
    ascId,
    durationS,
    horizonS,
    policies: { A: 'none', B: 'outage', C: 'outage-and-divert' },
  }
  const a = runArm(sim, horizonS, null, tickA, req.known)
  // eslint-disable-next-line no-useless-assignment -- lets its events go before the next run: a large day is some GB
  sim = null
  const from = (i: number, arm: ArmId, divert: boolean): RanArm => {
    const s = fork.open()
    return runArm(s, horizonS, { ascId, durationS, divert }, run(i, arm)(s))
  }
  const b = from(1, 'B', false)
  const c = from(2, 'C', true)
  const cutoffS = Math.min(a.endedAtS, b.endedAtS, c.endedAtS)
  const arms = { A: measure('A', scenario, a, point.t, cutoffS), B: measure('B', scenario, b, point.t, cutoffS), C: measure('C', scenario, c, point.t, cutoffS) }
  for (const arm of [arms.B, arms.C]) {
    arm.recovery = recoveryOf(arms.A, arm, cutoffS)
    if (arm.stoppedAtS !== null) arm.excessJobMinutes = excessJobSeconds(arms.A.queue, arm.queue, arm.stoppedAtS, cutoffS) / 60
  }
  arms.A.excessJobMinutes = 0
  const problems: OutageStudy['problems'] = []
  const all = Object.values(arms)
  if (all.some((x) => !x.clean)) problems.push('not-clean')
  if (all.some((x) => x.demand !== arms.A.demand)) problems.push('demand-differs')
  if (arms.B.recovery?.status === 'not-observed') problems.push('not-observed')
  else if (arms.B.stoppedAtS !== arms.C.stoppedAtS || arms.B.repairedAtS !== arms.C.repairedAtS) problems.push('stop-differs')
  return {
    kind: 'outage',
    input,
    cutoffS,
    arms,
    rows: MEASURES.map(([measure, better, of]) => {
      const values = { A: of(arms.A), B: of(arms.B), C: of(arms.C) }
      return { measure, better, values, effect: minus(values.B, values.A), diversion: minus(values.C, values.B) }
    }),
    problems,
    thresholds: { jobs: RECOVERY_JOBS, holdS: RECOVERY_HOLD_S },
    wallMs: Math.round(performance.now() - started),
  }
}

/** The study again from its recorded input (the `input` of an exported study, or that object alone). */
export function outageRequestOf(file: unknown): OutageRequest {
  const rec = file as { input?: unknown } | null
  const input = (rec?.input ?? rec) as Partial<OutageStudyInput> | null
  if (input?.format !== OUTAGE_INPUT_FORMAT || input.version !== OUTAGE_INPUT_VERSION) throw new StudyError('bad-input', `this is not the input of a yard crane outage study (format ${OUTAGE_INPUT_FORMAT}, version ${OUTAGE_INPUT_VERSION})`)
  const { engineVersion, scenario, seed, point, ascId, durationS, horizonS } = input as OutageStudyInput
  if (engineVersion !== ENGINE_VERSION) throw new StudyError('other-engine', `made with engine ${engineVersion}, this is ${ENGINE_VERSION}: the run would not be the same`)
  if (scenarioDigest(scenario) !== input.scenarioDigest) throw new StudyError('bad-input', 'the scenario was changed after the study was made')
  return { scenario, seed, at: point, ascId, durationS, horizonS }
}
