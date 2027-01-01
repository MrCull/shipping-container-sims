/**
 * The pinned baseline against the run that ended now (#634): four figures, each with its change, and what makes the two
 * runs hard to compare. Two observations side by side, no statistics. Change = this run minus the baseline.
 */
import type { HeadlineKpis } from '../engine'
import type { Formatter } from '../i18n/format'
import { t, type MessageKey } from '../i18n/messages'
import { kpiFormat } from './kpiStrip'
import type { RunFigures } from './runFigures'

interface Measure {
  id: 'moves' | 'gross' | 'truckTurnaround' | 'shcEmpty'
  labelKey: MessageKey
  value(h: HeadlineKpis): number | null
  format(fmt: Formatter, value: number): string
  /** A share: its change is in percentage points, and a relative change of it would only confuse. */
  share?: true
}

const MEASURES: readonly Measure[] = [
  { id: 'moves', labelKey: 'kpi.moves', value: (h) => h.movesDone, format: kpiFormat.count },
  { id: 'gross', labelKey: 'kpi.gross', value: (h) => h.grossMovesPerHour, format: kpiFormat.rate },
  { id: 'truckTurnaround', labelKey: 'report.truckTurnaround', value: (h) => h.truckTurnaroundS, format: (f, v) => f.duration(v) },
  { id: 'shcEmpty', labelKey: 'kpi.shcEmpty', value: (h) => (h.shcEmptyTravelRatio === null ? null : h.shcEmptyTravelRatio * 100), format: kpiFormat.pct, share: true },
]

export interface ComparisonRow {
  id: Measure['id']
  label: string
  baseline: string
  current: string
  change: string
}

/** `text` of the size of a change, with its sign; no sign on a change that shows as zero. */
function signed(change: number, text: (size: number) => string): string {
  const size = text(Math.abs(change))
  if (size === text(0)) return size
  return `${change > 0 ? '+' : '−'}${size}`
}

function changeText(m: Measure, base: number, now: number, fmt: Formatter): string {
  const d = now - base
  if (m.share) return t('report.compare.points', { value: signed(d, (v) => fmt.fixed(v, 1)) })
  const absolute = signed(d, (v) => m.format(fmt, v))
  if (base === 0) return absolute
  return t('report.compare.change', { absolute, relative: signed((100 * d) / base, (v) => kpiFormat.pct(fmt, v)) })
}

export function compareRuns(base: RunFigures, now: RunFigures, fmt: Formatter): ComparisonRow[] {
  return MEASURES.map((m) => {
    const [b, n] = [m.value(base.headline), m.value(now.headline)]
    const text = (v: number | null) => (v === null ? t('unit.none') : m.format(fmt, v))
    return { id: m.id, label: t(m.labelKey), baseline: text(b), current: text(n), change: b === null || n === null ? t('unit.none') : changeText(m, b, n, fmt) }
  })
}

/** Why the two runs may not be a fair comparison; empty when nothing stands out. */
export function comparisonWarnings(base: RunFigures, now: RunFigures): MessageKey[] {
  const out: MessageKey[] = []
  if (base.scenario !== now.scenario) out.push('report.compare.differs.scenario')
  if (base.seed !== now.seed) out.push('report.compare.differs.seed')
  if (base.warmUpS !== now.warmUpS || base.inWarmUp !== now.inWarmUp || base.measuredS !== now.measuredS) out.push('report.compare.differs.window')
  if (now.failed) out.push('report.compare.differs.failed')
  return out
}
