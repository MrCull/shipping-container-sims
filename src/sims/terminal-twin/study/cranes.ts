/**
 * Would another crane split finish the ship earlier, and who pays for it (#663)? One ship, one seed: the run as it is (the
 * control), up to three other splits put in at the ship's own crane plan, and one bay that changes cranes during the work.
 * Every arm is a run of its own that goes on from the control as it stood when the plan was made, checked to be just that.
 */
import { ENGINE_VERSION, type BayTransfer, type BayTransferProblem, type ConflictWindow, type EngineEvent, type CranePlanReply, type CranePlanRequest, type CranePlanView, type Simulation, type TruckDraw, type TrucksFollowed } from '../engine'
import type { ScenarioConfig } from '../scenario/types'
import { StudyError, checkKnown, digest, forkOf, ranClean, runOn, startRun, type Fork, type KnownRun, type RunPoint } from './common'
import { StudyMeter, boxMoves, partOf, type OnProgress } from './progress'
import { craneAlternatives, ownerChanges, planKey, type CraneAlternative } from './craneAlternatives'

export const MAX_REPLAYS = 3
/** A bay changes cranes only when the plan then ends at least this much earlier (s), as far as is known at that moment. */
export const MIN_TRANSFER_GAIN_S = 60

export interface CraneStudyInput {
  scenario: ScenarioConfig
  seed: number
  vesselId: string
  /** Stop every run here (s); absent = at the scenario's own end. */
  horizonS?: number
  /** Run only alternatives of this kind (all are still screened); absent = the best of any kind. */
  only?: CraneAlternative['change']['kind']
  /** Also try one bay that changes cranes while the ship is being worked. */
  transfer?: boolean
  /** The run on screen this is about, if any. */
  known?: KnownRun
}

export interface PlanEstimate {
  finishS: number
  conflictS: number
}

export interface CallOutcome {
  vesselId: string
  departedAtS: number | null
}

/** The longest stretch in which one crane of the ship stood still for another. */
export interface RailWaitSpell {
  waiting: string
  blockedBy: string
  /** The bays both were at work on (null between two packages), by internal index. */
  bayWaiting: number | null
  bayBlocking: number | null
  fromS: number
  toS: number
}

/** A stretch of one crane's time at the ship: at work in a bay, or standing still for a neighbour. In between it has no work, or is on its way. */
export interface LaneSpan {
  kind: 'work' | 'wait'
  /** Internal index; null = between two bays. */
  bay: number | null
  fromS: number
  toS: number
}

export interface CraneArm {
  id: string
  change: 'control' | CraneAlternative['change'] | { kind: 'transfer'; transfer: BayTransfer; atS: number }
  /** Cranes in rail order with their bays. */
  cranes: { stsId: string; bays: number[]; spans: LaneSpan[] }[]
  /** At the moment of the change; null when the arm has none. */
  estimate: PlanEstimate | null
  /** End of the ship's last required package, to full precision; null when it did not get that far. */
  finishS: number | null
  calls: CallOutcome[]
  lastDepartureS: number | null
  /** The ship's cranes standing still for a neighbour, and all quay cranes' travel along the rail. */
  railWaitS: number
  gantryM: number
  worstWait: RailWaitSpell | null
  /** The control's trucks, sent in this run too at the same times: null for the control. */
  trucks: TrucksFollowed | null
  moves: number
  /** Packages of the ship not complete. */
  outstanding: number
  clean: boolean
  error: string | null
  /** The ship's packages, and each call's ship work: the same in every arm, or the arms cannot be compared. */
  workload: string
  baysMoved: number
  packagesMoved: number
  wallMs: number
}

export type CraneVerdict = 'improvement' | 'trade-off' | 'tie' | 'no-gain' | 'incomplete' | 'invalid'

export interface ArmComparison {
  verdict: CraneVerdict
  /** Control minus arm: above 0 = the ship is handled earlier (s). */
  gainS: number | null
  /** Arm minus control per call that leaves at another time (s). */
  departures: { vesselId: string; laterS: number }[]
}

export interface ScreenedAlternative {
  id: string
  change: CraneAlternative['change']
  estimate: PlanEstimate | null
  baysMoved: number
  packagesMoved: number
  status: 'replayed' | 'not-replayed' | 'rejected' | 'duplicate' | 'no-estimate'
  reason?: string
}

export interface TransferTrial {
  /** What happened to the one change that may be made. */
  status: 'transferred' | 'rejected' | 'no-opportunity'
  /** Moments looked at, and how often each rule said no (per bay and moment). */
  moments: number
  unavailable: Partial<Record<BayTransferProblem | 'no-predicted-gain', number>>
}

export interface CraneStudy {
  kind: 'cranes'
  engineVersion: string
  scenario: string
  seed: number
  vesselId: string
  horizonS: number | null
  /** The accepted plan's reply was the next event here. */
  point: RunPoint
  /** The plan request it answered: its number, contract version, and the cranes and work offered. */
  decision: { correlationId: string; version: number; offered: string; earlierAsks: number }
  /** `calibrated`: the terminal's measured pace; `nominal`: textbook cycles, no waits for boxes. */
  basis: 'calibrated' | 'nominal'
  screened: ScreenedAlternative[]
  control: CraneArm
  arms: (CraneArm & { comparison: ArmComparison })[]
  transfer: TransferTrial | null
  wallMs: number
}

const planEnd = (view: CranePlanView): PlanEstimate | null => {
  const ends = view.cranes.flatMap((c) => c.packages.map((p) => p.predictedEndS))
  const finishS = Math.max(...ends)
  return ends.length > 0 && Number.isFinite(finishS) ? { finishS, conflictS: view.conflicts.reduce((n, w: ConflictWindow) => n + w.toS - w.fromS, 0) } : null
}

/** An arm and when its trucks were due, kept apart: a day's trucks do not belong in the result. */
interface RanArm {
  arm: CraneArm
  trucksDue: number[]
  endedAtS: number
}

/** Trucks were due at the same times in both runs, as far as both went. */
export function sameTrucks(a: Pick<RanArm, 'trucksDue' | 'endedAtS'>, b: Pick<RanArm, 'trucksDue' | 'endedAtS'>): boolean {
  const end = Math.min(a.endedAtS, b.endedAtS)
  const until = (r: Pick<RanArm, 'trucksDue'>) => JSON.stringify(r.trucksDue.filter((t) => t < end))
  return until(a) === until(b)
}

/** What the arm did to the ship and to everyone else. The run must stand where it ended. */
function measure(sim: Simulation, vesselId: string, start: { id: string; change: CraneArm['change']; estimate: PlanEstimate | null }, accepted: CranePlanReply | null, startedMs: number): RanArm {
  const { query } = sim
  const packages = query.workPackages().filter((p) => p.vesselId === vesselId)
  const accuracy = sim.planAccuracy().find((a) => a.vesselId === vesselId)
  const plan = sim.cranePlan(vesselId)
  const cranes = (plan?.cranes ?? []).map((c) => ({ stsId: c.stsId, bays: [...c.bays], packageIds: c.packages.map((p) => p.id) }))
  const moved = accepted ? ownerChanges(accepted.cranes, cranes) : { bays: 0, packages: 0 }
  const departures = query.vessels().map((v) => v.departedAt).filter((t): t is number => t !== null)
  const { spans, ...rail } = railWork(sim, vesselId)
  const arm: CraneArm = {
    ...start,
    cranes: cranes.map(({ stsId, bays }) => ({ stsId, bays, spans: spans.get(stsId) ?? [] })),
    finishS: accuracy?.actualFinishS ?? null,
    calls: query.vessels().map((v) => ({ vesselId: v.id, departedAtS: v.departedAt })),
    lastDepartureS: departures.length > 0 ? Math.max(...departures) : null,
    railWaitS: accuracy?.actualRailWaitS ?? 0,
    ...rail,
    trucks: accepted ? sim.trucksFollowed() : null,
    moves: query.completed().moves,
    outstanding: packages.filter((p) => p.status !== 'complete').length,
    clean: ranClean(sim),
    error: sim.firstError?.message ?? null,
    workload: digest([
      packages.map((p) => [p.id, p.bay, p.section, p.kind, p.emptyReq ? p.emptyReq.slotIds : p.containerIds]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
      sim.config.vessels,
    ]),
    baysMoved: moved.bays,
    packagesMoved: moved.packages,
    wallMs: Math.round(performance.now() - startedMs),
  }
  return { arm, trucksDue: sim.eventLog().filter((e) => e.type === 'TruckArrivalDue').map((e) => e.t), endedAtS: sim.now }
}

/** Travel of the quay cranes along the rail, and for the ship: what each crane did when, and the longest wait of one for another. */
function railWork(sim: Simulation, vesselId: string): Pick<CraneArm, 'gantryM' | 'worstWait'> & { spans: Map<string, LaneSpan[]> } {
  let gantryM = 0
  let worstWait: RailWaitSpell | null = null
  const bay = new Map<string, number | null>()
  const ship = new Map<string, string>()
  const open = new Map<string, RailWaitSpell>()
  const spans = new Map<string, LaneSpan[]>()
  const add = (stsId: string, span: LaneSpan): void => {
    const own = spans.get(stsId) ?? []
    const same = own.filter((s) => s.kind === span.kind)
    const last = same[same.length - 1]
    // packages of one bay follow each other: one stretch
    if (last && last.bay === span.bay && span.fromS - last.toS < 1) last.toS = span.toS
    else if (span.toS > span.fromS) own.push(span)
    spans.set(stsId, own)
  }
  const started = new Map<string, number>()
  const bayOf = new Map(sim.query.workPackages().map((p) => [p.id, p.bay]))
  const close = (stsId: string, toS: number): void => {
    const w = open.get(stsId)
    open.delete(stsId)
    if (!w || ship.get(stsId) !== vesselId) return
    add(stsId, { kind: 'wait', bay: w.bayWaiting, fromS: w.fromS, toS })
    if (toS - w.fromS > (worstWait ? worstWait.toS - worstWait.fromS : 0)) worstWait = { ...w, toS }
  }
  for (const e of sim.eventLog()) {
    if (e.type === 'WorkPackageStarted') {
      bay.set(e.payload.stsId, bayOf.get(e.payload.packageId) ?? null)
      ship.set(e.payload.stsId, e.payload.vesselId)
      started.set(e.payload.stsId, e.t)
      for (const w of open.values()) if (w.waiting === e.payload.stsId) w.bayWaiting = bay.get(e.payload.stsId) ?? null
    } else if (e.type === 'WorkPackageCompleted') {
      const { stsId } = e.payload
      if (e.payload.vesselId === vesselId) add(stsId, { kind: 'work', bay: bay.get(stsId) ?? null, fromS: started.get(stsId) ?? e.t, toS: e.t })
      bay.set(stsId, null)
    }
    const p = e.payload as { stsId?: string; segments?: { axis: string; from: number; to: number; t0: number }[] }
    if (!e.type.startsWith('Sts') || p.stsId === undefined) continue
    if (e.type === 'StsWaitingForRail') {
      const before = open.get(p.stsId)
      if (before?.blockedBy === e.payload.blockedBy) continue
      close(p.stsId, e.t)
      open.set(p.stsId, { waiting: p.stsId, blockedBy: e.payload.blockedBy, bayWaiting: bay.get(p.stsId) ?? null, bayBlocking: bay.get(e.payload.blockedBy) ?? null, fromS: e.t, toS: e.t })
      continue
    }
    const travel = (p.segments ?? []).filter((s) => s.axis === 'gantry')
    for (const s of travel) gantryM += Math.abs(s.to - s.from)
    // it waits until it drives
    if (travel.length > 0) close(p.stsId, travel[0].t0)
  }
  for (const id of [...open.keys()]) close(id, sim.now)
  // a package still at work where the run ends
  for (const [id, b] of bay) if (b !== null && ship.get(id) === vesselId) add(id, { kind: 'work', bay: b, fromS: started.get(id) as number, toS: sim.now })
  return { gantryM, worstWait, spans }
}

/**
 * The verdict on one arm. The ship counts by the end of its work, the others (and the ship) by their departure, at full
 * precision. A time that is missing is never a zero: then nothing is concluded. Nor is it when trucks came at other times.
 */
export function compareArm(control: Pick<CraneArm, 'finishS' | 'calls' | 'clean' | 'workload' | 'outstanding'>, arm: Pick<CraneArm, 'finishS' | 'calls' | 'clean' | 'workload' | 'outstanding'>, trucksMatch = true): ArmComparison {
  const gainS = control.finishS !== null && arm.finishS !== null ? control.finishS - arm.finishS : null
  const of = new Map(arm.calls.map((c) => [c.vesselId, c.departedAtS]))
  const sameCalls = control.calls.length === arm.calls.length && control.calls.every((c) => of.has(c.vesselId))
  const departures = control.calls.flatMap((c) => {
    const other = of.get(c.vesselId) ?? null
    return c.departedAtS === null || other === null || other === c.departedAtS ? [] : [{ vesselId: c.vesselId, laterS: other - c.departedAtS }]
  })
  const verdict = ((): CraneVerdict => {
    if (!control.clean || !arm.clean || control.workload !== arm.workload || !sameCalls || !trucksMatch) return 'invalid'
    if (gainS === null || control.outstanding > 0 || arm.outstanding > 0 || [...control.calls, ...arm.calls].some((c) => c.departedAtS === null)) return 'incomplete'
    const later = departures.some((d) => d.laterS > 0)
    const earlier = departures.some((d) => d.laterS < 0)
    if (gainS > 0) return later ? 'trade-off' : 'improvement'
    if (gainS === 0 && departures.length === 0) return 'tie'
    return earlier ? 'trade-off' : 'no-gain'
  })()
  return { verdict, gainS, departures }
}

type Ranked = { alternative: CraneAlternative & { reply: CranePlanReply }; estimate: PlanEstimate; packagesMoved: number; key: string }

/** Earliest estimated end first; then less predicted waiting, fewer packages that change cranes, and the plan itself, so the order they were made in never matters. */
export const rankAlternatives = (list: Ranked[]): Ranked[] =>
  [...list].sort((a, b) => a.estimate.finishS - b.estimate.finishS || a.estimate.conflictS - b.estimate.conflictS || a.packagesMoved - b.packagesMoved || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))

interface Decision {
  request: CranePlanRequest
  reply: CranePlanReply
  correlationId: string
  version: number
}

/** On to the reply that gives the ship its cranes. An empty one means it waits: that is part of the run as it is. */
function toCranePlan(sim: Simulation, vesselId: string, horizonS: number | undefined, tick: () => void): { decision: Decision; earlierAsks: number } {
  let earlierAsks = 0
  for (;;) {
    const ev = sim.nextCranePlanReply()
    if (ev?.payload.decisionPoint === 'cranePlan' && ev.payload.request.vesselId === vesselId) {
      const { request, reply, correlationId, version } = ev.payload
      if (reply.cranes.length > 0) return { decision: { request, reply, correlationId, version }, earlierAsks }
      earlierAsks++
    }
    if ((horizonS !== undefined && sim.now > horizonS) || !sim.step()) throw new StudyError('no-plan', sim.firstError ? `the run failed before ${vesselId} got its cranes: ${sim.firstError.message}` : `${vesselId} gets no cranes in this run`)
    tick()
  }
}

const offeredDigest = (d: Decision): string => digest([d.request.vesselId, d.version, d.request])

/** A fresh run that stands at the same crane plan, or an error: the plan is never put in at the next one that looks like it. */
function atDecision(fork: Fork, decision: Decision): Simulation {
  const sim = fork.open()
  const ev = sim.nextCranePlanReply()
  if (ev?.payload.decisionPoint !== 'cranePlan' || ev.payload.correlationId !== decision.correlationId || offeredDigest({ ...ev.payload }) !== offeredDigest(decision))
    throw new StudyError('decision-mismatch', `the replay does not ask for ${decision.correlationId} at event ${fork.point.events}`)
  return sim
}

/** The undisturbed run to its end, and the alternatives judged at its crane plan. Apart from the rest so that this long run is let go before the next one starts. */
function runControl(input: CraneStudyInput, meter: StudyMeter): { fork: Fork; decision: Decision; earlierAsks: number; screened: ScreenedAlternative[]; ranked: Ranked[]; ran: RanArm; draws: readonly TruckDraw[]; transfer: TransferTrial | null; rest: number } {
  const started = performance.now()
  const { scenario, seed, vesselId, horizonS } = input
  const sim = startRun(scenario, seed)
  const tick = meter.run(0, { kind: 'control' }, sim, horizonS)
  const { decision, earlierAsks } = toCranePlan(sim, vesselId, horizonS, tick)
  const { request, reply } = decision
  const fork = forkOf(sim)
  // the other runs start here, so each is this much of a whole one
  const rest = 1 - partOf(sim, boxMoves(scenario), horizonS)
  meter.plan([1, ...Array<number>(MAX_REPLAYS + (input.transfer ? 1 : 0)).fill(rest)])
  sim.recordTrucks()
  const rail = new Map(request.cranes.map((c) => [c.stsId, c.railIndex]))
  const estimateOf = (r: CranePlanReply): PlanEstimate | null =>
    planEnd(sim.estimateCranes(vesselId, r.cranes.map((c) => ({ ...c, railIndex: rail.get(c.stsId) as number })).sort((a, b) => a.railIndex - b.railIndex)))

  const seen = new Set([planKey(request, reply)])
  const ranked: Ranked[] = []
  const screened: ScreenedAlternative[] = []
  for (const alternative of craneAlternatives(request, reply)) {
    const { id, change } = alternative
    if (alternative.reply === null) {
      screened.push({ id, change, estimate: null, baysMoved: 0, packagesMoved: 0, status: 'rejected', reason: alternative.why })
      continue
    }
    const moved = ownerChanges(reply.cranes, alternative.reply.cranes)
    const row = { id, change, estimate: null, baysMoved: moved.bays, packagesMoved: moved.packages }
    const key = planKey(request, alternative.reply)
    const reason = sim.cranePlanProblem(alternative.reply)
    if (reason) screened.push({ ...row, status: 'rejected', reason })
    else if (seen.has(key)) screened.push({ ...row, status: 'duplicate' })
    else {
      seen.add(key)
      const estimate = estimateOf(alternative.reply)
      screened.push({ ...row, estimate, status: estimate ? 'not-replayed' : 'no-estimate' })
      if (estimate) ranked.push({ alternative, estimate, packagesMoved: moved.packages, key })
    }
  }
  const estimate = estimateOf(reply)
  const each = (): void => {
    checkKnown(sim, input.known)
    tick()
  }
  // only looked for here: a run of its own is made when there is a bay to move
  const transfer = input.transfer ? newTrial() : null
  const found = transfer && nextTransfer(sim, input, transfer, each)
  if (transfer && found) transfer.status = 'transferred'
  runOn(sim, horizonS, each)
  return { fork, decision, earlierAsks, screened, ranked, ran: measure(sim, vesselId, { id: 'control', change: 'control', estimate }, null, started), draws: sim.truckRecord(), transfer, rest }
}

/** One other split, put in at the crane plan. */
function runAlternative(input: CraneStudyInput, fork: Fork, decision: Decision, draws: readonly TruckDraw[], { alternative, estimate }: Ranked, watch: (sim: Simulation) => () => void): RanArm {
  const started = performance.now()
  const sim = atDecision(fork, decision)
  sim.substituteCranePlan(alternative.reply)
  sim.followTrucks(draws)
  runOn(sim, input.horizonS, watch(sim))
  return measure(sim, input.vesselId, { id: alternative.id, change: alternative.change, estimate }, decision.reply, started)
}

export function runCraneStudy(input: CraneStudyInput, onProgress: OnProgress = () => {}): CraneStudy {
  const started = performance.now()
  const { scenario, seed, vesselId, horizonS } = input
  if (!scenario.vessels.some((v) => v.id === vesselId)) throw new StudyError('unknown-vessel', `no ship ${vesselId} in this scenario`)
  const meter = new StudyMeter(onProgress, Array(1 + MAX_REPLAYS + (input.transfer ? 1 : 0)).fill(1))
  const { fork, decision, earlierAsks, screened, ranked, ran: control, draws, transfer: seen, rest } = runControl(input, meter)
  const compared = (ran: RanArm): CraneStudy['arms'][number] => ({ ...ran.arm, comparison: compareArm(control.arm, ran.arm, sameTrucks(control, ran)) })
  const arms: CraneStudy['arms'] = []
  const chosen = rankAlternatives(ranked.filter((r) => !input.only || r.alternative.change.kind === input.only)).slice(0, MAX_REPLAYS)
  const movesBay = seen?.status === 'transferred'
  meter.plan([1, ...Array<number>(chosen.length + (movesBay ? 1 : 0)).fill(rest)])
  for (const best of chosen) {
    arms.push(compared(runAlternative(input, fork, decision, draws, best, (sim) => meter.run(1 + arms.length, { kind: 'split', change: best.alternative.change }, sim, horizonS))))
    ;(screened.find((s) => s.id === best.alternative.id) as ScreenedAlternative).status = 'replayed'
  }

  let transfer = seen
  if (movesBay) {
    const trial = runTransferTrial(input, fork, decision.reply, draws, (sim) => meter.run(1 + arms.length, { kind: 'transfer' }, sim, horizonS))
    transfer = trial.trial
    if (trial.ran) arms.push(compared(trial.ran))
  }
  return {
    kind: 'cranes',
    engineVersion: ENGINE_VERSION,
    scenario: scenario.name,
    seed,
    vesselId,
    horizonS: horizonS ?? null,
    point: fork.point,
    decision: { correlationId: decision.correlationId, version: decision.version, offered: offeredDigest(decision), earlierAsks },
    basis: decision.request.estimator.pace ? 'calibrated' : 'nominal',
    screened,
    control: control.arm,
    arms,
    transfer,
    wallMs: Math.round(performance.now() - started),
  }
}

const newTrial = (): TransferTrial => ({ status: 'no-opportunity', moments: 0, unavailable: {} })
const notNow = (trial: TransferTrial, why: keyof TransferTrial['unavailable']): void => void (trial.unavailable[why] = (trial.unavailable[why] ?? 0) + 1)

/** On to the first package release of one of the ship's cranes at which the plan read says a neighbour would do the next bay sooner; null at the end of the run. Only reads, so the run goes on as it would have. */
function nextTransfer(sim: Simulation, { vesselId, horizonS }: CraneStudyInput, trial: TransferTrial, each: () => void): { transfer: BayTransfer; estimate: PlanEstimate } | null {
  // a crane's next package is being decided at the very moment the last one ends: look once that is settled
  const settled = (ev: EngineEvent): boolean => ev.type === 'DecisionResolved' && ev.payload.decisionPoint === 'workPackageRelease' && ev.payload.request.vesselId === vesselId
  for (;;) {
    let due = false
    sim.runUntil({ ...(horizonS === undefined ? {} : { time: horizonS }), predicate: (ev) => (each(), (due = settled(ev))) })
    if (!due || sim.status !== 'ready') return null
    trial.moments++
    const now = planEnd(sim.estimateCranes(vesselId, (sim.cranePlan(vesselId) as CranePlanView).cranes.map((c) => ({ ...c, packageIds: c.packages.map((p) => p.id) }))))
    let best: { transfer: BayTransfer; estimate: PlanEstimate } | null = null
    for (const { transfer, problem, cranes } of sim.bayTransfers(vesselId)) {
      const estimate = problem ? null : planEnd(sim.estimateCranes(vesselId, cranes))
      if (problem) notNow(trial, problem)
      else if (!now || !estimate || now.finishS - estimate.finishS < MIN_TRANSFER_GAIN_S) notNow(trial, 'no-predicted-gain')
      else if (!best || estimate.finishS < best.estimate.finishS) best = { transfer, estimate }
    }
    if (best) return best
  }
}

/** The run as it is until such a moment; then the bay changes cranes. */
export function runTransferTrial(input: CraneStudyInput, fork: Fork, accepted: CranePlanReply, draws: readonly TruckDraw[], watch: (sim: Simulation) => () => void): { trial: TransferTrial; ran: RanArm | null } {
  const started = performance.now()
  const { vesselId, horizonS } = input
  const sim = fork.open()
  sim.followTrucks(draws)
  const tick = watch(sim)
  const trial = newTrial()
  let made: { transfer: BayTransfer; atS: number; estimate: PlanEstimate } | null = null
  while (!made) {
    const best = nextTransfer(sim, input, trial, tick)
    if (!best) break
    sim.inject('CraneBayTransferRequested', sim.now, { equipment: [best.transfer.fromStsId, best.transfer.toStsId], vessels: [vesselId] }, best.transfer)
    const answered = sim.runUntil({ predicate: (ev) => ev.type === 'CraneBayTransferred' || ev.type === 'CraneBayTransferRejected' })
    const log = sim.eventLog()
    const answer = log[log.length - 1]
    if (answered.reason === 'condition' && answer.type === 'CraneBayTransferred') made = { transfer: best.transfer, atS: answer.t, estimate: best.estimate }
    else if (answer.type === 'CraneBayTransferRejected') {
      notNow(trial, answer.payload.reason)
      trial.status = 'rejected'
    }
  }
  if (!made) return { trial, ran: null }
  trial.status = 'transferred'
  runOn(sim, horizonS, tick)
  return { trial, ran: measure(sim, vesselId, { id: `during work, bay ${made.transfer.bay}: ${made.transfer.fromStsId} to ${made.transfer.toStsId}`, change: { kind: 'transfer', transfer: made.transfer, atS: made.atS }, estimate: made.estimate }, accepted, started) }
}
