/**
 * Twin positions: the two 20 ft halves of a place that takes one 40 ft box or two 20s end to end (an STS ground lane,
 * a WTP pad). Pure lookups, no events.
 *
 * A place keeps its own record under its plain id (`STS01-GP1`, `B01-WTP1`) for a box that takes it alone, and one
 * record per half (`STS01-GP1a` aft, `STS01-GP1f` fore, the suffixes of the vessel slot ids) for a pair set down
 * together. Each record has its own box, so one box of a pair can leave while the other stays. The place is free for a
 * new box or pair only when all of its records are.
 *
 * The aft half is the low-X end of a ground lane (SHCs drive +X, so the fore box is the one in front) and the waterside
 * end of a pad (the SHC drives in landside with the fore box in front).
 */
import type { ScenarioConfig } from '../scenario/types'

export type TwinHalf = 'aft' | 'fore'

/** Two 20 ft boxes end to end with the ISO gap between them: the footprint of one 40 ft box (m). */
export const TWIN_FOOTPRINT_M = 12.192

export const halfPlaceId = (placeId: string, half: TwinHalf): string => `${placeId}${half === 'aft' ? 'a' : 'f'}`

/** The place and half of a place id (`half` null for the whole place). */
export function parsePlaceId(id: string): { placeId: string; half: TwinHalf | null } {
  const m = /^(.*\d)([af])$/.exec(id)
  return m ? { placeId: m[1], half: m[2] === 'a' ? 'aft' : 'fore' } : { placeId: id, half: null }
}

interface PlaceRecord {
  containerId: string | null
  claimedBy: string | null
}

/** The box standing on a place (either half of it counts), or null. */
export function placeOccupant(places: Readonly<Record<string, PlaceRecord>>, placeId: string): string | null {
  return (
    places[placeId]?.containerId ??
    places[halfPlaceId(placeId, 'aft')]?.containerId ??
    places[halfPlaceId(placeId, 'fore')]?.containerId ??
    null
  )
}

/** Nothing stands on the place and nothing is on its way to it. */
export function isPlaceFree(places: Readonly<Record<string, PlaceRecord>>, placeId: string): boolean {
  return placeOccupant(places, placeId) === null && places[placeId].claimedBy === null
}

/**
 * True when this crane sets a twin lift down in two lanes, one box after the other. Off unless both the terminal
 * (`quay.twinSeparateLanes`) and the crane (`StsConfig.twinSeparateLanes`) support it.
 */
export function twinInSeparateLanes(config: ScenarioConfig, stsId: string): boolean {
  return config.quay.twinSeparateLanes === true && config.sts.find((s) => s.id === stsId)?.twinSeparateLanes === true
}

/** True when the SHC's spreader can lift two 20 ft boxes standing end to end. */
export function canTwinCarry(config: ScenarioConfig, shcId: string): boolean {
  return config.shcs?.find((s) => s.id === shcId)?.twinCarry === true
}
