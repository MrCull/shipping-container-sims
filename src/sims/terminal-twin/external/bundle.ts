/** The saved file of a run with outside decisions (#666): what it holds, and reading one back. Guide: `docs/external-dispatch.md`. */
import { ENGINE_VERSION, type RunSummary, type StopReason } from '../engine'
import type { ScenarioConfig } from '../scenario/types'
import type { StartRef } from './batches'
import { CONTRACT_VERSION, DECISION_POINT, DECISION_VERSION, FAILURE_CODES } from './contract'
import { schemaProblem, type Schema } from './jsonSchema'
import type { CallRecord, Diagnostics } from './recorder'

export const BUNDLE_FORMAT = 'terminal-twin-external-run'
export const BUNDLE_VERSION = 1

export interface Bundle {
  format: typeof BUNDLE_FORMAT
  formatVersion: typeof BUNDLE_VERSION
  engineVersion: string
  contract: { path: string; version: number; decisionPoint: string; decisionVersion: number; source: string }
  runId: string
  branchId: string
  seed: number
  config: ScenarioConfig
  untilS: number | null
  sweepOnly: boolean
  calls: CallRecord[]
  start: StartRef
  /** One line per event after those of `start` (`batches.ts#eventRef`). */
  events: string[]
  result: { stopReason: StopReason; summary: RunSummary }
  /** Wall time and arrival order. For a person to read: a replay never looks at them. */
  diagnostics: Diagnostics
}

/** A file that cannot be replayed at all, as opposed to one whose replay differs. */
export class BundleError extends Error {}

/** The summary without measured wall time, which no second run can repeat. */
export function comparableSummary(summary: RunSummary): RunSummary {
  return JSON.parse(JSON.stringify(summary, (k, v: unknown) => (k === 'wallLatencyMs' ? undefined : v))) as RunSummary
}

const text: Schema = { type: 'string', minLength: 1 }
const count: Schema = { type: 'integer', minimum: 0 }
const object = (properties: Record<string, Schema>, optional: string[] = []): Schema => ({ type: 'object', properties, required: Object.keys(properties).filter((k) => !optional.includes(k)) })

/** Only what a replay relies on. A changed request or consequence is not refused here: the replay names it. */
const SHAPE: Schema = object({
  contract: object({ version: { type: 'number' }, decisionPoint: text, decisionVersion: { type: 'number' }, source: text }),
  runId: text,
  branchId: text,
  seed: { type: 'number' },
  config: { type: 'object' },
  untilS: { type: ['number', 'null'] },
  sweepOnly: { type: 'boolean' },
  calls: { type: 'array', items: object({ correlationId: text, batch: count, index: count, requestSeq: count, simTimeS: { type: 'number' }, equipment: text, request: { type: 'object' }, outcome: object({ kind: { enum: ['reply', 'timeout', 'failure'] } }), consequence: { type: 'object' } }) },
  start: object({ events: count, hash: text }),
  events: { type: 'array', items: text },
  result: object({ stopReason: text, summary: { type: 'object' } }),
  diagnostics: object({ wallMs: { type: 'array', items: { type: 'number' } }, arrivals: { type: 'array', items: { type: 'object' } } }),
})
const OUTCOME: Record<string, Schema> = {
  reply: object({ reply: { ...object({ jobId: { type: ['string', 'null'], minLength: 1 }, twinCarry: { type: 'boolean' } }, ['twinCarry']), additionalProperties: false } }),
  timeout: object({ timeoutMs: { type: 'number' } }),
  failure: object({ code: { enum: [...FAILURE_CODES] }, detail: { type: 'string' } }),
}

/** Reads the text of a bundle. Throws a `BundleError` for anything that is not one this engine can replay. */
export function parseBundle(json: string): Bundle {
  let value: unknown
  try {
    value = JSON.parse(json)
  } catch {
    throw new BundleError('This file is not JSON')
  }
  const b = value as Partial<Bundle> | null
  if (b?.format !== BUNDLE_FORMAT) throw new BundleError('This file is not a recording of tt:external')
  if (b.formatVersion !== BUNDLE_VERSION) throw new BundleError(`This recording has file version ${JSON.stringify(b.formatVersion)}; this program reads version ${BUNDLE_VERSION}`)
  if (b.engineVersion !== ENGINE_VERSION) throw new BundleError(`This recording was made with engine ${JSON.stringify(b.engineVersion)}; this is engine ${ENGINE_VERSION}. Replay it with the version it was made with, or record it again`)
  const problem = schemaProblem(SHAPE, value)
  if (problem) throw new BundleError(`This recording is damaged: ${problem}`)
  const bundle = value as Bundle
  const { version, decisionPoint, decisionVersion } = bundle.contract
  if (version !== CONTRACT_VERSION || decisionPoint !== DECISION_POINT || decisionVersion !== DECISION_VERSION)
    throw new BundleError(`This recording uses contract ${decisionPoint} ${version}/${decisionVersion}; this program knows ${DECISION_POINT} ${CONTRACT_VERSION}/${DECISION_VERSION}`)
  for (const [i, c] of bundle.calls.entries()) {
    const bad = schemaProblem(OUTCOME[c.outcome.kind], c.outcome)
    if (bad) throw new BundleError(`This recording is damaged: call ${i + 1} (${c.correlationId}), outcome ${bad}`)
  }
  return bundle
}
