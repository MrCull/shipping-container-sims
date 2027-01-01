/**
 * Two event logs side by side (#660). Two comparisons that are kept apart:
 *
 * - **events**: `engine/runDiff.ts#diffEventLogs` as it is, so the first raw difference is that of `tt:diff`.
 * - **decisions**: do both runs choose the same jobs, pads and slots? It goes through both logs in the order of the events and stops
 *   at the first thing that is not the same in both, as nothing behind it is known to be comparable. A different answer to the
 *   same request is the finding; anything else is the boundary of what can be said. It never looks for a match further on.
 *
 * The result holds clipped texts only, so that it stays small whatever is in the files.
 */
import { diffEventLogs, jsonDifferences, type DecisionPointId, type EngineEvent, type EventOf } from '../engine'
import { sameJson } from './eventLogFile'

/** Events of context on either side of the first raw difference. */
export const CONTEXT_EVENTS = 3
export const MAX_PATHS = 12
const MAX_TEXT = 400

const clip = (text: string): string => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text)

export interface EventLine {
  seq: number
  t: number
  type: string
  /** The payload as JSON, clipped. */
  text: string
}
const lineOf = (e: EngineEvent): EventLine => ({ seq: e.seq, t: e.t, type: clip(e.type), text: clip(JSON.stringify(e.payload)) })

export interface PathList {
  shown: string[]
  more: number
}
const pathList = (paths: string[]): PathList => ({ shown: paths.slice(0, MAX_PATHS).map(clip), more: Math.max(0, paths.length - MAX_PATHS) })

export interface RawDifference {
  /** Identical events before it. */
  common: number
  /** Null in the log that has ended: it is the start of the other one. */
  a: EventLine | null
  b: EventLine | null
  /** Empty with two events: only the order of the keys differs. */
  paths: PathList
  before: EventLine[]
  afterA: EventLine[]
  afterB: EventLine[]
}

function rawDifference(a: readonly EngineEvent[], b: readonly EngineEvent[]): RawDifference | null {
  const d = diffEventLogs(a, b, { context: CONTEXT_EVENTS })
  if (!d.diverged) return null
  return {
    common: d.commonEvents,
    a: d.a && lineOf(d.a),
    b: d.b && lineOf(d.b),
    paths: pathList(d.a && d.b ? d.differences : []),
    before: d.before.map(lineOf),
    afterA: d.afterA.map(lineOf),
    afterB: d.afterB.map(lineOf),
  }
}

/** What an answer chooses, for the points that are known here. */
export type Choice =
  /** `twin`: the second box on offer with the job, taken along or left; null when there is none on offer. */
  | { kind: 'job'; jobId: string | null; containerId: string | null; twin: { containerId: string; taken: boolean } | null }
  | { kind: 'pad'; padId: string | null }
  | { kind: 'slot'; slotId: string | null }

type Resolved = EventOf<'DecisionResolved'>['payload']

function choiceOf(p: Resolved): Choice | null {
  switch (p.decisionPoint) {
    case 'shcDispatch': {
      const { jobId, twinCarry } = p.reply
      const job = p.request.jobs.find((j) => j.jobId === jobId)
      // as the engine reads it: an offered second box is taken unless the reply says no
      return { kind: 'job', jobId, containerId: job?.containerId ?? null, twin: job?.twin ? { containerId: job.twin.containerId, taken: twinCarry !== false } : null }
    }
    case 'wtpPadSelection':
      return { kind: 'pad', padId: p.reply.wtpPadId }
    case 'yardAllocation':
      return { kind: 'slot', slotId: p.reply.slotId }
    default:
      return null
  }
}

/** Which machine or box the decision was about; empty for the points that are not known here. */
function subjectOf(p: Resolved): string {
  if (p.decisionPoint === 'shcDispatch') return p.request.shcId
  if (p.decisionPoint === 'wtpPadSelection' || p.decisionPoint === 'yardAllocation') return p.request.containerId
  return ''
}

/** Why nothing can be said from here on. */
export type Boundary =
  /** An event is missing in `seq`, or the log does not begin at the start. */
  | 'gap'
  /** One log has no more events. */
  | 'ended'
  /** Another event, or the same one with other data: the runs themselves differ. */
  | 'event'
  /** The same event at another time. */
  | 'time'
  /** The same question with other data. */
  | 'input'
  /** An answer or failure that belongs to another request in the other log. */
  | 'ambiguous'
  /** Another answer at a decision point whose answers are not known here. */
  | 'unsupported'

/** Differences that leave the choice as it is. */
export type Aside = 'handler' | 'outcome' | 'reply' | 'ids' | 'wall' | 'order' | 'failure'

export interface Match {
  a: EventLine
  b: EventLine
}

export interface DecisionMatch {
  point: DecisionPointId
  subject: string
  /** When it was answered, in both. */
  t: number
  seqA: number
  seqB: number
  choice: Choice | null
}

export interface FailedDecision {
  side: 'a' | 'b'
  point: string
  failure: string
  t: number
}

export type DecisionFinding = {
  /** Answers compared that choose a job, pad or slot. */
  compared: number
  /** Answers at other decision points, all the same. */
  others: number
  /** Requests that were the same in both, still without an answer where the comparison ended. */
  open: number
  asides: Aside[]
  /** The first few that failed in one log or both, before the comparison ended. */
  failures: FailedDecision[]
  moreFailures: number
  lastEvent: Match | null
  lastDecision: DecisionMatch | null
} & (
  | { kind: 'different'; point: DecisionPointId; subject: string; t: number; seqA: number; seqB: number; choiceA: Choice; choiceB: Choice; handlerA: string; handlerB: string }
  | { kind: 'boundary'; why: Boundary; a: EventLine | null; b: EventLine | null; paths: PathList }
  /** To the end of both. `insufficient`: without a single job, pad or slot chosen. */
  | { kind: 'same' | 'insufficient' }
)

const MAX_FAILURES = 5

/** The same data written in another order of keys, in the parts that are compared. */
function reordered(x: EngineEvent, y: EngineEvent): boolean {
  const moved = (a: unknown, b: unknown): boolean => sameJson(a, b) && JSON.stringify(a) !== JSON.stringify(b)
  const parts = (e: EngineEvent): unknown[] =>
    e.type === 'DecisionResolved' ? [e.subjects, e.payload.request, e.payload.reply] : e.type === 'DecisionRequested' ? [e.subjects, e.payload.request] : [e.subjects, e.payload]
  const other = parts(y)
  return parts(x).some((part, i) => moved(part, other[i]))
}

export function compareDecisions(a: readonly EngineEvent[], b: readonly EngineEvent[]): DecisionFinding {
  const asides = new Set<Aside>()
  const failures: FailedDecision[] = []
  /** Requests that were the same in both and wait for an answer: the correlation ID in A, and the one in B. */
  const pairs = new Map<string, string>()
  const openInB = new Set<string>()
  let [failed, compared, others, i, j] = [0, 0, 0, 0, 0]
  let lastEvent: [EngineEvent, EngineEvent] | null = null
  let lastDecision: DecisionMatch | null = null

  const summary = () => ({
    compared,
    others,
    open: pairs.size,
    asides: [...asides],
    failures,
    moreFailures: failed - failures.length,
    lastEvent: lastEvent && { a: lineOf(lastEvent[0]), b: lineOf(lastEvent[1]) },
    lastDecision,
  })
  const stop = (why: Boundary, paths: string[] = []): DecisionFinding => ({
    ...summary(), kind: 'boundary', why, a: a[i] ? lineOf(a[i]) : null, b: b[j] ? lineOf(b[j]) : null, paths: pathList(paths),
  })
  const noteFailure = (side: 'a' | 'b', e: EventOf<'DecisionFailed'>): void => {
    failed++
    asides.add('failure')
    if (failures.length < MAX_FAILURES) failures.push({ side, point: clip(e.payload.decisionPoint), failure: e.payload.failure, t: e.t })
  }

  for (;;) {
    const x = a[i]
    const y = b[j]
    if (!x && !y) return { ...summary(), kind: compared > 0 ? 'same' : 'insufficient' }
    if ((x && x.seq !== i) || (y && y.seq !== j)) return stop('gap')

    // A handler that failed in one run only: the fallback's answer, which comes next, is the answer to the same request.
    if (x?.type === 'DecisionFailed' && y?.type !== 'DecisionFailed') {
      if (!pairs.has(x.payload.correlationId)) return stop('ambiguous')
      noteFailure('a', x)
      i++
      continue
    }
    if (y?.type === 'DecisionFailed' && x?.type !== 'DecisionFailed') {
      if (!openInB.has(y.payload.correlationId)) return stop('ambiguous')
      noteFailure('b', y)
      j++
      continue
    }
    if (!x || !y) return stop('ended')
    if (x.type !== y.type) return stop('event', ['type'])
    if (x.t !== y.t) return stop('time', ['t'])

    if (x.type === 'DecisionRequested' && y.type === 'DecisionRequested') {
      const paths = [
        ...(['decisionPoint', 'version', 'preRun', 'request'] as const).flatMap((k) => jsonDifferences(x.payload[k], y.payload[k], `payload.${k}`)),
        ...jsonDifferences(x.subjects, y.subjects, 'subjects'),
      ]
      if (paths.length > 0) return stop('input', paths)
      pairs.set(x.payload.correlationId, y.payload.correlationId)
      openInB.add(y.payload.correlationId)
    } else if (x.type === 'DecisionFailed' && y.type === 'DecisionFailed') {
      if (pairs.get(x.payload.correlationId) !== y.payload.correlationId) return stop('ambiguous', ['payload.correlationId'])
      noteFailure('a', x)
      noteFailure('b', y)
    } else if (x.type === 'DecisionResolved' && y.type === 'DecisionResolved') {
      const [p, q] = [x.payload, y.payload]
      if (pairs.get(p.correlationId) !== q.correlationId) return stop('ambiguous', ['payload.correlationId'])
      pairs.delete(p.correlationId)
      openInB.delete(q.correlationId)
      const [choiceA, choiceB] = [choiceOf(p), choiceOf(q)]
      const at = { point: p.decisionPoint, subject: clip(subjectOf(p)), t: x.t, seqA: x.seq, seqB: y.seq }
      if (choiceA && choiceB) {
        compared++
        if (!sameJson(choiceA, choiceB)) return { ...summary(), kind: 'different', ...at, choiceA, choiceB, handlerA: clip(p.handler), handlerB: clip(q.handler) }
        if (!sameJson(p.reply, q.reply)) asides.add('reply')
      } else {
        if (!sameJson(p.reply, q.reply)) return stop('unsupported', jsonDifferences(p.reply, q.reply, 'payload.reply'))
        others++
      }
      if (!sameJson(x.subjects, y.subjects)) return stop('event', jsonDifferences(x.subjects, y.subjects, 'subjects'))
      lastDecision = { ...at, choice: choiceA }
      if (p.handler !== q.handler) asides.add('handler')
      if (p.outcome !== q.outcome) asides.add('outcome')
      if (p.wallLatencyMs !== q.wallLatencyMs) asides.add('wall')
    } else {
      const paths = [...jsonDifferences(x.payload, y.payload, 'payload'), ...jsonDifferences(x.subjects, y.subjects, 'subjects')]
      if (paths.length > 0) return stop('event', paths)
    }
    const idsDiffer = x.id !== y.id || x.causedBy !== y.causedBy || x.seq !== y.seq || ('correlationId' in x.payload && 'correlationId' in y.payload && x.payload.correlationId !== y.payload.correlationId)
    if (idsDiffer) asides.add('ids')
    if (reordered(x, y)) asides.add('order')
    lastEvent = [x, y]
    i++
    j++
  }
}

export interface LogSummary {
  events: number
  /** From `ScenarioStarted`, as far as the log has it. */
  scenario: string | null
  seed: number | null
}

export interface LogComparison {
  a: LogSummary
  b: LogSummary
  raw: RawDifference | null
  decisions: DecisionFinding
}

function summaryOf(log: readonly EngineEvent[]): LogSummary {
  const start = log.find((e) => e.type === 'ScenarioStarted')?.payload as { scenario?: unknown; seed?: unknown } | undefined
  return {
    events: log.length,
    scenario: typeof start?.scenario === 'string' ? clip(start.scenario) : null,
    seed: typeof start?.seed === 'number' ? start.seed : null,
  }
}

export const compareLogs = (a: readonly EngineEvent[], b: readonly EngineEvent[]): LogComparison => ({
  a: summaryOf(a),
  b: summaryOf(b),
  raw: rawDifference(a, b),
  decisions: compareDecisions(a, b),
})
