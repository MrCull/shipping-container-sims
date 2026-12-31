/**
 * The scenario this device started last, so the start screen opens on it (localStorage: a per-viewer convenience, every
 * access is guarded, so a blocked storage just forgets). A name the catalogue no longer has counts as nothing stored.
 */
import { placeOf } from '../terminals/catalogue'

export const LAST_SCENARIO_KEY = 'terminal-twin.lastScenario'

export function readLastScenario(storage: Storage | null): string | null {
  try {
    const name = storage?.getItem(LAST_SCENARIO_KEY) ?? null
    return name !== null && placeOf(name) ? name : null
  } catch {
    return null
  }
}

/** Remembers a terminal's scenario; a test bench is not a place to come back to. */
export function writeLastScenario(storage: Storage | null, name: string): void {
  if (!placeOf(name)) return
  try {
    storage?.setItem(LAST_SCENARIO_KEY, name)
  } catch {
    /* storage blocked: the choice just does not persist */
  }
}
