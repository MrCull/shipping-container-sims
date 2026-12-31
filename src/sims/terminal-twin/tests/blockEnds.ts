/** A preset with its trucks served at the block ends instead of beside the gate (#577): the loop at the end of the road, stalls at every block. */
import { applyOverrides } from '../scenario/overrides'
import type { ScenarioConfig } from '../scenario/types'

export const atBlockEnds = (config: ScenarioConfig): ScenarioConfig => applyOverrides(config, { handover: null })
