/**
 * Start screen pictures, one per scenario: a render of it by the game itself, `full` behind the menu and `card` on its card. Regenerate with `pnpm run tt:menu-art` whenever the visuals change.
 */
import londonGatewayNormal from '../assets/menu/london-gateway-normal.webp?url'
import londonGatewayNormalCard from '../assets/menu/london-gateway-normal-card.webp?url'
import londonGatewayPeak from '../assets/menu/london-gateway-peak.webp?url'
import londonGatewayPeakCard from '../assets/menu/london-gateway-peak-card.webp?url'
import normal from '../assets/menu/normal.webp?url'
import normalCard from '../assets/menu/normal-card.webp?url'
import peak from '../assets/menu/peak.webp?url'
import peakCard from '../assets/menu/peak-card.webp?url'
import small from '../assets/menu/small.webp?url'
import smallCard from '../assets/menu/small-card.webp?url'
import tti2028Normal from '../assets/menu/tti-2028-normal.webp?url'
import tti2028NormalCard from '../assets/menu/tti-2028-normal-card.webp?url'
import tti2028Peak from '../assets/menu/tti-2028-peak.webp?url'
import tti2028PeakCard from '../assets/menu/tti-2028-peak-card.webp?url'
import { placeOf } from './catalogue'

export interface MenuArt {
  full: string
  card: string
}

const DEFAULT_ART: MenuArt = { full: normal, card: normalCard }

/** By terminal, version and day. */
const ART: Record<string, MenuArt> = {
  'tti-algeciras/today/normal-day': DEFAULT_ART,
  'tti-algeciras/today/peak-day': { full: peak, card: peakCard },
  'tti-algeciras/2028/normal-day': { full: tti2028Normal, card: tti2028NormalCard },
  'tti-algeciras/2028/peak-day': { full: tti2028Peak, card: tti2028PeakCard },
  'london-gateway/today/normal-day': { full: londonGatewayNormal, card: londonGatewayNormalCard },
  'london-gateway/today/peak-day': { full: londonGatewayPeak, card: londonGatewayPeakCard },
  'small/today/normal-day': { full: small, card: smallCard },
}

/** The pictures of a scenario; null when none were made for it. */
export function ownMenuArt(preset: string): MenuArt | null {
  const place = placeOf(preset)
  return place && (ART[`${place.terminal.id}/${place.version.id}/${place.scenario.day}`] ?? null)
}

/** The pictures of a scenario; a test bench, which has none of its own, shows the normal day. */
export const menuArt = (preset: string): MenuArt => ownMenuArt(preset) ?? DEFAULT_ART
