/**
 * The part that recording and replay share (#666): which shuttle requests are open at one simulated time, and what the
 * engine does with an answer. Synchronous, and the same calls in the same order for both, so a replay cannot take
 * another path than the recording did.
 */
import { diffableText, hashDigest, HASH_SEED, hashUpdate, type EngineEvent, type EventOf, type ExternalOutcome, type ShcDispatchReply, type ShcDispatchRequest, type Simulation, type StopReason } from '../engine'
import { DECISION_POINT, type ReplyFailure } from './contract'

/** What came back for one request: the first outcome, which a replay hands to the engine again. */
export type CallOutcome = { kind: 'reply'; reply: ShcDispatchReply } | { kind: 'timeout'; timeoutMs: number } | ({ kind: 'failure' } & ReplyFailure)

/** What the engine made of it. Computed again in a replay, and compared. */
export interface Consequence {
  appliedAtS: number
  /** Who chose: `external`, or `fallback:<strategy>`. */
  answeredBy: string
  choice: ShcDispatchReply
  /** `no-pad`: valid, but no pad and no waiting spot was free, so the job stays open. `engine-stopped`: an error, a broken invariant or the end of the run came first. */
  result: 'assigned' | 'declined' | 'stale' | 'no-pad' | 'engine-stopped'
  /** `assigned`: the jobs the carrier now holds. */
  jobIds?: string[]
  /** `stale`: why, and the request that followed (null: the carrier waits). */
  staleReason?: EventOf<'ShcDispatchStale'>['payload']['reason']
  askedAgainAs?: string | null
}

/** One request with its place in the run. */
export interface OpenCall {
  correlationId: string
  batch: number
  index: number
  requestSeq: number
  simTimeS: number
  equipment: string
  request: ShcDispatchRequest
}

export type NextBatch = { calls: OpenCall[] } | { stopped: StopReason }

/** Run on until requests are open and nothing else can happen at this time, or until the run stops. */
export function nextBatch(sim: Simulation, batch: number, untilS: number | null): NextBatch {
  const { reason } = sim.runUntil(untilS === null ? {} : { time: untilS })
  if (reason !== 'waiting-for-decision') return { stopped: reason }
  const calls = sim.pendingExternalDecisions().map(({ message, requestSeq }, index): OpenCall => {
    const request = message.payload
    return { correlationId: message.correlationId, batch, index, requestSeq, simTimeS: message.t, equipment: request.shcId, request }
  })
  return { calls }
}

const engineOutcome = (o: CallOutcome): ExternalOutcome<typeof DECISION_POINT> => {
  if (o.kind === 'reply') return { reply: o.reply }
  if (o.kind === 'timeout') return { failure: 'timeout', message: `no reply within ${o.timeoutMs} ms` }
  return { failure: 'error', message: `${o.code}: ${o.detail}` }
}

/** Give one answer to the engine and let everything it sets off at this time happen, before the next one of the batch. Once the run has stopped, the rest of its batch is not applied. */
export function applyOutcome(sim: Simulation, call: OpenCall, outcome: CallOutcome, wallMs = 0): Consequence {
  const from = sim.eventLog().length
  // read right after the reply was applied: a carrier without drive times could have finished the job by the end of this step
  let held: string[] = []
  const stopListening = sim.subscribe(
    (e) => {
      if (e.type !== 'DecisionResolved' || e.payload.correlationId !== call.correlationId) return
      const shc = sim.query.shc(call.equipment)
      held = shc.jobId === null ? [] : [shc.jobId, ...(shc.twinJobId ? [shc.twinJobId] : [])]
    },
    { types: ['DecisionResolved'] },
  )
  sim.settleExternalDecision(call.correlationId, engineOutcome(outcome), wallMs)
  sim.runUntil({ time: sim.now })
  stopListening()

  const events = sim.eventLog().slice(from)
  const resolved = events.find((e): e is EventOf<'DecisionResolved'> => e.type === 'DecisionResolved' && e.payload.correlationId === call.correlationId)
  if (resolved?.payload.decisionPoint !== DECISION_POINT) return { appliedAtS: sim.now, answeredBy: 'nobody', choice: { jobId: null }, result: 'engine-stopped' }
  const { reply, handler } = resolved.payload
  const base = { appliedAtS: resolved.t, answeredBy: handler, choice: reply }
  if (sim.status === 'failed') return { ...base, result: 'engine-stopped' }
  if (reply.jobId === null) return { ...base, result: 'declined' }
  const stale = events.find((e): e is EventOf<'ShcDispatchStale'> => e.type === 'ShcDispatchStale' && e.payload.correlationId === call.correlationId)
  if (stale) {
    const again = events.find((e) => e.type === 'DecisionRequested' && e.causedBy === resolved.id && e.payload.decisionPoint === DECISION_POINT)
    return { ...base, result: 'stale', staleReason: stale.payload.reason, askedAgainAs: again?.type === 'DecisionRequested' ? again.payload.correlationId : null }
  }
  return held.length > 0 ? { ...base, result: 'assigned', jobIds: held } : { ...base, result: 'no-pad' }
}

/**
 * The run before its clock starts: a pre-filled yard is built box by box while the simulation is made. Those events are
 * many and large, and the engine has hashed them already, so they are kept as one hash.
 */
export interface StartRef {
  events: number
  hash: string
}

/** Call this on a new simulation, before it runs. */
export const startRef = (sim: Simulation): StartRef => ({ events: sim.eventLog().length, hash: sim.eventLogHash() })

/** One event as the saved file keeps it: `<time> <type> <hash of the whole event without measured wall time>`. */
export function eventRef(e: EngineEvent): string {
  return `${e.t} ${e.type} ${hashDigest(hashUpdate(HASH_SEED, diffableText(e)))}`
}
