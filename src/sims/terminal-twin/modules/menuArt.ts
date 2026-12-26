/**
 * Start screen pictures, one per preset: a render of that scenario by the game itself, `full` behind the menu and `card`
 * on its card. Regenerate with `pnpm run tt:menu-art` whenever the visuals change.
 */
import normal from '../assets/menu/normal.webp?url'
import normalCard from '../assets/menu/normal-card.webp?url'
import peak from '../assets/menu/peak.webp?url'
import peakCard from '../assets/menu/peak-card.webp?url'
import small from '../assets/menu/small.webp?url'
import smallCard from '../assets/menu/small-card.webp?url'
import { SMALL_PRESET_NAME } from '../scenario/presets'

export interface MenuArt {
  full: string
  card: string
}

const DEFAULT_ART: MenuArt = { full: normal, card: normalCard }

const ART: Record<string, MenuArt> = {
  [SMALL_PRESET_NAME]: { full: small, card: smallCard },
  'TTI Algeciras baseline': DEFAULT_ART,
  'TTI Algeciras, peak day': { full: peak, card: peakCard },
}

/** The pictures of a scenario; a test bench, which has none of its own, shows the normal day. */
export const menuArt = (scenario: string): MenuArt => ART[scenario] ?? DEFAULT_ART

export const allMenuArt = (): readonly MenuArt[] => Object.values(ART)
