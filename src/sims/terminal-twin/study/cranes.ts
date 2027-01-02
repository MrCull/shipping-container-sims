/**
 * Would another crane split finish the ship earlier, and who pays for it (#663)? One ship, one seed: the run as it is (the
 * control), up to three other splits put in at the ship's own crane plan, and one bay that changes cranes during the work.
 * Every arm is a run of its own that goes on from the control as it stood when the plan was made, checked to be just that.
 */
import { ENGINE_VERSION, type BayTransfer, type BayTransferProblem, type ConflictWindow, type EngineEvent, type CranePlanReply, type CranePlanRequest, type CranePlanView, type Simulation } from '../engine'
import type { ScenarioConfig } from '../scenario/types'
import { StudyError, checkKnown, digest, forkOf, hasPairedTrucks, ranClean, runOn, startRun, type Fork, type KnownRun, type OnProgress, type RunPoint } from './common'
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

export interface CraneArm {
  id: string
  change: 'control' | CraneAlternative['change'] | { kind: 'transfer'; transfer: BayTransfer; atS: number }
  /** Cranes in rail order with their bays. */
  cranes: { stsId: string; bays: number[] }[]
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

export type CraneVerdict = 'improvement' | 'trade-off' | 'tie' | 'no-gain' | 'other-trucks' | 'incomplete' | 'invalid'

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
  /** `calibrated`: the terminal's measured pace; `nominal`: textbook cycles, no waiting. */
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

/** A truck as it came: when, and for what. */
type Truck = [t: number, what: string | null]

/** An arm and the trucks of its run up to its end, kept apart: a day's trucks do not belong in the result. */
interface RanArm {
  arm: CraneArm
  trucks: Truck[]
  endedAtS: number
}

/** Booked trucks are compared as they are due: what the yard then gives them may differ. Random ones are compared by what they came for. */
function trucksOf(sim: Simulation): Truck[] {
  const booked = hasPairedTrucks(sim.config)
  return sim.eventLog().flatMap((e): Truck[] => {
    if (e.type === 'TruckArrivalDue' && booked) return [[e.t, `${e.payload.appointmentId} ${e.payload.transaction}`]]
    return e.type === 'TruckArrived' && !booked ? [[e.t, `${e.payload.transaction}${e.payload.fallback ? ' fallback' : ''}`]] : []
  })
}

/** The same trucks came in both runs, as far as both went. */
export function sameTrucks(a: Pick<RanArm, 'trucks' | 'endedAtS'>, b: Pick<RanArm, 'trucks' | 'endedAtS'>): boolean {
  const end = Math.min(a.endedAtS, b.endedAtS)
  const until = (r: Pick<RanArm, 'trucks'>) => JSON.stringify(r.trucks.filter(([t]) => t < end))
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
  const arm: CraneArm = {
    ...start,
    cranes: cranes.map(({ stsId, bays }) => ({ stsId, bays })),
    finishS: accuracy?.actualFinishS ?? null,
    calls: query.vessels().map((v) => ({ vesselId: v.id, departedAtS: v.departedAt })),
    lastDepartureS: departures.length > 0 ? Math.max(...departures) : null,
    railWaitS: accuracy?.actualRailWaitS ?? 0,
    ...railWork(sim, vesselId),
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
  return { arm, trucks: trucksOf(sim), endedAtS: sim.now }
}

/** Travel of the quay cranes along the rail, and the ship's longest wait of one crane for another. */
function railWork(sim: Simulation, vesselId: string): Pick<CraneArm, 'gantryM' | 'worstWait'> {
  let gantryM = 0
  let worstWait: RailWaitSpell | null = null
  const bay = new Map<string, number | null>()
  const ship = new Map<string, string>()
  const open = new Map<string, RailWaitSpell>()
  const bayOf = new Map(sim.query.workPackages().map((p) => [p.id, p.bay]))
  const close = (stsId: string, toS: number): void => {
    const w = open.get(stsId)
    open.delete(stsId)
    if (w && ship.get(stsId) === vesselId && toS - w.fromS > (worstWait ? worstWait.toS - worstWait.fromS : 0)) worstWait = { ...w, toS }
  }
  for (const e of sim.eventLog()) {
    if (e.type === 'WorkPackageStarted') {
      bay.set(e.payload.stsId, bayOf.get(e.payload.packageId) ?? null)
      ship.set(e.payload.stsId, e.payload.vesselId)
      for (const w of open.values()) if (w.waiting === e.payload.stsId) w.bayWaiting = bay.get(e.payload.stsId) ?? null
    } else if (e.type === 'WorkPackageCompleted') bay.set(e.payload.stsId, null)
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
  return { gantryM, worstWait }
}

/**
 * The verdict on one arm. The ship counts by the end of its work, the others (and the ship) by their departure, at full
 * precision. A time that is missing is never a zero: then nothing is concluded. Nor is it when other trucks came: a
 * difference may then be theirs.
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
    if (!control.clean || !arm.clean || control.workload !== arm.workload || !sameCalls) return 'invalid'
    if (gainS === null || control.outstanding > 0 || arm.outstanding > 0 || [...control.calls, ...arm.calls].some((c) => c.departedAtS === null)) return 'incomplete'
    if (!trucksMatch) return 'other-trucks'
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
function toCranePlan(sim: Simulation, vesselId: string, horizonS: number | undefined): { decision: Decision; earlierAsks: number } {
  let earlierAsks = 0
  for (;;) {
    const ev = sim.nextCranePlanReply()
    if (ev?.payload.decisionPoint === 'cranePlan' && ev.payload.request.vesselId === vesselId) {
      const { request, reply, correlationId, version } = ev.payload
      if (reply.cranes.length > 0) return { decision: { request, reply, correlationId, version }, earlierAsks }
      earlierAsks++
    }
    if ((horizonS !== undefined && sim.now > horizonS) || !sim.step()) throw new StudyError('no-plan', sim.firstError ? `the run failed before ${vesselId} got its cranes: ${sim.firstError.message}` : `${vesselId} gets no cranes in this run`)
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
function runControl(input: CraneStudyInput): { fork: Fork; decision: Decision; earlierAsks: number; screened: ScreenedAlternative[]; ranked: Ranked[]; ran: RanArm } {
  const started = performance.now()
  const { scenario, seed, vesselId, horizonS } = input
  const sim = startRun(scenario, seed)
  const { decision, earlierAsks } = toCranePlan(sim, vesselId, horizonS)
  const { request, reply } = decision
  const fork = forkOf(sim)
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
  runOn(sim, horizonS, () => checkKnown(sim, input.known))
  return { fork, decision, earlierAsks, screened, ranked, ran: measure(sim, vesselId, { id: 'control', change: 'control', estimate }, null, started) }
}

/** One other split, put in at the crane plan. */
function runAlternative(input: CraneStudyInput, fork: Fork, decision: Decision, { alternative, estimate }: Ranked): RanArm {
  const started = performance.now()
  const sim = atDecision(fork, decision)
  sim.substituteCranePlan(alternative.reply)
  runOn(sim, input.horizonS)
  return measure(sim, input.vesselId, { id: alternative.id, change: alternative.change, estimate }, decision.reply, started)
}

export function runCraneStudy(input: CraneStudyInput, onProgress: OnProgress = () => {}): CraneStudy {
  const started = performance.now()
  const { scenario, seed, vesselId, horizonS } = input
  if (!scenario.vessels.some((v) => v.id === vesselId)) throw new StudyError('unknown-vessel', `no ship ${vesselId} in this scenario`)
  const runs = 1 + MAX_REPLAYS + (input.transfer ? 1 : 0)
  onProgress(0, runs, 'control')
  const { fork, decision, earlierAsks, screened, ranked, ran: control } = runControl(input)
  const compared = (ran: RanArm): CraneStudy['arms'][number] => ({ ...ran.arm, comparison: compareArm(control.arm, ran.arm, sameTrucks(control, ran)) })
  const arms: CraneStudy['arms'] = []
  for (const best of rankAlternatives(ranked.filter((r) => !input.only || r.alternative.change.kind === input.only)).slice(0, MAX_REPLAYS)) {
    onProgress(1 + arms.length, runs, best.alternative.id)
    arms.push(compared(runAlternative(input, fork, decision, best)))
    ;(screened.find((s) => s.id === best.alternative.id) as ScreenedAlternative).status = 'replayed'
  }

  let transfer: TransferTrial | null = null
  if (input.transfer) {
    onProgress(runs - 1, runs, 'transfer')
    const trial = runTransferTrial(input, fork, decision.reply)
    transfer = trial.trial
    if (trial.ran) arms.push(compared(trial.ran))
  }
  onProgress(runs, runs, 'done')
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

/** The run as it is, until, at one of its cranes' package releases, the plan read says a neighbour would do the next bay sooner. */
export function runTransferTrial(input: CraneStudyInput, fork: Fork, accepted: CranePlanReply): { trial: TransferTrial; ran: RanArm | null } {
  const started = performance.now()
  const { vesselId, horizonS } = input
  const sim = fork.open()
  const trial: TransferTrial = { status: 'no-opportunity', moments: 0, unavailable: {} }
  const no = (why: keyof TransferTrial['unavailable']): void => void (trial.unavailable[why] = (trial.unavailable[why] ?? 0) + 1)
  let made: { transfer: BayTransfer; atS: number; estimate: PlanEstimate } | null = null
  // a crane's next package is being decided at the very moment the last one ends: look once that is settled
  const settled = (ev: EngineEvent): boolean => ev.type === 'DecisionResolved' && ev.payload.decisionPoint === 'workPackageRelease' && ev.payload.request.vesselId === vesselId
  while (!made) {
    let due = false
    sim.runUntil({ ...(horizonS === undefined ? {} : { time: horizonS }), predicate: (ev) => (due = settled(ev)) })
    if (!due || sim.status !== 'ready') break
    trial.moments++
    const now = planEnd(sim.cranePlan(vesselId) as CranePlanView)
    let best: { transfer: BayTransfer; estimate: PlanEstimate } | null = null
    for (const { transfer, problem, cranes } of sim.bayTransfers(vesselId)) {
      const estimate = problem ? null : planEnd(sim.estimateCranes(vesselId, cranes))
      if (problem) no(problem)
      else if (!now || !estimate || now.finishS - estimate.finishS < MIN_TRANSFER_GAIN_S) no('no-predicted-gain')
      else if (!best || estimate.finishS < best.estimate.finishS) best = { transfer, estimate }
    }
    if (!best) continue
    sim.inject('CraneBayTransferRequested', sim.now, { equipment: [best.transfer.fromStsId, best.transfer.toStsId], vessels: [vesselId] }, best.transfer)
    const answered = sim.runUntil({ predicate: (ev) => ev.type === 'CraneBayTransferred' || ev.type === 'CraneBayTransferRejected' })
    const log = sim.eventLog()
    const answer = log[log.length - 1]
    if (answered.reason === 'condition' && answer.type === 'CraneBayTransferred') made = { transfer: best.transfer, atS: answer.t, estimate: best.estimate }
    else if (answer.type === 'CraneBayTransferRejected') {
      no(answer.payload.reason)
      trial.status = 'rejected'
    }
  }
  if (!made) return { trial, ran: null }
  trial.status = 'transferred'
  runOn(sim, horizonS)
  return { trial, ran: measure(sim, vesselId, { id: `during work, bay ${made.transfer.bay}: ${made.transfer.fromStsId} to ${made.transfer.toStsId}`, change: { kind: 'transfer', transfer: made.transfer, atS: made.atS }, estimate: made.estimate }, accepted, started) }
}
