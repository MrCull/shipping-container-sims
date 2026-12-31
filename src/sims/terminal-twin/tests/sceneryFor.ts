/** The scenery of a preset (or of any other scenario name) for a test: every terminal's is loaded when this module is. */
import { loadScenery, sceneryNow } from '../terminals/looks'
import { presets } from '../terminals/presets'
import type { TerminalScenery } from '../terminals/sceneryTypes'

await Promise.all(Object.keys(presets).map((name) => loadScenery({ name })))

export const sceneryFor = (name: string): TerminalScenery => sceneryNow({ name })!
