/**
 * A finished run in a few figures: what the final report copies as text (#638) and pins as the baseline (#634). Taken when
 * the report is made, so it stays true to that run whatever is loaded or chosen after it. Holds no container list, event
 * or configuration.
 */
import { ENGINE_VERSION, type HeadlineKpis, type KpiReport } from '../engine'
import type { Formatter } from '../i18n/format'
import { t } from '../i18n/messages'
import { describeEndReason } from './endReason'
import { stripItems } from './kpiStrip'
import { scenarioDisplayName } from './scenarioPicker'

/** Where the run's settings came from. A file does not say how it differs from the scenario it names. */
export type SettingsOrigin = 'shipped' | 'edited' | 'file'

export interface RunFigures {
  scenario: string
  settings: SettingsOrigin
  seed: number
  engineVersion: string
  startDateTime: string
  /** Length of the warm-up before the measured period (s); 0 without one. */
  warmUpS: number
  /** The run stopped inside its warm-up, so the measured period is that part of it. */
  inWarmUp: boolean
  measuredS: number
  /** The run stopped with an error. */
  failed: boolean
  endReason: string | null
  hash: string
  headline: HeadlineKpis
  /** The decision points the run called, the strategy set for each, and how many of its calls the fallback answered instead. */
  handlers: { point: string; handler: string; calls: number; fallbacks: number }[]
}

export function figuresOfRun(
  choice: { name: string; edited?: boolean; fromFile?: boolean; seed: number; startDateTime: string },
  info: { status: 'ready' | 'ended' | 'failed'; endReason: string | null; firstError: string | null; eventLogHash: string },
  kpis: KpiReport,
  headline: HeadlineKpis,
): RunFigures {
  const failed = info.status === 'failed'
  return {
    scenario: choice.name,
    settings: choice.fromFile ? 'file' : choice.edited ? 'edited' : 'shipped',
    seed: choice.seed,
    engineVersion: ENGINE_VERSION,
    startDateTime: choice.startDateTime,
    warmUpS: kpis.warmUp?.durationS ?? 0,
    inWarmUp: kpis.warmUp?.ended === false,
    measuredS: kpis.simTimeS,
    failed,
    endReason: failed ? info.firstError : info.endReason,
    hash: info.eventLogHash,
    headline,
    handlers: Object.entries(kpis.handlers).map(([point, h]) => ({ point, handler: h.handler.replace(/^strategy:/, ''), calls: h.calls, fallbacks: h.fallbacks })),
  }
}

export const settingsText = (s: RunFigures): string => t(`report.settings.${s.settings}`)

export function warmUpText(s: RunFigures, fmt: Formatter): string {
  if (s.warmUpS === 0) return t('report.copy.noWarmUp')
  return s.inWarmUp ? t('report.copy.inWarmUp', { time: fmt.duration(s.warmUpS) }) : fmt.duration(s.warmUpS)
}

/** The summary as plain text, one figure a line. Figures without data are left out. */
export function runSummaryText(s: RunFigures, fmt: Formatter): string {
  const line = (label: string, value: string) => t('report.copy.line', { label, value })
  const name = scenarioDisplayName(s.scenario)
  const start = fmt.dateTime(new Date(s.startDateTime))
  const kpis = stripItems(s.headline).flatMap((i) => (i.value === null ? [] : [line(t(i.labelKey), i.format(fmt, i.value))]))
  if (s.headline.truckTurnaroundS !== null) kpis.push(line(t('report.truckTurnaround'), fmt.duration(s.headline.truckTurnaroundS)))
  return [
    t('report.copy.title'),
    line(t('report.copy.scenario'), t('report.copy.scenarioValue', { name: name === s.scenario ? name : `${name} [${s.scenario}]`, settings: settingsText(s) })),
    line(t('report.copy.seed'), String(s.seed)),
    line(t('report.copy.engine'), s.engineVersion),
    line(t('report.copy.start'), `${start.date} ${start.time}`),
    line(t('report.copy.warmUp'), warmUpText(s, fmt)),
    line(t('report.copy.measured'), fmt.duration(s.measuredS)),
    line(t('report.copy.stopped'), s.failed ? t('report.failed', { error: s.endReason ?? '' }) : describeEndReason(s.endReason, fmt)),
    line(t('report.copy.hash'), s.hash),
    '',
    t('report.headline'),
    ...kpis,
    ...(s.handlers.length > 0 ? ['', t('report.copy.strategies'), ...s.handlers.map((h) => line(h.point, h.fallbacks === 0 ? h.handler : t('report.copy.fellBack', { handler: h.handler, n: fmt.number(h.fallbacks, 0), calls: fmt.number(h.calls, 0) })))] : []),
    '',
    t('report.copy.exact'),
  ].join('\n')
}
