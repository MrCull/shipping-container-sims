/**
 * Reads an event-log export (`engine/export.ts#eventLogJson`) from a file of the user (#660): size first, then the text, then every
 * event. A file that is not such an export is refused as a whole, with the first thing that is wrong.
 */
import type { EngineEvent } from '../engine'

/** Checked before the file is read. */
export const MAX_LOG_BYTES = 10 * 1024 * 1024
/** Objects and arrays inside each other, the array of events included. An export has about ten. */
export const MAX_LOG_DEPTH = 64

export type LogFault =
  | 'size' | 'read' | 'json' | 'notArray' | 'depth'
  /** An entry of the list is not an object. */
  | 'notObject'
  /** A part of the event itself is missing or of the wrong type (`field`). */
  | 'field'
  /** `seq` does not go up, or the time goes back. */
  | 'seqOrder' | 'timeOrder'
  /** A correlation ID asked twice, or answered without a request. */
  | 'askedTwice' | 'notAsked'
  /** A failure or answer that does not fit its request (`field`). */
  | 'unlike'

export class LogFileError extends Error {
  constructor(
    readonly fault: LogFault,
    /** 1-based place in the array. */
    readonly event: number | null = null,
    readonly field: string | null = null,
  ) {
    super([fault, event === null ? '' : `event ${event}`, field ?? ''].filter(Boolean).join(', '))
  }
}

export interface LogRefusal {
  /** Which file; null when the comparison itself broke down. */
  side: 'a' | 'b' | null
  fault: LogFault | 'failed'
  event: number | null
  field: string | null
}

export const refusalOf = (side: 'a' | 'b' | null, err: unknown): LogRefusal =>
  err instanceof LogFileError
    ? { side, fault: err.fault, event: err.event, field: err.field === null ? null : err.field.slice(0, 120) }
    : { side: null, fault: 'failed', event: null, field: (err instanceof Error && err.message.slice(0, 120)) || 'worker error' }

export interface LogFile {
  name: string
  size: number
  text(): Promise<string>
}

type Json = Record<string, unknown>
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const isText = (v: unknown): v is string => typeof v === 'string' && v !== ''
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isCount = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0
const isIdOrNull = (v: unknown): boolean => v === null || isText(v)
const isOptional = (v: unknown, is: (v: unknown) => boolean): boolean => v === undefined || is(v)

function deeperThan(value: unknown, levels: number): boolean {
  if (typeof value !== 'object' || value === null) return false
  if (levels === 0) return true
  return Object.values(value).some((v) => deeperThan(v, levels - 1))
}

/** `Object.hasOwn`: a key in a file may be called `constructor`. */
export const has = (o: object, key: string): boolean => Object.prototype.hasOwnProperty.call(o, key)

/** JSON values by key and value, whatever the order of the keys. The order in an array counts, and a missing key is not a null. */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((k) => has(b, k) && sameJson((a as Json)[k], (b as Json)[k]))
}

const SUBJECTS = ['containers', 'equipment', 'vessels', 'jobs']

/** The first field of the envelope that is not right. */
function envelopeFault(e: Json): string | null {
  if (!Number.isSafeInteger(e.id)) return 'id'
  if (!isCount(e.seq)) return 'seq'
  if (!isNumber(e.t)) return 't'
  if (!isText(e.type)) return 'type'
  if (e.causedBy !== null && !Number.isSafeInteger(e.causedBy)) return 'causedBy'
  if (!isObject(e.subjects)) return 'subjects'
  const { subjects } = e
  const bad = SUBJECTS.find((k) => !isOptional(subjects[k], (v) => Array.isArray(v) && v.every(isText)))
  if (bad) return `subjects.${bad}`
  return isObject(e.payload) ? null : 'payload'
}

/** What the comparison reads from a request and a reply of the points it knows; the rest it only compares whole. */
const REQUEST_FAULT: Record<string, (r: Json) => string | null> = {
  shcDispatch: (r) => {
    if (!isText(r.shcId)) return 'shcId'
    const ok = Array.isArray(r.jobs) && r.jobs.every((j) => isObject(j) && isText(j.jobId) && isText(j.containerId) && isOptional(j.twin, (t) => isObject(t) && isText(t.containerId)))
    return ok ? null : 'jobs'
  },
  wtpPadSelection: (r) => (!isText(r.jobId) ? 'jobId' : isText(r.containerId) ? null : 'containerId'),
  yardAllocation: (r) => (isText(r.containerId) ? null : 'containerId'),
}
const REPLY_FAULT: Record<string, (r: Json) => string | null> = {
  shcDispatch: (r) => (!isIdOrNull(r.jobId) ? 'jobId' : isOptional(r.twinCarry, (v) => typeof v === 'boolean') ? null : 'twinCarry'),
  wtpPadSelection: (r) => (isIdOrNull(r.wtpPadId) ? null : 'wtpPadId'),
  yardAllocation: (r) => (isIdOrNull(r.slotId) ? null : 'slotId'),
}

const rule = <T>(rules: Record<string, T>, point: string): T | undefined => (has(rules, point) ? rules[point] : undefined)

function decisionFault(type: string, p: Json): string | null {
  if (!isText(p.correlationId)) return 'correlationId'
  if (!isText(p.decisionPoint)) return 'decisionPoint'
  if (!isOptional(p.preRun, (v) => v === true)) return 'preRun'
  if (type === 'DecisionFailed') return p.failure !== 'timeout' && p.failure !== 'error' ? 'failure' : typeof p.message !== 'string' ? 'message' : isText(p.fallback) ? null : 'fallback'
  if (!isCount(p.version)) return 'version'
  if (!isObject(p.request)) return 'request'
  const request = rule(REQUEST_FAULT, p.decisionPoint)?.(p.request)
  if (request) return `request.${request}`
  if (type === 'DecisionRequested') return null
  if (p.outcome !== 'ok' && p.outcome !== 'fallback') return 'outcome'
  if (!isText(p.handler)) return 'handler'
  if (!isOptional(p.wallLatencyMs, isNumber)) return 'wallLatencyMs'
  if (!isObject(p.reply)) return 'reply'
  const reply = rule(REPLY_FAULT, p.decisionPoint)?.(p.reply)
  return reply ? `reply.${reply}` : null
}

/** Throws a `LogFileError` at the first event that cannot be from an export. A gap in `seq` is let through: the comparison stops at it. */
export function checkEvents(list: unknown[]): EngineEvent[] {
  const asked = new Map<string, { request: Json; fallback?: unknown; state: 'open' | 'failed' | 'answered' }>()
  let before: Json | null = null
  list.forEach((e, i) => {
    const fail = (fault: LogFault, field: string | null = null): never => {
      throw new LogFileError(fault, i + 1, field)
    }
    if (deeperThan(e, MAX_LOG_DEPTH - 1)) fail('depth')
    if (!isObject(e)) return fail('notObject')
    const bad = envelopeFault(e)
    if (bad) fail('field', bad)
    if (before && (e.seq as number) <= (before.seq as number)) fail('seqOrder')
    if (before && (e.t as number) < (before.t as number)) fail('timeOrder')
    before = e
    const type = e.type as string
    if (type !== 'DecisionRequested' && type !== 'DecisionFailed' && type !== 'DecisionResolved') return
    const p = e.payload as Json
    const badDecision = decisionFault(type, p)
    if (badDecision) fail('field', `payload.${badDecision}`)
    const id = p.correlationId as string
    const own = asked.get(id)
    if (type === 'DecisionRequested') {
      if (own) fail('askedTwice', id)
      asked.set(id, { request: p, state: 'open' })
      return
    }
    if (!own || own.state === 'answered' || (own.state === 'failed' && type === 'DecisionFailed')) return fail('notAsked', id)
    for (const k of type === 'DecisionFailed' ? ['decisionPoint', 'preRun'] : ['decisionPoint', 'preRun', 'version', 'request']) if (!sameJson(p[k], own.request[k])) fail('unlike', k)
    if (type === 'DecisionResolved' && (p.outcome === 'fallback') !== (own.state === 'failed')) fail('unlike', 'outcome')
    if (own.state === 'failed' && p.handler !== own.fallback) fail('unlike', 'handler')
    if (type === 'DecisionFailed') own.fallback = p.fallback
    own.state = type === 'DecisionFailed' ? 'failed' : 'answered'
  })
  return list as EngineEvent[]
}

export function parseLog(text: string): EngineEvent[] {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    throw new LogFileError('json')
  }
  if (!Array.isArray(json)) throw new LogFileError('notArray')
  return checkEvents(json)
}

export async function readLog(file: LogFile): Promise<EngineEvent[]> {
  if (file.size > MAX_LOG_BYTES) throw new LogFileError('size')
  let text: string
  try {
    text = await file.text()
  } catch {
    throw new LogFileError('read')
  }
  return parseLog(text)
}
