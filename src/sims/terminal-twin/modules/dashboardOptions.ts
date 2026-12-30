/**
 * Builds ECharts options for the dashboard from the pure view models. This file
 * only has `import type` from echarts, so it never pulls the library into a
 * bundle; the chart library itself is loaded lazily by `chartLib.ts`.
 */
import type { EChartsCoreOption } from 'echarts/core'
import type { KpiUnit, TimelineReport } from '../engine'
import { t, type MessageKey } from '../i18n/messages'
import { downsampleEvery, kpiLabelKey, POINT_BUDGET, type KpiChartData, type YardHeatmap } from './dashboardModel'
import {
  PHASE_COLOURS,
  PHASE_PATTERNS,
  SEQUENTIAL_BLUE,
  seriesStyle,
  chartPalette,
  type ChartTheme,
  type TimelinePhase,
} from './dashboardPalette'

/** Locale-aware formatting supplied by the component (from the store's formatter). */
export interface ChartFormat {
  /** A sim time (s) to the second, for tooltips. */
  time(s: number): string
  /** A sim time (s) without seconds, for axes and zoom handles. */
  axisTime(s: number): string
  /** The wall-clock time (epoch ms) of sim time 0. */
  startMs: number
  value(unit: KpiUnit, v: number): string
}

/** The palette of a theme plus the option fragments every chart shares (text, axes, tooltip). */
function chartInk(theme: ChartTheme) {
  const pal = chartPalette(theme)
  const { text: TEXT, muted: MUTED, grid: GRID, surface: SURFACE } = pal
  return {
    pal,
    TEXT,
    MUTED,
    GRID,
    SURFACE,
    textStyle: { color: MUTED, fontFamily: 'inherit' },
    axisCommon: {
      axisLine: { lineStyle: { color: GRID } },
      axisTick: { show: false },
      splitLine: { lineStyle: { color: GRID } },
    },
    tooltipCommon: {
      backgroundColor: pal.tooltipSurface,
      borderColor: pal.tooltipBorder,
      textStyle: { color: TEXT },
      confine: true,
    },
  }
}

/**
 * A time axis counts in wall-clock ms, not in sim seconds, so ECharts puts its ticks on round clock times (a run may
 * start at any time of day) at every zoom level.
 */
function clockAxis(fmt: ChartFormat) {
  const toMs = (s: number) => fmt.startMs + s * 1000
  const toS = (ms: number) => (ms - fmt.startMs) / 1000
  return { toMs, toS, label: (ms: number) => fmt.axisTime(toS(ms)) }
}
/** No tick closer than a minute: the labels carry no seconds. */
const MIN_TICK_MS = 60_000

/** Marker size for line points (>= 8 px per the dataviz spec, smaller on dense lines). */
const MARKER_PX = 8

export function lineChartOption(chart: KpiChartData, fmt: ChartFormat, theme: ChartTheme = 'dark'): EChartsCoreOption {
  const { TEXT, MUTED, GRID, SURFACE, textStyle, axisCommon, tooltipCommon } = chartInk(theme)
  const { toMs, toS, label } = clockAxis(fmt)
  const keep = downsampleEvery(chart.x.length, POINT_BUDGET)
  const x = keep.map((i) => toMs(chart.x[i]))
  const dense = chart.x.length > 48
  return {
    backgroundColor: SURFACE,
    animation: false,
    aria: { enabled: true },
    textStyle,
    color: chart.lines.map((_, i) => seriesStyle(i, theme).colour),
    legend: { type: 'scroll', top: 0, textStyle: { color: TEXT }, icon: 'roundRect' },
    grid: { left: 52, right: 20, top: 34, bottom: 62, containLabel: false },
    tooltip: {
      ...tooltipCommon,
      trigger: 'axis',
      axisPointer: { type: 'line', lineStyle: { color: MUTED } },
      formatter: (raw: unknown) => {
        const params = raw as { axisValue: number; marker: string; seriesName: string; value: [number, number | null] }[]
        if (!params.length) return ''
        const rows = params.filter((p) => Array.isArray(p.value)).map((p) => {
          const v = p.value[1]
          return `${p.marker}${p.seriesName}: ${v === null ? t('unit.none') : fmt.value(chart.unit, v)}`
        })
        return [fmt.time(toS(params[0].axisValue)), ...rows].join('<br/>')
      },
    },
    xAxis: {
      type: 'time',
      min: 'dataMin',
      max: 'dataMax',
      minInterval: MIN_TICK_MS,
      ...axisCommon,
      axisLabel: { color: MUTED, formatter: (v: number) => label(v), hideOverlap: true },
    },
    yAxis: {
      type: 'value',
      ...axisCommon,
      axisLabel: { color: MUTED, formatter: (v: number) => fmt.value(chart.unit, v) },
    },
    dataZoom: [
      { type: 'inside', xAxisIndex: 0, filterMode: 'none' },
      {
        type: 'slider',
        xAxisIndex: 0,
        height: 18,
        bottom: 8,
        filterMode: 'none',
        borderColor: GRID,
        textStyle: { color: MUTED },
        labelFormatter: (v: number) => label(v),
      },
    ],
    series: chart.lines.map((line, i) => {
      const style = seriesStyle(i, theme)
      return {
        name: line.entity,
        type: 'line',
        sampling: 'lttb',
        connectNulls: false,
        symbol: style.symbol,
        symbolSize: dense ? 5 : MARKER_PX,
        showSymbol: !dense,
        lineStyle: { width: 2, type: style.dash, color: style.colour },
        itemStyle: { color: style.colour, borderColor: SURFACE, borderWidth: 2 },
        emphasis: { focus: 'series' },
        data: keep.map((idx, k) => [x[k], line.values[idx]]),
      }
    }),
  }
}

// ------------------------------------------------------------------ heatmap

export function heatmapOption(heat: YardHeatmap, fmt: ChartFormat, theme: ChartTheme = 'dark'): EChartsCoreOption {
  const { pal, TEXT, MUTED, SURFACE, textStyle, axisCommon, tooltipCommon } = chartInk(theme)
  const data: { value: [number, number, number | null]; label: { color: string } }[] = []
  heat.blocks.forEach((b, row) => {
    heat.values[b].forEach((v, col) => {
      const value = v === null ? null : Math.round(v * 10) / 10
      // dark text on the light steps, light text on the dark ones
      data.push({ value: [col, row, value], label: { color: value !== null && value >= 50 ? pal.onDarkStep : '#0b0b0b' } })
    })
  })
  return {
    backgroundColor: SURFACE,
    animation: false,
    aria: { enabled: true },
    textStyle,
    tooltip: {
      ...tooltipCommon,
      formatter: (raw: unknown) => {
        const p = raw as { value: [number, number, number | null] }
        const [col, row, v] = p.value
        return `${heat.blocks[row]} · ${fmt.time(heat.hours[col])}<br/>${t('dashboard.yard.fill')}: ${
          v === null ? t('unit.none') : fmt.value('pct', v)
        }`
      },
    },
    grid: { left: 64, right: 24, top: 12, bottom: 64 },
    xAxis: {
      type: 'category',
      data: heat.hours.map((h) => fmt.axisTime(h)),
      ...axisCommon,
      splitArea: { show: false },
      axisLabel: { color: MUTED, hideOverlap: true },
    },
    yAxis: { type: 'category', data: heat.blocks, ...axisCommon, axisLabel: { color: MUTED } },
    visualMap: {
      type: 'continuous',
      min: 0,
      max: 100,
      calculable: false,
      orient: 'horizontal',
      left: 'center',
      bottom: 0,
      inRange: { color: [...SEQUENTIAL_BLUE] },
      text: [fmt.value('pct', 100), fmt.value('pct', 0)],
      textStyle: { color: MUTED },
    },
    series: [
      {
        type: 'heatmap',
        data,
        // 2 px surface gap between cells; the value is also in the tooltip and the table view
        itemStyle: { borderColor: SURFACE, borderWidth: 2 },
        label: { show: heat.hours.length <= 12, formatter: (p: { value: [number, number, number | null] }) =>
          p.value[2] === null ? '' : fmt.value('pct', p.value[2]) },
        emphasis: { itemStyle: { borderColor: TEXT } },
      },
    ],
  }
}

// -------------------------------------------------------------------- gantt

export interface GanttRow {
  id: string
  label: string
  /** Beside the row: a crane's row stands under its ship's, so it leaves the ship out. */
  axisLabel: string
  kind: 'vessel' | 'crane'
}

export interface GanttBar {
  row: number
  phase: TimelinePhase
  startS: number
  endS: number
  /** Text shown inside / in the tooltip. */
  detail: string
}

export interface GanttModel {
  rows: GanttRow[]
  bars: GanttBar[]
  endS: number
}

const PHASE_LABELS: Record<TimelinePhase, MessageKey> = {
  anchorage: 'dashboard.gantt.anchorage',
  mooring: 'dashboard.gantt.mooring',
  work: 'dashboard.gantt.work',
  unmooring: 'dashboard.gantt.unmooring',
  package: 'dashboard.gantt.package',
  packageLoad: 'dashboard.gantt.packageLoad',
  packageHatch: 'dashboard.gantt.packageHatch',
}

export const phaseLabelKey = (p: TimelinePhase): MessageKey => PHASE_LABELS[p]

/** Rows: each vessel, followed by one row per crane that worked it. `nameOf`: what the ship is called on screen. */
export function buildGanttModel(timeline: TimelineReport, nameOf: (vesselId: string) => string = (id) => id): GanttModel {
  const rows: GanttRow[] = []
  const bars: GanttBar[] = []
  const push = (row: number, phase: TimelinePhase, startS: number, endS: number, detail: string) => {
    if (endS > startS) bars.push({ row, phase, startS, endS, detail })
  }
  for (const v of timeline.vessels) {
    const name = nameOf(v.vesselId)
    const vr = rows.push({ id: v.vesselId, label: name, axisLabel: name, kind: 'vessel' }) - 1
    push(vr, 'anchorage', v.anchorage.startS, v.anchorage.endS, name)
    push(vr, 'mooring', v.mooring.startS, v.mooring.endS, name)
    push(vr, 'work', v.work.startS, v.work.endS, name)
    push(vr, 'unmooring', v.unmooring.startS, v.unmooring.endS, name)
    for (const p of v.packages) {
      const cr = rows.push({ id: `${v.vesselId}:${p.stsId}`, label: `${name} · ${p.stsId}`, axisLabel: p.stsId, kind: 'crane' }) - 1
      // #288: the actual work packages of the crane, coloured by kind (what happened across the quay)
      const worked = v.workPackages.filter((w) => w.stsId === p.stsId)
      if (worked.length === 0) push(cr, 'package', p.startS, p.endS, t('dashboard.gantt.bays', { bays: bayRange(p.bays) }))
      for (const w of worked)
        push(cr, w.kind === 'discharge' ? 'package' : w.kind === 'load' ? 'packageLoad' : 'packageHatch', w.startS, w.endS, packageDetail(w))
    }
  }
  return { rows, bars, endS: timeline.nowS }
}

/** Hover text of a package bar: kind, section, bay and moves. */
function packageDetail(w: { kind: string; section: string; bay: number; moves: number }): string {
  return t('dashboard.gantt.packageDetail', { kind: t(`bayViewer.pkg.${w.kind}` as MessageKey), section: t(`bayViewer.${w.section}` as MessageKey), bay: w.bay, moves: w.moves })
}

export function bayRange(bays: readonly number[]): string {
  if (bays.length === 0) return ''
  const sorted = [...bays].sort((a, b) => a - b)
  return sorted.length === 1 ? String(sorted[0]) : `${sorted[0]}–${sorted[sorted.length - 1]}`
}

export function ganttOption(model: GanttModel, fmt: ChartFormat, theme: ChartTheme = 'dark'): EChartsCoreOption {
  const { pal, TEXT, MUTED, GRID, SURFACE, textStyle, axisCommon, tooltipCommon } = chartInk(theme)
  const { toMs, toS, label } = clockAxis(fmt)
  const phaseName = (p: TimelinePhase) => t(PHASE_LABELS[p])
  return {
    backgroundColor: SURFACE,
    animation: false,
    aria: { enabled: true },
    textStyle,
    tooltip: {
      ...tooltipCommon,
      formatter: (raw: unknown) => {
        const p = raw as { value: [number, number, number, TimelinePhase, string] }
        const [row, start, end, phase, detail] = p.value
        return [
          model.rows[row].label,
          `${phaseName(phase)}: ${fmt.time(toS(start))} – ${fmt.time(toS(end))}`,
          detail,
        ].join('<br/>')
      },
    },
    // the legend is the HTML one beside the chart (its swatches carry the same textures)
    legend: { show: false },
    grid: { left: 120, right: 20, top: 34, bottom: 62 },
    dataZoom: [
      { type: 'inside', xAxisIndex: 0, filterMode: 'weakFilter' },
      { type: 'slider', xAxisIndex: 0, height: 18, bottom: 8, filterMode: 'weakFilter', borderColor: GRID, textStyle: { color: MUTED }, labelFormatter: (v: number) => label(v) },
    ],
    xAxis: {
      type: 'time',
      min: toMs(0),
      max: toMs(Math.max(model.endS, 1)),
      minInterval: MIN_TICK_MS,
      ...axisCommon,
      axisLabel: { color: MUTED, formatter: (v: number) => label(v), hideOverlap: true },
    },
    yAxis: {
      type: 'category',
      inverse: true,
      data: model.rows.map((r) => r.label),
      ...axisCommon,
      axisLabel: { color: TEXT, formatter: (label: string, row: number) => model.rows[row]?.axisLabel ?? label },
    },
    series: (Object.keys(PHASE_COLOURS) as TimelinePhase[]).map((phase) => ({
      name: phaseName(phase),
      type: 'custom',
      encode: { x: [1, 2], y: 0 },
      itemStyle: { color: pal.phases[phase], borderColor: SURFACE, borderWidth: 1 },
      renderItem: (_params: unknown, api: GanttApi) => {
        const row = api.value(0) as number
        const start = api.coord([api.value(1), row])
        const end = api.coord([api.value(2), row])
        const height = api.size([0, 1])[1] * 0.6
        const shape = { x: start[0], y: start[1] - height / 2, width: Math.max(end[0] - start[0], 1), height }
        const pattern = patternFill(phase)
        return {
          type: 'group',
          children: [
            { type: 'rect', shape, style: { fill: pal.phases[phase], stroke: SURFACE, lineWidth: 1 } },
            // texture on top of the colour: the phase is never conveyed by colour alone
            ...(pattern ? [{ type: 'rect', shape, style: { fill: pattern }, silent: true }] : []),
          ],
        }
      },
      data: model.bars
        .filter((b) => b.phase === phase)
        .map((b) => [b.row, toMs(b.startS), toMs(b.endS), b.phase, b.detail]),
    })),
  }
}

/** The slice of ECharts' custom-series API the Gantt uses. */
interface GanttApi {
  value(dim: number): number | string
  coord(v: [number | string, number]): [number, number]
  size(v: [number, number]): [number, number]
}

const patterns = new Map<TimelinePhase, { image: HTMLCanvasElement; repeat: 'repeat' } | null>()

/** A repeating zrender pattern fill for a phase (browser only; built on first use). */
function patternFill(phase: TimelinePhase): { image: HTMLCanvasElement; repeat: 'repeat' } | null {
  if (patterns.has(phase)) return patterns.get(phase) ?? null
  let result: { image: HTMLCanvasElement; repeat: 'repeat' } | null = null
  const spec = PHASE_PATTERNS[phase]
  if (spec.symbol !== 'none' && typeof document !== 'undefined') {
    const size = 8
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    if (ctx) {
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)'
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)'
      ctx.lineWidth = 2
      ctx.beginPath()
      if (spec.symbol === 'circle') {
        ctx.arc(size / 2, size / 2, 1.6, 0, Math.PI * 2)
        ctx.fill()
      } else if (spec.symbol === 'triangle') {
        ctx.moveTo(size / 2, 0)
        ctx.lineTo(size / 2, size)
        ctx.stroke()
      } else if (spec.symbol === 'cross') {
        ctx.moveTo(0, size / 2)
        ctx.lineTo(size, size / 2)
        ctx.moveTo(size / 2, 0)
        ctx.lineTo(size / 2, size)
        ctx.stroke()
      } else if (spec.symbol === 'rect' && spec.rotation === 0) {
        ctx.moveTo(0, size / 2)
        ctx.lineTo(size, size / 2)
        ctx.stroke()
      } else if (spec.rotation > 0) {
        ctx.moveTo(0, size)
        ctx.lineTo(size, 0)
        ctx.moveTo(-1, 1)
        ctx.lineTo(1, -1)
        ctx.moveTo(size - 1, size + 1)
        ctx.lineTo(size + 1, size - 1)
        ctx.stroke()
      } else {
        ctx.moveTo(0, 0)
        ctx.lineTo(size, size)
        ctx.moveTo(-1, size - 1)
        ctx.lineTo(1, size + 1)
        ctx.moveTo(size - 1, -1)
        ctx.lineTo(size + 1, 1)
        ctx.stroke()
      }
      result = { image: canvas, repeat: 'repeat' }
    }
  }
  patterns.set(phase, result)
  return result
}

export { kpiLabelKey }
