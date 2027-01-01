/**
 * Pure display model of the setup dialog's scenario picker (TT-R04): stat chips and the layout sketch of a
 * preset, the two sections of the start screen (Scenarios, Test benches), and the catalogue keys of the preset copy. Everything
 * numeric is derived from the `ScenarioConfig`, never written by hand.
 */
import { resolveSubsystemModes } from '../engine'
import type { Formatter } from '../i18n/format'
import { t, type MessageKey } from '../i18n/messages'
import { FIXTURE_GROUPS, fixtureCopy, type FixtureGroupId } from '../scenario/fixtures/definitions'
import { planOf } from './planModel'
import { placeOf } from '../terminals/catalogue'
import type { ScenarioCopy } from '../terminals/types'
import type { ScenarioConfig } from '../scenario/types'

export interface ScenarioStats {
  blocks: number
  vessels: number
  sts: number
  shcs: number
  /** Peak of the hourly truck profile (0 without landside). */
  trucksPerHour: number
  /** Pre-fill target (% of cells), null when the yard does not start pre-filled. */
  yardFillPct: number | null
}

export function scenarioStats(config: ScenarioConfig): ScenarioStats {
  const start = config.yardStart
  return {
    blocks: config.yard?.blocks.length ?? 0,
    vessels: config.vessels.length,
    sts: config.sts.length,
    shcs: (config.shcs?.length ?? 0) + (config.landside?.handover?.carriers ?? 0),
    trucksPerHour: Math.max(0, ...(config.landside?.hourlyProfile ?? [])),
    yardFillPct: start?.mode === 'prefilled' ? (start.targetPct ?? 60) : null,
  }
}

/** Productive moves per STS per hour assumed by the run-length estimate (a typical gross crane rate). */
const ESTIMATE_MOVES_PER_STS_HOUR = 25

/** How long a run takes (sim s): stated by its end conditions, or an estimate. */
export interface RunLength {
  seconds: number
  estimated: boolean
}

/**
 * Run length shown for a scenario: the stated end time when it has one, else an estimate of when the last vessel has
 * left: her arrival, mooring, her moves at the assumed rate over her crane limit, unmooring. As in the engine, mooring
 * and unmooring take time only where berth operations are real.
 */
export function runLengthOf(config: ScenarioConfig): RunLength {
  const stated = config.endConditions.simDurationS
  if (stated !== undefined) return { seconds: stated, estimated: false }
  const { mooringS, unmooringS } = config.quay
  const berthS = resolveSubsystemModes(config).berth === 'real' ? mooringS + unmooringS : 0
  let end = 0
  for (const v of config.vessels) {
    const moves = v.discharge + v.load + v.transshipment
    const workS = (moves / (Math.max(1, v.maxSts) * ESTIMATE_MOVES_PER_STS_HOUR)) * 3600
    end = Math.max(end, v.arrivalS + berthS + workS)
  }
  return { seconds: end, estimated: true }
}

/** A run length in words, no finer than it is known: minutes up to ten hours, then hours; a stated one in full. */
export function runLengthText({ seconds, estimated }: RunLength, fmt: Formatter): string {
  const minutes = Math.round(seconds / 60)
  if (estimated && minutes < 60) return t('unit.minutes', { value: fmt.number(minutes, 0) })
  if (minutes % 60 === 0 || (estimated && minutes >= 600)) return t('unit.hours', { value: fmt.number(Math.round(minutes / 60), 0) })
  return fmt.duration(seconds)
}

export interface ChipSpec {
  id: 'blocks' | 'vessels' | 'sts' | 'shcs' | 'trucks' | 'fill'
  key: MessageKey
  value: number
}

/** Chips of a hero card, in display order; chips that do not apply (no yard fill, no trucks) are left out. */
export function statChips(stats: ScenarioStats): ChipSpec[] {
  const chips: ChipSpec[] = [
    { id: 'blocks', key: 'setup.chip.blocks', value: stats.blocks },
    { id: 'vessels', key: 'setup.chip.vessels', value: stats.vessels },
    { id: 'sts', key: 'setup.chip.sts', value: stats.sts },
    { id: 'shcs', key: 'setup.chip.shcs', value: stats.shcs },
    { id: 'trucks', key: 'setup.chip.trucks', value: stats.trucksPerHour },
  ]
  if (stats.yardFillPct !== null) chips.push({ id: 'fill', key: 'setup.chip.fill', value: stats.yardFillPct })
  return chips.filter((c) => c.value > 0)
}

/** Catalogue keys of a preset's plain name, tagline, description and watch hint; null for anything else. */
export const presetCopy = (name: string): ScenarioCopy | null => placeOf(name)?.scenario.copy ?? null

export type PickerSection = 'scenarios' | 'benches'

/**
 * The plain name of a preset or fixture (#156), the only name the UI shows. Technical ids stay in `data-*`
 * attributes, the dev API, the fixtures and the logs. A name that is neither (a hand-made config) is shown as it is.
 */
export function scenarioDisplayName(id: string): string {
  const preset = presetCopy(id)
  if (preset) return t(preset.name)
  return fixtureCopy[id]?.name ?? id
}

/** The tab that lists a scenario: Scenarios for a preset, Test benches otherwise. */
export function pickerSectionOf(model: PickerModel, id: string): PickerSection {
  return model.scenarios.some((i) => i.id === id) ? 'scenarios' : 'benches'
}

/** One row of the start screen list and the text of its detail pane. `id` is the technical name (what `d.name` holds). */
export interface PickerItem {
  id: string
  section: PickerSection
  name: string
  summary: string
  description: string
  watch: string
}

export interface PickerBenchGroup {
  id: FixtureGroupId
  title: string
  items: PickerItem[]
}

export interface PickerModel {
  scenarios: PickerItem[]
  benches: PickerBenchGroup[]
  /** Number of test benches over all groups (the tab count). */
  benchCount: number
}

/**
 * The two sections of the start screen (#145): presets as Scenarios, engine fixtures as Test benches grouped under
 * five headings. Counts come from the data. A fixture without display copy is a bug, caught by a test, so it is
 * listed under its technical name rather than hidden.
 */
export function pickerModel(catalogue: readonly { name: string; kind: 'fixture' | 'preset'; description: string }[]): PickerModel {
  const scenarios: PickerItem[] = []
  const byGroup = new Map<FixtureGroupId, PickerItem[]>(FIXTURE_GROUPS.map((g) => [g.id, []]))
  for (const c of catalogue) {
    if (c.kind === 'preset') {
      const copy = presetCopy(c.name)
      scenarios.push({
        id: c.name,
        section: 'scenarios',
        name: copy ? t(copy.name) : c.name,
        summary: copy ? t(copy.tagline) : '',
        description: copy ? t(copy.description) : c.description,
        watch: copy ? t(copy.watch) : '',
      })
      continue
    }
    const copy = fixtureCopy[c.name]
    byGroup.get(copy?.group ?? 'flows')!.push({
      id: c.name,
      section: 'benches',
      name: copy?.name ?? c.name,
      summary: copy?.summary ?? '',
      description: copy?.description ?? c.description,
      watch: copy?.watch ?? '',
    })
  }
  // The quick start leads, then the rest in catalogue order.
  const quickStart = (item: PickerItem): number => Number(placeOf(item.id)?.terminal.quickStart === true)
  scenarios.sort((x, y) => quickStart(y) - quickStart(x))
  const benches = FIXTURE_GROUPS.map((g) => ({ id: g.id, title: g.title, items: byGroup.get(g.id)! })).filter((g) => g.items.length > 0)
  return { scenarios, benches, benchCount: benches.reduce((n, g) => n + g.items.length, 0) }
}

export interface SketchRect {
  x: number
  y: number
  w: number
  h: number
}

export interface LayoutSketch {
  viewBox: string
  sea: SketchRect
  quay: { x1: number; x2: number }
  sts: number[]
  blocks: SketchRect[]
  gate: SketchRect | null
}

const rect = (r: { x0: number; x1: number; z0: number; z1: number }): SketchRect => ({ x: r.x0, y: r.z0, w: r.x1 - r.x0, h: r.z1 - r.z0 })

/** Top-down sketch geometry (1 unit = 1 m; X along the quay, Y landside) taken from the scenario's own plan. */
export function layoutSketch(config: ScenarioConfig): LayoutSketch | null {
  try {
    const plan = planOf(config)
    const b = plan.bounds
    const pad = 20
    return {
      viewBox: `${b.x0 - pad} ${b.z0 - pad} ${b.x1 - b.x0 + 2 * pad} ${b.z1 - b.z0 + 2 * pad}`,
      sea: rect({ x0: b.x0 - pad, x1: b.x1 + pad, z0: plan.quay.z0, z1: 0 }),
      quay: { x1: plan.quay.x0, x2: plan.quay.x1 },
      sts: plan.sts.map((s) => s.x),
      blocks: plan.blocks.map((blk) => rect(blk.stacks)),
      gate: plan.gate ? rect(plan.gate.lanes) : null,
    }
  } catch {
    return null
  }
}
