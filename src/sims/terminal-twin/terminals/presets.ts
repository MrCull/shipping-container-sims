/**
 * The scenarios of the catalogue by technical name, as `ScenarioConfig` builders: what the CLI, the experiments, the store
 * and the tests start from. Every value is overridable in the setup dialog. Pure.
 */
import type { ScenarioConfig } from '../scenario/types'
import { TERMINAL_CATALOGUE, versionReady } from './catalogue'
import { composeDay, type PresetOptions } from './composeDay'

export { SMALL_PRESET_NAME } from './small'
export { PEAK_DAY_PRESET_NAME, TTI_PRESET_NAME } from './tti-algeciras/constants'
export type { PresetOptions } from './composeDay'

export const presets: Record<string, (opts?: PresetOptions) => ScenarioConfig> = Object.fromEntries(
  TERMINAL_CATALOGUE.flatMap((terminal) =>
    terminal.versions.filter(versionReady).flatMap((version) => version.scenarios.map((scenario) => [scenario.preset, (opts?: PresetOptions) => composeDay(terminal, version, scenario, opts)])),
  ),
)
