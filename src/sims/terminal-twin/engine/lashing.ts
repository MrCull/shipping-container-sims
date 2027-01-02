/**
 * Lashing teams (#661): a limited pool per vessel for the two kinds of work on its hatch panels, the lashing release and
 * the securing. Only with `config.hatch.lashingTeams`; without it every task starts the moment it can and nothing here
 * runs. Pure state changes: the events are scheduled by `subsystems/hatch.ts`.
 *
 * A task is queued on `[eligibleAt, startedAt)` and worked on `[startedAt, startedAt + durationS)`. Times are added up
 * over the measured period only (`windowStart`), when a task starts or ends or a crane's wait ends; `lashingReport` adds
 * what is still open to copies.
 */
import { LASHING_WORK, type LashingKpiCounters, type LashingPool, type LashingTask, type LashingWork, type SimState, type StsState } from './state'

/** Start of the measured period (s): the counters went back to zero there (`subsystems/warmUp.ts`). */
const windowStart = (state: SimState): number => (state.warmUp?.ended ? state.warmUp.durationS : 0)

/** Seconds of `[from, to)` in the measured period. */
export const measured = (state: SimState, from: number, to: number): number => Math.max(0, to - Math.max(from, windowStart(state)))

const poolOf = (state: SimState, vesselId: string): LashingPool => ((state.lashing ??= {})[vesselId] ??= { active: [], queue: [] })

const zeroCounters = (): LashingKpiCounters => {
  const work = () => ({ done: 0, queueS: 0, activeS: 0, craneWaitS: 0, craneTeamWaitS: 0 })
  return { release: work(), secure: work(), perSts: {} }
}
const counters = (state: SimState): LashingKpiCounters => (state.kpis.lashing ??= zeroCounters())
const craneCounters = (k: LashingKpiCounters, stsId: string) => (k.perSts[stsId] ??= { waitS: 0, teamWaitS: 0 })

/** The lashing work a crane idles for, or null. `hatchWaitPanel` alone only names a securing. */
function craneWaitsFor(sts: StsState): { panelId: string; work: LashingWork } | null {
  if (sts.hatchWaitSince == null) return null
  if (sts.hatchJob?.waiting) return { panelId: sts.hatchJob.panelId, work: 'release' }
  return sts.hatchWaitPanel ? { panelId: sts.hatchWaitPanel, work: 'secure' } : null
}

/** Count the time up to `at` that a crane has waited while `task` was in the queue. */
function addTeamWait(state: SimState, k: LashingKpiCounters, sts: StsState, task: LashingTask, at: number): void {
  const on = craneWaitsFor(sts)
  if (on?.panelId !== task.panelId || on.work !== task.work) return
  const s = measured(state, Math.max(sts.hatchWaitSince as number, task.eligibleAt), at)
  k[task.work].craneTeamWaitS += s
  craneCounters(k, sts.id).teamWaitS += s
}

function begin(state: SimState, pool: LashingPool, task: LashingTask, at: number): void {
  const k = counters(state)
  k[task.work].queueS += measured(state, task.eligibleAt, at)
  for (const sts of Object.values(state.sts)) addTeamWait(state, k, sts, task, at)
  task.startedAt = at
  pool.active.push(task)
}

/** A panel needs a team: true when one starts on it now, false when it has to queue. Nobody jumps a queue. */
export function requestLashing(state: SimState, teams: number, vesselId: string, request: Omit<LashingTask, 'eligibleAt' | 'startedAt'>): boolean {
  const pool = poolOf(state, vesselId)
  counters(state)
  const same = (t: LashingTask) => t.panelId === request.panelId && t.work === request.work && t.cycle === request.cycle
  if (pool.active.some(same) || pool.queue.some(same)) throw new Error(`${request.panelId} already has a ${request.work} task in cycle ${request.cycle}`)
  const task: LashingTask = { ...request, eligibleAt: state.now, startedAt: null }
  // work that takes no time needs no team
  if (task.durationS === 0) return true
  if (pool.queue.length > 0 || pool.active.length >= teams) {
    pool.queue.push(task)
    return false
  }
  begin(state, pool, task, state.now)
  return true
}

/** The work on a panel is done: its team takes the oldest task of the queue, which is returned to be scheduled. */
export function finishLashing(state: SimState, vesselId: string, panelId: string, work: LashingWork, durationS: number): LashingTask | null {
  const k = counters(state)
  if (durationS > 0) {
    const pool = poolOf(state, vesselId)
    const i = pool.active.findIndex((t) => t.panelId === panelId && t.work === work)
    if (i < 0) throw new Error(`No lashing team is at work on the ${work} of ${panelId}`)
    const [task] = pool.active.splice(i, 1)
    k[work].activeS += measured(state, task.startedAt as number, state.now)
    k[work].done++
    const next = pool.queue.shift() ?? null
    if (next) begin(state, pool, next, state.now)
    return next
  }
  k[work].done++
  return null
}

/** Count a crane's hatch wait that ends at `at`. Call it before the crane forgets what it waited for. */
export function craneWaitEnds(state: SimState, sts: StsState, at: number): void {
  if (state.kpis.lashing) addCraneWait(state, state.kpis.lashing, sts, at)
}

function addCraneWait(state: SimState, k: LashingKpiCounters, sts: StsState, at: number): void {
  const on = craneWaitsFor(sts)
  if (!on) return
  const s = measured(state, sts.hatchWaitSince as number, at)
  k[on.work].craneWaitS += s
  craneCounters(k, sts.id).waitS += s
  for (const pool of Object.values(state.lashing ?? {})) for (const task of pool.queue) addTeamWait(state, k, sts, task, at)
}

/** One kind of lashing work in the measured period, open tasks and waits counted up to now. */
export interface LashingWorkReport {
  done: number
  /** At work now, and waiting for a team now. */
  active: number
  queued: number
  /** Summed over the tasks (s): two tasks queued for the same minute count two. Not a delay of the ship. */
  queueS: number
  /** Team time (s), summed over the teams. */
  activeS: number
  /** Crane time idle for this work (s), and the part of it in which the panel had no team yet. The rest waited for the work itself. */
  craneWaitS: number
  craneTeamWaitS: number
}

export interface LashingKpiReport extends Record<LashingWork, LashingWorkReport> {
  sts: Record<string, { waitS: number; teamWaitS: number }>
}

const r3 = (x: number): number => Math.round(x * 1000) / 1000

/** The lashing figures up to now; undefined until a panel needed a team. Leaves the state as it is. */
export function lashingReport(state: SimState): LashingKpiReport | undefined {
  if (!state.kpis.lashing) return undefined
  const k: LashingKpiCounters = structuredClone(state.kpis.lashing)
  const pools = Object.values(state.lashing ?? {})
  for (const pool of pools) {
    for (const t of pool.active) k[t.work].activeS += measured(state, t.startedAt as number, state.now)
    for (const t of pool.queue) k[t.work].queueS += measured(state, t.eligibleAt, state.now)
  }
  for (const sts of Object.values(state.sts)) addCraneWait(state, k, sts, state.now)
  const [release, secure] = LASHING_WORK.map((work): LashingWorkReport => {
    const count = (list: 'active' | 'queue') => pools.reduce((n, p) => n + p[list].filter((t) => t.work === work).length, 0)
    const { done, queueS, activeS, craneWaitS, craneTeamWaitS } = k[work]
    return { done, active: count('active'), queued: count('queue'), queueS: r3(queueS), activeS: r3(activeS), craneWaitS: r3(craneWaitS), craneTeamWaitS: r3(craneTeamWaitS) }
  })
  return { release, secure, sts: Object.fromEntries(Object.entries(k.perSts).map(([id, s]) => [id, { waitS: r3(s.waitS), teamWaitS: r3(s.teamWaitS) }])) }
}
