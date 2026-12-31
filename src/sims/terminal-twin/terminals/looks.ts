/**
 * The scenery of each terminal, loaded when it is first needed, so that another terminal does not grow the first download.
 * Browser and 3D code only (it brings `three`): data readers use `catalogue.ts`. A terminal not listed gets the generic coastline.
 */
import { GENERIC_SCENERY } from '../modules/backdrop'
import type { ScenarioConfig } from '../scenario/types'
import { terminalOf } from './catalogue'
import type { TerminalScenery } from './sceneryTypes'

type Sited = Pick<ScenarioConfig, 'name' | 'site'>

const LOADERS: Record<string, () => Promise<TerminalScenery>> = {
  'tti-algeciras': () => import('./tti-algeciras/scenery').then((m) => m.TTI_SCENERY),
  'london-gateway': () => import('./london-gateway/scenery').then((m) => m.LONDON_GATEWAY_SCENERY),
}

const loaded = new Map<string, TerminalScenery>()
const idOf = (config: Sited): string => terminalOf(config)?.id ?? ''

/** The scenery a config is drawn with, if it is here already; null while `loadScenery` has to fetch it. */
export function sceneryNow(config: Sited): TerminalScenery | null {
  const id = idOf(config)
  return LOADERS[id] ? (loaded.get(id) ?? null) : GENERIC_SCENERY
}

/** Fetches the scenery of a config's terminal. If that fails (offline, or a new release replaced the file) the coastline stands in. */
export async function loadScenery(config: Sited): Promise<TerminalScenery> {
  const now = sceneryNow(config)
  if (now) return now
  const id = idOf(config)
  const scenery = await LOADERS[id]!().catch((error: unknown) => {
    console.warn(`Terminal scenery "${id}" did not load:`, error)
    return GENERIC_SCENERY
  })
  loaded.set(id, scenery)
  return scenery
}
