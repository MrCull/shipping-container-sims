/**
 * Makes a recorded run again with the recorded answers (#666): no transport, no clock, no network. It stops at the first
 * thing that is not as it was recorded, and never skips or fills in an entry.
 */
import { jsonDifferences, summarizeRun, type Simulation } from '../engine'
import { applyOutcome, eventRef, nextBatch, startRef, type OpenCall } from './batches'
import { BundleError, comparableSummary, type Bundle } from './bundle'
import { choiceProblem, DECISION_POINT } from './contract'
import { externalConfig, externalSimulation, type CallRecord } from './recorder'

export interface Divergence {
  /**
   * `request`: the engine asked something else than was recorded. `missing-entry`: it asked more than was recorded.
   * `unused-entry`: the run ended with answers left. `outcome`: the recorded answer does not fit its own request.
   * `consequence`: the engine made something else of the same answer. `start`, `event`, `summary`: the run itself differs.
   */
  kind: 'start' | 'request' | 'missing-entry' | 'unused-entry' | 'outcome' | 'consequence' | 'event' | 'summary'
  simTimeS: number
  /** Dotted path of the first field that differs. */
  field: string
  recorded: unknown
  replayed: unknown
  /** 1-based entry of `calls`, for a divergence at a call. */
  entry?: number
  correlationId?: string
  equipment?: string
  /** Place in the event log, for `event`. */
  seq?: number
}

export interface ReplayResult {
  sim: Simulation
  divergence: Divergence | null
  /** Calls answered, and events compared, up to the end or the divergence. */
  calls: CallRecord[]
  events: number
}

export function valueAt(value: unknown, path: string): unknown {
  if (path === '(root)') return value
  return path.split('.').reduce<unknown>((at, key) => (typeof at === 'object' && at !== null ? (at as Record<string, unknown>)[key] : undefined), value)
}

/** First field at which two JSON values differ, whatever the order of their keys; a missing field is not a null. */
export function firstDifference(recorded: unknown, replayed: unknown): Pick<Divergence, 'field' | 'recorded' | 'replayed'> | null {
  const field = jsonDifferences(recorded, replayed)[0]
  return field === undefined ? null : { field, recorded: valueAt(recorded, field), replayed: valueAt(replayed, field) }
}

/** The fields of a call that say what was asked, when and in which place. */
const question = ({ correlationId, batch, index, requestSeq, simTimeS, equipment, request }: OpenCall): OpenCall => ({ correlationId, batch, index, requestSeq, simTimeS, equipment, request })

export function replayBundle(bundle: Bundle): ReplayResult {
  let sim: Simulation
  try {
    sim = externalSimulation(externalConfig(bundle.config).config, bundle.seed, bundle.sweepOnly)
  } catch (err) {
    throw new BundleError(`The scenario in this recording cannot be run: ${(err as Error).message}`)
  }
  const calls: CallRecord[] = []
  let events = 0
  const start = startRef(sim)
  const done = (divergence: Divergence | null): ReplayResult => ({ sim, divergence, calls, events })

  function eventDivergence(): Divergence | null {
    const log = sim.eventLog()
    for (; start.events + events < log.length; events++) {
      const e = log[start.events + events]
      const replayed = eventRef(e)
      const recorded = bundle.events[events]
      if (recorded === replayed) continue
      // a question that changed is told as such, field by field: its hash says no more than that it did
      if (e.type === 'DecisionRequested' && e.payload.decisionPoint === DECISION_POINT) {
        const { correlationId, request } = e.payload
        const named = bundle.calls.findIndex((c) => c.correlationId === correlationId)
        const at = named < 0 ? calls.length : named
        const entry = bundle.calls[at]
        const asked = entry && firstDifference({ correlationId: entry.correlationId, simTimeS: entry.simTimeS, request: entry.request }, { correlationId, simTimeS: e.t, request })
        if (asked) return { kind: 'request', simTimeS: e.t, entry: at + 1, correlationId, equipment: request.shcId, ...asked }
      }
      return { kind: 'event', simTimeS: e.t, seq: e.seq, field: `events.${events}`, recorded, replayed, equipment: e.subjects.equipment?.[0] }
    }
    return null
  }

  const atStart = firstDifference({ start: bundle.start }, { start })
  if (atStart) return done({ kind: 'start', simTimeS: sim.now, ...atStart })

  for (let batch = 0; ; batch++) {
    const next = nextBatch(sim, batch, bundle.untilS)
    const before = eventDivergence()
    if (before) return done(before)
    if ('stopped' in next) {
      const left = bundle.calls[calls.length]
      const at = { simTimeS: sim.now }
      if (left) return done({ ...at, kind: 'unused-entry', entry: calls.length + 1, correlationId: left.correlationId, equipment: left.equipment, field: '(whole entry)', recorded: left.correlationId, replayed: undefined })
      if (bundle.events.length > events) return done({ ...at, kind: 'event', seq: start.events + events, field: `events.${events}`, recorded: bundle.events[events], replayed: undefined })
      const summary = firstDifference(bundle.result, { stopReason: next.stopped, summary: comparableSummary(summarizeRun(sim)) })
      return done(summary && { ...at, kind: 'summary', ...summary })
    }
    for (const call of next.calls) {
      const at = { simTimeS: call.simTimeS, entry: calls.length + 1, correlationId: call.correlationId, equipment: call.equipment }
      const entry = bundle.calls[calls.length]
      if (!entry) return done({ ...at, kind: 'missing-entry', field: '(whole entry)', recorded: undefined, replayed: call.correlationId })
      const asked = firstDifference(question(entry), call)
      if (asked) return done({ ...at, kind: 'request', ...asked })
      const unfit = entry.outcome.kind === 'reply' ? choiceProblem(entry.outcome.reply, call.request) : null
      if (unfit) return done({ ...at, kind: 'outcome', field: 'outcome.reply', recorded: entry.outcome, replayed: unfit.detail })
      const consequence = applyOutcome(sim, call, entry.outcome)
      const made = firstDifference({ consequence: entry.consequence }, { consequence })
      if (made) return done({ ...at, kind: 'consequence', ...made })
      calls.push({ ...entry })
      const after = eventDivergence()
      if (after) return done(after.kind === 'event' ? { ...at, ...after } : after)
      if (sim.status !== 'ready') break // as the recorder does: the rest of this batch was never applied
    }
  }
}

/** `recorded` is arm A, `replayed` arm B. */
export interface ArmDifference extends Pick<Divergence, 'field' | 'recorded' | 'replayed' | 'entry' | 'correlationId'> {
  kind: 'call' | 'summary'
}

/** What two arms disagree on first: requests in order, choices, then the operational result. Run and branch names are left out. */
export function compareBundles(a: Bundle, b: Bundle): ArmDifference | null {
  for (let i = 0; i < Math.max(a.calls.length, b.calls.length); i++) {
    const [x, y] = [a.calls[i], b.calls[i]]
    const view = (c: CallRecord | undefined) => c && { ...question(c), consequence: c.consequence }
    const d = firstDifference(view(x), view(y))
    if (d) return { kind: 'call', entry: i + 1, correlationId: (x ?? y).correlationId, ...d }
  }
  const d = firstDifference(a.result, b.result)
  return d && { kind: 'summary', ...d }
}
