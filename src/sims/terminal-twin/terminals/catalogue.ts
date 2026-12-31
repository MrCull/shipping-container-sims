/**
 * Every terminal, its versions and the scenarios (days) of each version (#594): what the start screen offers and what the
 * presets are built from. Pure data, no THREE, so any module may read it; scenery and pictures are `looks.ts` and
 * `pictures.ts`. To add a terminal or a version: docs/scenarios-and-persistence.md, "Add a terminal or a version".
 */
import type { MessageKey } from '../i18n/messages'
import { defaultStartDate } from '../modules/time'
import type { ScenarioConfig } from '../scenario/types'
import { LONDON_GATEWAY } from './london-gateway'
import { SMALL } from './small'
import { TTI_ALGECIRAS } from './tti-algeciras'
import type { CatalogueScenario, CatalogueTerminal, CatalogueVersion, DayId, ReadyVersion } from './types'

export type { CatalogueScenario, CatalogueTerminal, CatalogueVersion, DayId, ReadyVersion } from './types'

export const TERMINAL_CATALOGUE: readonly CatalogueTerminal[] = [TTI_ALGECIRAS, LONDON_GATEWAY, SMALL]

export const DAY_NAMES: Record<DayId, MessageKey> = { 'normal-day': 'day.normal', 'peak-day': 'day.peak' }

export const versionReady = (version: CatalogueVersion): version is ReadyVersion => version.scenarios.length > 0
export const terminalReady = (terminal: CatalogueTerminal): boolean => terminal.versions.some(versionReady)

export interface CataloguePlace {
  terminal: CatalogueTerminal
  version: ReadyVersion
  scenario: CatalogueScenario
}

/** Where a preset stands in the catalogue; null for a test bench or a hand-made config. */
export function placeOf(preset: string, catalogue: readonly CatalogueTerminal[] = TERMINAL_CATALOGUE): CataloguePlace | null {
  for (const terminal of catalogue)
    for (const version of terminal.versions.filter(versionReady)) {
      const scenario = version.scenarios.find((s) => s.preset === preset)
      if (scenario) return { terminal, version, scenario }
    }
  return null
}

/** The preset a version starts on: the wanted day where it has one, else its first; null while it is still to come. */
export function presetOf(version: { scenarios: readonly CatalogueScenario[] }, day: DayId | null): string | null {
  return (version.scenarios.find((s) => s.day === day) ?? version.scenarios[0])?.preset ?? null
}

/** When a run from the start screen begins (local time): this week, or for a planned version its own first day. */
export function startDateOf(preset: string): Date {
  const place = placeOf(preset)
  if (!place?.version.planned) return defaultStartDate()
  const day = new Date(`${place.version.startDate}T00:00:00`)
  day.setSeconds(place.scenario.operating.startClockS)
  return day
}

/** The version a terminal opens on: the one last used there, else its first that can run. */
export function versionOf(terminal: CatalogueTerminal, lastVersionId?: string): ReadyVersion | null {
  const ready = terminal.versions.filter(versionReady)
  return ready.find((v) => v.id === lastVersionId) ?? ready[0] ?? null
}

/** What a fresh start screen selects (#156): the first terminal's first scenario. */
export const DEFAULT_SCENARIO_NAME = presetOf(versionOf(TERMINAL_CATALOGUE[0]!)!, null)!

/**
 * The terminal a config belongs to; null for a test bench or a hand-made one. Read from `site`; a config saved before `site`
 * existed is known by its preset name. An id this build does not know counts as no terminal: the run keeps its own layout.
 */
export function terminalOf(config: Pick<ScenarioConfig, 'name' | 'site'>): CatalogueTerminal | null {
  const { site } = config
  if (!site) return placeOf(config.name)?.terminal ?? null
  return TERMINAL_CATALOGUE.find((t) => t.id === site.terminalId) ?? null
}
