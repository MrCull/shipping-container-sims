/**
 * A planned stop of one yard crane (#664): a crane of a twin-ASC block is out of service for a fixed time.
 *
 *   AscOutageRequested (injected) → the crane takes no new job and steps aside for nobody, but finishes its lift, trip or
 *   step-aside → at its `AscReady`, or at once when idle: AscOutageStarted → … `durationS` … → AscOutageEnded
 *
 * It keeps its rail reservation where it stands, so its partner works what it can reach (`ascDispatch.ts` looks past the
 * rest). With `divert`, a discharge box whose pad choice falls on the block while the crane stands still is asked again
 * without that block's pads, from the same list of pads; boxes already sent stay as they are. All of it is state, so a
 * snapshot resumes it; without a stop nothing here runs.
 */
import type { EngineContext } from '../context'
import type { WtpPadSelectionRequest } from '../decisions/types'
import type { AscOutage, ShcJob, SimState } from '../state'
import { isFreePad } from '../decisions/padStrategies'

export type AscOutageProblem = 'unknown-crane' | 'not-twin-block' | 'bad-duration' | 'already-requested' | 'not-real-mode'

/** Why this stop cannot be asked for, or null. */
export function ascOutageProblem(state: SimState, ascId: string, durationS: number): AscOutageProblem | null {
  const asc = Object.values(state.ascs).find((a) => a.id === ascId)
  if (!asc) return 'unknown-crane'
  if (state.subsystems.asc !== 'real') return 'not-real-mode'
  if (Object.values(state.ascs).filter((a) => a.blockId === asc.blockId).length !== 2) return 'not-twin-block'
  if (!Number.isFinite(durationS) || durationS <= 0) return 'bad-duration'
  return state.ascOutage ? 'already-requested' : null
}

/** From the request to the repair: the crane takes no job and does not step aside. */
export const outOfService = (state: SimState, ascId: string): boolean => state.ascOutage?.ascId === ascId && state.ascOutage.repairedAt === null

const standsStill = (o: AscOutage | undefined): o is AscOutage => o !== undefined && o.stoppedAt !== null && o.repairedAt === null

export function requestAscOutage(ctx: EngineContext, req: { ascId: string; durationS: number; divert: boolean }): void {
  const { state } = ctx
  const why = ascOutageProblem(state, req.ascId, req.durationS)
  if (why) throw new Error(`AscOutageRequested for ${req.ascId} (${req.durationS} s): ${why}`)
  const asc = state.ascs[req.ascId]
  state.ascOutage = { ascId: asc.id, blockId: asc.blockId, requestedAt: state.now, durationS: req.durationS, stoppedAt: null, repairedAt: null, divert: req.divert, diversions: 0, fallbacks: 0, returns: 0 }
  if (asc.status === 'idle') stopWhenAsked(ctx, asc.id)
}

/** The crane is free: if a stop has been asked for, it starts now. */
export function stopWhenAsked(ctx: EngineContext, ascId: string): void {
  const o = ctx.state.ascOutage
  if (!o || o.ascId !== ascId || o.stoppedAt !== null) return
  const { now } = ctx.state
  o.stoppedAt = now
  const subjects = { equipment: [ascId] }
  ctx.schedule('AscOutageStarted', now, subjects, { ascId, blockId: o.blockId, until: now + o.durationS })
  ctx.schedule('AscOutageEnded', now + o.durationS, subjects, { ascId, blockId: o.blockId })
}

export function endAscOutage(ctx: EngineContext): void {
  const { state } = ctx
  if (!standsStill(state.ascOutage)) throw new Error('AscOutageEnded without a crane that stands still')
  state.ascOutage.repairedAt = state.now
}

/** When the block's waiting work can last have been held up by a stop: `Infinity` during one, its end after it. */
export const heldUpUntil = (state: SimState, blockId: string): number =>
  state.ascOutage?.blockId === blockId ? (state.ascOutage.repairedAt ?? Infinity) : -Infinity

// ── Diversion ───────────────────────────────────────────────────────────────

/** A pad is about to be asked for: mark the job if the answer may be changed. A choice asked for before the stop stays as it is. */
export function mayDivert(state: SimState, job: ShcJob): void {
  if (job.divert?.tried) job.divert = { from: null, tried: true } // the pad elsewhere went to another: still a box of this block
  else if (standsStill(state.ascOutage) && state.ascOutage.divert) job.divert = { from: null }
  else delete job.divert
}

/** What to do with a pad choice: take `padId`, or ask again without the stopped crane's block. */
export function divertPad(state: SimState, request: WtpPadSelectionRequest, padId: string | null): { padId: string | null; ask?: WtpPadSelectionRequest } {
  const o = state.ascOutage
  const job = state.shcJobs[request.jobId]
  const mark = job?.divert
  if (!o || !mark) return { padId }
  const inBlock = (id: string | null): boolean => id !== null && state.wtpPads[id]?.blockId === o.blockId
  // the second answer: a handler that has no pad elsewhere leaves the first choice standing
  if (request.avoidBlockId !== undefined) return { padId: padId === null || inBlock(padId) ? mark.from : padId }
  if (!inBlock(padId) || !standsStill(o)) return { padId }
  const others = request.wtpPads.filter((p) => p.blockId !== o.blockId)
  mark.from = padId
  if (!others.some(isFreePad)) return { padId }
  mark.tried = true
  return { padId, ask: { ...request, wtpPads: others, avoidBlockId: o.blockId } }
}

/** The box or boxes of a trip are sent to `padId`: count them if the block was avoided, or could not be. */
export function countDiversion(state: SimState, jobIds: (string | undefined)[], padId: string): void {
  const o = state.ascOutage
  const mark = state.shcJobs[jobIds[0] as string]?.divert
  if (!o || !mark) return
  const boxes = jobIds.filter((id) => id !== undefined).length
  if (state.wtpPads[padId]?.blockId !== o.blockId) {
    if (mark.from !== null || mark.tried) o.diversions += boxes
  } else if (mark.tried) o.returns += boxes
  else if (mark.from !== null) o.fallbacks += boxes
  delete state.shcJobs[jobIds[0] as string].divert
}
