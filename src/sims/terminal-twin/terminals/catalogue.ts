/**
 * What the start screen offers: each terminal, its versions and the scenarios (days) of each version. Pure data, no THREE,
 * so any module may read it; scenery stays in the terminal folders. A scenario points at a preset by its technical name,
 * which stays as it is: saves, logs and experiment files carry it. A version without scenarios is still to come: it is
 * shown as "Coming soon" and cannot be chosen, and so is a terminal whose versions are all to come.
 */
import type { MessageKey } from '../i18n/messages'
import { PEAK_DAY_PRESET_NAME, SMALL_PRESET_NAME, TTI_PRESET_NAME } from '../scenario/presets'

/** The kind of day, shared between terminals, so that a switch of terminal or version can keep it. */
export type DayId = 'normal-day' | 'peak-day'

export interface CatalogueScenario {
  day: DayId
  /** Technical preset name (`scenario/presets.ts#presets`). */
  preset: string
}

export interface CatalogueVersion {
  id: string
  label: MessageKey
  /** The first is chosen where the wanted day does not exist. Empty: coming soon. */
  scenarios: readonly CatalogueScenario[]
}

export interface CatalogueTerminal {
  id: string
  name: MessageKey
  place: MessageKey
  /** In time order; the start screen shows the choice only when there is more than one. */
  versions: readonly CatalogueVersion[]
}

export const TERMINAL_CATALOGUE: readonly CatalogueTerminal[] = [
  {
    id: 'tti-algeciras',
    name: 'terminal.tti.name',
    place: 'terminal.tti.place',
    versions: [
      {
        id: 'today',
        label: 'terminal.version.today',
        scenarios: [
          { day: 'normal-day', preset: TTI_PRESET_NAME },
          { day: 'peak-day', preset: PEAK_DAY_PRESET_NAME },
        ],
      },
      { id: '2028', label: 'terminal.version.2028', scenarios: [] },
    ],
  },
  {
    id: 'london-gateway',
    name: 'terminal.londonGateway.name',
    place: 'terminal.londonGateway.place',
    versions: [{ id: 'today', label: 'terminal.version.today', scenarios: [] }],
  },
  {
    id: 'small',
    name: 'terminal.small.name',
    place: 'terminal.small.place',
    versions: [{ id: 'today', label: 'terminal.version.today', scenarios: [{ day: 'normal-day', preset: SMALL_PRESET_NAME }] }],
  },
]

export const DAY_NAMES: Record<DayId, MessageKey> = { 'normal-day': 'day.normal', 'peak-day': 'day.peak' }

export const versionReady = (version: CatalogueVersion): boolean => version.scenarios.length > 0
export const terminalReady = (terminal: CatalogueTerminal): boolean => terminal.versions.some(versionReady)

export interface CataloguePlace {
  terminal: CatalogueTerminal
  version: CatalogueVersion
  scenario: CatalogueScenario
}

/** Where a preset stands in the catalogue; null for a test bench or a hand-made config. */
export function placeOf(preset: string, catalogue: readonly CatalogueTerminal[] = TERMINAL_CATALOGUE): CataloguePlace | null {
  for (const terminal of catalogue)
    for (const version of terminal.versions) {
      const scenario = version.scenarios.find((s) => s.preset === preset)
      if (scenario) return { terminal, version, scenario }
    }
  return null
}

/** The preset a version starts on: the wanted day where it has one, else its first; null while it is still to come. */
export function presetOf(version: CatalogueVersion, day: DayId | null): string | null {
  return (version.scenarios.find((s) => s.day === day) ?? version.scenarios[0])?.preset ?? null
}

/** The version a terminal opens on: the one last used there, else its first that can run. */
export function versionOf(terminal: CatalogueTerminal, lastVersionId?: string): CatalogueVersion | null {
  return terminal.versions.find((v) => v.id === lastVersionId && versionReady(v)) ?? terminal.versions.find(versionReady) ?? null
}
