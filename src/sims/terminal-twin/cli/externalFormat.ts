/** What `tt:external` prints. */
import { ENGINE_VERSION, type RunSummary } from '../engine'
import type { Bundle } from '../external/bundle'
import type { CallRecord, Diagnostics } from '../external/recorder'
import type { Divergence } from '../external/replay'
import { formatSimTime } from './runCli'

const show = (v: unknown): string => {
  const text = v === undefined ? '(nothing)' : JSON.stringify(v)
  return text.length > 200 ? `${text.slice(0, 200)}…` : text
}
const tally = (keys: string[]): string => {
  const counts = new Map<string, number>()
  for (const k of keys) counts.set(k, (counts.get(k) ?? 0) + 1)
  return [...counts].map(([k, n]) => `${n} ${k}`).join(', ') || 'none'
}
const row = (label: string, text: string): string => `${`${label}:`.padEnd(18)}${text}`

const choiceText = ({ consequence: c }: CallRecord): string => {
  if (c.result === 'declined') return 'declined, parks'
  const choice = `${c.choice.jobId}${c.choice.twinCarry === undefined ? '' : ` (twinCarry ${c.choice.twinCarry})`}`
  if (c.result === 'assigned') return `takes ${c.jobIds?.join(' and ')}`
  if (c.result === 'no-pad') return `${choice}, but no pad or waiting spot is free`
  return `${choice} is stale (${c.staleReason}), ${c.askedAgainAs ? `asks again as ${c.askedAgainAs}` : 'waits'}`
}
const outcomeText = ({ outcome: o, consequence }: CallRecord): string =>
  o.kind === 'reply' ? '' : `  [${o.kind === 'timeout' ? `no reply within ${o.timeoutMs} ms` : `${o.code}: ${o.detail}`}; ${consequence.answeredBy}]`

/** `max`: lines of assignments to print; the rest is counted. */
export function formatCalls(calls: CallRecord[], max: number): string[] {
  const lines = calls.slice(0, max).map((c) => `  ${formatSimTime(c.simTimeS)}  ${c.correlationId.padEnd(16)} ${c.equipment.padEnd(7)} ${choiceText(c)}${outcomeText(c)}`)
  if (calls.length > max) lines.push(`  … and ${calls.length - max} more (--all prints every one)`)
  return ['Assignments:', ...lines]
}

export function formatRun(calls: CallRecord[], summary: RunSummary, stopReason: string): string[] {
  const shcs = Object.values(summary.kpis.horizontal?.shcs ?? {})
  const metres = (pick: (k: (typeof shcs)[number]) => number) => Math.round(shcs.reduce((sum, k) => sum + pick(k), 0))
  const failed = calls.filter((c) => c.outcome.kind !== 'reply')
  const { invariants: inv, firstError } = summary
  return [
    row('Run', `${summary.scenario}, seed ${summary.seed}, engine ${ENGINE_VERSION}, hash ${summary.eventLogHash}`),
    row('Stopped', `${stopReason}${summary.endReason ? ` (${summary.endReason})` : ''} at ${formatSimTime(summary.kpis.simTimeS)}`),
    row('Completed', `${summary.kpis.movesCompleted} moves, ${summary.kpis.vesselsCompleted} ships, ${summary.kpis.horizontal?.boxesToWtp ?? 0} boxes to pads`),
    row('Fleet distance', `${metres((k) => k.emptyDistanceM)} m empty, ${metres((k) => k.loadedDistanceM)} m loaded`),
    row('Calls', `${calls.length} in ${new Set(calls.map((c) => c.batch)).size} batches: ${tally(calls.map((c) => c.consequence.result))}`),
    row('Fallbacks', failed.length === 0 ? 'none' : `${failed.length} (${tally(failed.map((c) => (c.outcome.kind === 'failure' ? c.outcome.code : 'timeout')))})`),
    row('Invariants', `${inv.checks} checks, ${inv.violations} violations${inv.first ? `, first: [${inv.first.invariant}] ${inv.first.message}` : ''}`),
    ...(firstError ? [row('First error', `event #${firstError.eventId} at ${formatSimTime(firstError.t)}: ${firstError.message}`)] : []),
  ]
}

export function formatDiagnostics({ wallMs, arrivals }: Diagnostics): string[] {
  const sorted = [...wallMs].sort((a, b) => a - b)
  const at = (share: number) => (sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))] ?? 0).toFixed(1)
  const of = (as: string) => arrivals.filter((a) => a.as === as).length
  return [row('Wall time', sorted.length === 0 ? 'no calls' : `${at(0.5)} ms median, ${at(0.95)} ms at 95 %, ${at(1)} ms longest per call`), row('Extra answers', `${of('late')} late, ${of('duplicate')} duplicate (ignored)`)]
}

const WHAT: Record<Divergence['kind'], string> = {
  start: 'the yard at the start is not as it was recorded',
  request: 'the engine asked something else than was recorded',
  'missing-entry': 'the engine asked more than was recorded',
  'unused-entry': 'the run ended, but recorded calls are left',
  outcome: 'the recorded answer does not fit its request',
  consequence: 'the engine made something else of the recorded answer',
  event: 'an event is not as it was recorded',
  summary: 'the results are not as they were recorded',
}

export function formatDivergence(d: Divergence | null, bundle: Bundle): string[] {
  if (!d) return [row('First divergence', `none: ${bundle.calls.length} calls, ${bundle.start.events + bundle.events.length} events and the results are the same`)]
  const place = [d.entry === undefined ? null : `entry ${d.entry} (${d.correlationId})`, d.equipment, d.seq === undefined ? null : `event ${d.seq}`, `at ${formatSimTime(d.simTimeS)}`].filter(Boolean).join(', ')
  return [row('First divergence', WHAT[d.kind]), `  where:    ${place}`, `  field:    ${d.field}`, `  recorded: ${show(d.recorded)}`, `  replayed: ${show(d.replayed)}`]
}

export function formatComparison(d: { kind: string; entry?: number; correlationId?: string; field: string; recorded: unknown; replayed: unknown } | null, a: Bundle, b: Bundle): string[] {
  if (d) return [row('First difference', d.kind === 'call' ? `entry ${d.entry} (${d.correlationId})` : 'the results'), `  field: ${d.field}`, `  A:     ${show(d.recorded)}`, `  B:     ${show(d.replayed)}`]
  const [x, y] = [a.result.summary.eventLogHash, b.result.summary.eventLogHash]
  return [row('First difference', `none: ${a.calls.length} requests, choices and the results are the same`), row('Event logs', x === y ? `same hash, ${x}` : `${x} and ${y}`)]
}
