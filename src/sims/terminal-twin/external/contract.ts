/**
 * The contract of `POST /v1/shc-dispatch` (#666): what is sent, what may come back, and what makes an answer unusable.
 * Messages are plain JSON; the published schemas in `schema/` are what is checked here. Guide: `docs/external-dispatch.md`.
 */
import { DECISION_CONTRACT_VERSIONS, type ShcDispatchReply, type ShcDispatchRequest } from '../engine'
import { schemaProblem, type Schema } from './jsonSchema'
import replySchema from './schema/shc-dispatch.reply.v1.schema.json'
import requestSchema from './schema/shc-dispatch.request.v1.schema.json'

export const DISPATCH_PATH = '/v1/shc-dispatch'
export const CONTRACT_VERSION = 1
export const DECISION_POINT = 'shcDispatch'
export const DECISION_VERSION = DECISION_CONTRACT_VERSIONS.shcDispatch

/** Names one question for good: the same three always carry the same body. */
export interface RequestIdentity {
  runId: string
  branchId: string
  correlationId: string
}

export interface RequestEnvelope extends RequestIdentity {
  schemaVersion: typeof CONTRACT_VERSION
  decisionPoint: typeof DECISION_POINT
  decisionVersion: number
  simTimeS: number
  order: { batch: number; index: number; requestSeq: number }
  request: ShcDispatchRequest
}

export interface ReplyEnvelope extends RequestIdentity {
  schemaVersion: typeof CONTRACT_VERSION
  reply: ShcDispatchReply
}

/** An HTTP answer, or what stands in for one. */
export interface RawReply {
  status: number
  contentType: string | null
  body: string
}

export const FAILURE_CODES = [
  'connection-failed', 'body-too-large', 'http-status', 'content-type', 'malformed-json', 'unsupported-schema', 'invalid-reply',
  'identity-mismatch', 'job-not-offered', 'twin-not-offered', 'twin-on-decline',
] as const
export type FailureCode = (typeof FAILURE_CODES)[number]

/** Why an answer cannot be used. `detail` names fields and statuses, never an address, a header or what the service wrote. */
export interface ReplyFailure {
  code: FailureCode
  detail: string
}

const failure = (code: FailureCode, detail: string): { failure: ReplyFailure } => ({ failure: { code, detail } })

export const requestProblem = (envelope: unknown): string | null => schemaProblem(requestSchema as Schema, envelope)

/** What the schema cannot say: the job must be on offer, and a pair only where one is. */
export function choiceProblem(reply: ShcDispatchReply, request: ShcDispatchRequest): ReplyFailure | null {
  if (reply.jobId === null) return reply.twinCarry === undefined ? null : { code: 'twin-on-decline', detail: '$.reply.twinCarry: a decline takes no twin flag' }
  const job = request.jobs.find((j) => j.jobId === reply.jobId)
  if (!job) return { code: 'job-not-offered', detail: '$.reply.jobId: is not one of the jobs on offer' }
  if (reply.twinCarry === true && !job.twin) return { code: 'twin-not-offered', detail: '$.reply.twinCarry: this job is offered without a second box' }
  return null
}

const isJson = (contentType: string | null): boolean => /^application\/json\s*(;|$)/i.test(contentType ?? '')

/** The decision in an answer to `sent`, or why it cannot be used. */
export function readReply(raw: RawReply, sent: RequestEnvelope): { reply: ShcDispatchReply } | { failure: ReplyFailure } {
  if (raw.status !== 200) return failure('http-status', `HTTP ${raw.status} instead of 200`)
  if (!isJson(raw.contentType)) return failure('content-type', 'the answer is not application/json')
  let body: unknown
  try {
    body = JSON.parse(raw.body)
  } catch {
    return failure('malformed-json', 'the answer is not JSON')
  }
  const version = (body as { schemaVersion?: unknown } | null)?.schemaVersion
  if (typeof version === 'number' && version !== CONTRACT_VERSION) return failure('unsupported-schema', `$.schemaVersion: must be ${CONTRACT_VERSION}`)
  const problem = schemaProblem(replySchema as Schema, body)
  if (problem) return failure('invalid-reply', problem)
  const envelope = body as ReplyEnvelope
  for (const key of ['runId', 'branchId', 'correlationId'] as const) if (envelope[key] !== sent[key]) return failure('identity-mismatch', `$.${key}: is not that of the request`)
  const { jobId, twinCarry } = envelope.reply
  // rebuilt field by field: the event log keeps its text, which must not depend on the order the service wrote them in
  const reply: ShcDispatchReply = { jobId, ...(twinCarry === undefined ? {} : { twinCarry }) }
  const bad = choiceProblem(reply, sent.request)
  return bad ? { failure: bad } : { reply }
}

export const replyEnvelope = ({ runId, branchId, correlationId }: RequestIdentity, reply: ShcDispatchReply): ReplyEnvelope => ({ schemaVersion: CONTRACT_VERSION, runId, branchId, correlationId, reply })
