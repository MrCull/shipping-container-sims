/** The what-if studies as text (#663, #664, #665). */
import type { CraneArm, CraneStudy } from '../study/cranes'
import type { CraneSeedStudy } from '../study/craneSeeds'
import type { ForecastReport } from '../study/forecast/evaluate'
import type { FileIssue } from '../study/forecast/shiftFile'
import type { OutageMeasure, OutageStudy, Recovery } from '../study/outage'
import { clock } from './planFormat'

const dash = (v: number | null, f: (n: number) => string): string => (v === null ? '-' : f(v))
const whole = (n: number): string => String(Math.round(n))
const signed = (n: number): string => `${n > 0 ? '+' : ''}${Math.round(n)}`
const at = (s: number | null): string => dash(s, clock)

/** Columns as wide as their widest cell. */
export function table(rows: string[][]): string[] {
  const widths = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)))
  return rows.map((r) => r.map((c, i) => (i === r.length - 1 ? c : c.padEnd(widths[i] + 2))).join(''))
}

const count = (list: CraneStudy['screened'], status: string): number => list.filter((s) => s.status === status).length

export function formatCraneStudy(s: CraneStudy): string[] {
  const lines = [
    `Crane study: ${s.vesselId} in ${s.scenario}, seed ${s.seed}, engine ${s.engineVersion}, ${s.wallMs} ms`,
    `Plan made at ${clock(s.point.t)} (after ${s.point.events} events, hash ${s.point.hash}); estimates are ${s.basis === 'calibrated' ? 'at the pace measured for this terminal' : 'nominal: textbook cycles without waits for boxes'}`,
    `Screened ${s.screened.length}: ${s.screened.filter((x) => x.status === 'replayed').length} run, ${count(s.screened, 'not-replayed')} not run, ${count(s.screened, 'rejected')} rejected, ${count(s.screened, 'duplicate')} the same as another, ${count(s.screened, 'no-estimate')} without an estimate`,
  ]
  for (const x of s.screened) if (x.reason) lines.push(`  rejected ${x.id}: ${x.reason}`)
  const row = (a: CraneArm, verdict: string, gain: number | null, departures: string): string[] => [
    a.id, String(a.cranes.length), at(a.estimate?.finishS ?? null), at(a.finishS), dash(gain, signed), whole(a.railWaitS), whole(a.gantryM), `${a.baysMoved}/${a.packagesMoved}`, at(a.lastDepartureS), `${a.moves}`, String(a.outstanding), verdict, departures,
  ]
  lines.push('', ...table([
    ['plan', 'cranes', 'estimate', 'finish', 'gain s', 'rail wait s', 'gantry m', 'bays/pkgs moved', 'last departure', 'moves', 'open', 'verdict', 'departures against control (s)'],
    row(s.control, s.control.clean ? '-' : 'invalid', null, '-'),
    ...s.arms.map((a) => row(a, a.comparison.verdict, a.comparison.gainS, a.comparison.departures.map((d) => `${d.vesselId} ${signed(d.laterS)}`).join(', ') || '-')),
  ]))
  for (const a of [s.control, ...s.arms]) {
    if (a.worstWait) lines.push(`  ${a.id}: longest wait ${a.worstWait.waiting} (bay ${a.worstWait.bayWaiting ?? '-'}) for ${a.worstWait.blockedBy} (bay ${a.worstWait.bayBlocking ?? '-'}), ${clock(a.worstWait.fromS)} to ${clock(a.worstWait.toS)}`)
    if (a.trucks && a.trucks.came > 0) lines.push(`  ${a.id}: the control's ${a.trucks.came} trucks came too, ${a.trucks.otherBox} for another box, ${a.trucks.otherErrand} on another errand`)
    if (a.error) lines.push(`  ${a.id}: ${a.error}`)
  }
  if (s.transfer) {
    const why = Object.entries(s.transfer.unavailable).map(([k, n]) => `${k} ${n}`).join(', ')
    lines.push('', `One bay during the work: ${s.transfer.status}, ${s.transfer.moments} moments looked at${why ? ` (not possible: ${why})` : ''}`)
  }
  return lines
}

export function formatCraneSeeds(s: CraneSeedStudy): string[] {
  const ci = (c: [number, number] | null): string => (c ? `[${signed(c[0])}, ${signed(c[1])}]` : '-')
  return ['Over all seeds (gain: above 0 = the ship is done earlier; last departure: above 0 = later)', ...table([
    ['change', 'seeds', 'pairs', 'mean gain s', '95% interval', 'last departure s', '95% interval', 'verdicts'],
    ...s.summary.map((r) => [r.id, String(r.seeds), String(r.gainS.n), dash(r.gainS.mean, signed), ci(r.gainS.ci), dash(r.lastDepartureLaterS.mean, signed), ci(r.lastDepartureLaterS.ci), Object.entries(r.verdicts).map(([v, n]) => `${v} ${n}`).join(', ')]),
  ])]
}

const MEASURE: Record<OutageMeasure, string> = {
  moves: 'ship moves since the stop was asked',
  shipBoxesLeft: 'ship boxes still to move',
  yardJobsLeft: 'yard jobs not done',
  excessJobMinutes: 'extra queue (job-minutes)',
  partnerBlockedS: 'other crane blocked (s)',
  truckP95S: 'truck arrival to gate-out, P95 (s)',
  trucksInside: 'trucks not out yet',
  trainBoxesMissed: 'boxes that missed their train',
}

export const recoveryText = (r: Recovery | null): string =>
  r === null ? '-' : r.status === 'recovered' ? `confirmed ${whole(r.afterS)} s after the repair` : r.status === 'unconfirmed' ? 'not confirmed before the end' : r.status === 'repair-beyond-horizon' ? 'repaired after the end' : 'the crane never stopped'

export function formatOutageStudy(s: OutageStudy): string[] {
  const { input, arms } = s
  const list = Object.values(arms)
  const lines = [
    `Yard crane outage: ${input.ascId} for ${input.durationS} s in ${input.scenario.name}, seed ${input.seed}, engine ${input.engineVersion}, ${s.wallMs} ms`,
    `Asked for at ${clock(input.point.t)} (after ${input.point.events} events, hash ${input.point.hash}), stopped at ${at(arms.B.stoppedAtS)}, back at ${at(arms.B.repairedAtS)}, measured to ${clock(s.cutoffS)}`,
    'A undisturbed, B the crane stops, C the crane stops and new import boxes go elsewhere',
    '',
    ...table([
      ['measure', 'A', 'B', 'C', 'B - A', 'C - B', 'better'],
      ...s.rows.map((r) => [MEASURE[r.measure], ...(['A', 'B', 'C'] as const).map((k) => dash(r.values[k], whole)), dash(r.effect, signed), dash(r.diversion, signed), r.better]),
    ]),
    '',
    `Queue recovery (within ${s.thresholds.jobs} jobs of A for ${s.thresholds.holdS} s): B ${recoveryText(arms.B.recovery)}; C ${recoveryText(arms.C.recovery)}`,
    ...(arms.B.partner ? [`Other crane in B: ${arms.B.partner.id}, ${arms.B.partner.bays ? `bays ${arms.B.partner.bays.from} to ${arms.B.partner.bays.to} in reach` : 'no bay in reach'}, at most ${arms.B.partner.mostBlocked} jobs out of reach when it was free`] : []),
    `Diversion in C: ${arms.C.diversions} boxes sent elsewhere, ${arms.C.fallbacks} had nowhere else to go, ${arms.C.returns} sent back`,
    `Truck visits finished: ${list.map((a) => `${a.id} ${a.trucks.finished}`).join(', ')}`,
    `Hashes: ${list.map((a) => `${a.id} ${a.hash} (${a.events} events)`).join(', ')}`,
  ]
  for (const a of list) if (a.error) lines.push(`  ${a.id}: ${a.error}`)
  if (s.problems.length > 0) lines.push(`Not comparable: ${s.problems.join(', ')}`)
  return lines
}

export function formatForecastReport(r: ForecastReport): string[] {
  const min = (v: number | null): string => dash(v, (n) => signed(n / 60))
  const plainMin = (v: number | null): string => dash(v, (n) => whole(n / 60))
  const lines = [
    `Forecast study: ${r.study}, ${r.basis} outcomes, engine ${r.engineVersion}`,
    ...(['fit', 'calibration', 'test'] as const).map((g) => `  ${g}: ${r.split[g].shifts.length} shifts on ${r.split[g].days.length} different days`),
    '',
    'Errors in minutes, outcome minus forecast (above 0 = later than forecast). plan: the crane plan; rate: moves left at the usual rate',
    ...table([
      ['layout', 'workload', 'made', 'forecast', 'calls', 'days', 'mean', 'median', 'median size', '80% ranges', 'inside', 'width', 'score', 'unfinished', 'no outcome'],
      ...r.scores.map((s) => [s.layout, s.workload, s.checkpoint, s.predictor, String(s.calls), String(s.days), min(s.biasS), min(s.medianS), plainMin(s.medianSizeS), String(s.ranges), dash(s.coverage, (n) => `${Math.round(n * 100)}%`), plainMin(s.widthS), plainMin(s.scoreS), String(s.unfinished), String(s.missing)]),
    ]),
    '',
    'The same calls side by side (gain: minutes the error is smaller on average)',
    ...table([
      ['layout', 'workload', 'comparison', 'calls', 'gain', 'better', 'worse', 'equal'],
      ...r.paired.map((p) => [p.layout, p.workload, p.against === 'refresh' ? 'after an hour against first' : `plan against rate, ${p.checkpoint}`, String(p.calls), min(p.gainS), String(p.better), String(p.worse), String(p.equal)]),
    ]),
  ]
  for (const s of r.skipped) lines.push(`  ${s.workload}: ${s.calls} calls without a forecast (${s.checkpoint}, ${s.reason})`)
  const few = r.offsets.filter((o) => !o.usable)
  for (const o of few) lines.push(`  ${o.workload}, ${o.checkpoint}, ${o.predictor}: no range from ${o.days} days (${r.minDays} needed)`)
  if (r.censored.unfinished > 0) lines.push(`  Warning: ${r.censored.unfinished} ships were not finished, so the slowest are missing from the errors`)
  if (r.censored.finishedBeforeRefresh > 0) lines.push(`  Note: ${r.censored.finishedBeforeRefresh} ships finished within the hour and have no second forecast`)
  return lines
}

export const formatIssues = (title: string, issues: readonly FileIssue[]): string[] => (issues.length === 0 ? [] : [title, ...issues.map((i) => `  ${i.record}: ${i.message} (${i.code})`)])
