/**
 * The truck places beside the gate and the shuttle carriers that serve them (#577), as the gatehouse shows them. The reader
 * runs beside the engine; `placesNow` cuts its records at the display time. Pure, read-only.
 */
import { isLandPadId, type EngineEvent } from '../engine'

/** A stretch of a carrier's time, until the next one starts. */
export interface CarrierSpan {
  fromS: number
  /** Fetching an empty-handed trip to a box, carrying one, or without a job. */
  state: 'fetch' | 'carry' | 'free'
  truckId: string | null
  boxId: string | null
  /** The block the box goes to or comes from. */
  blockId: string | null
  /** Off a truck, to the yard. */
  toYard: boolean
}

/** A truck's stay on a place: kept for it, standing there, its last box done. */
export interface PlaceStay {
  placeId: string
  truckId: string
  keptS: number
  atS: number | null
  doneS: number | null
}

export interface TruckPlacesData {
  places: string[]
  carriers: { id: string; spans: CarrierSpan[] }[]
  stays: PlaceStay[]
}

export interface TruckPlaceNow {
  id: string
  /** The truck that has the place, and since when it stands there (null: it is on its way). */
  truck: { id: string; atS: number | null } | null
}

export interface TruckPlacesNow {
  places: TruckPlaceNow[]
  carriers: ({ id: string } & CarrierSpan)[]
}

export const blockOfPad = (padId: string): string => padId.slice(0, padId.lastIndexOf('-'))

const FREE = { state: 'free', truckId: null, boxId: null, blockId: null, toYard: false } as const

export function createTruckPlacesReader(places: string[], carrierIds: string[]) {
  const data: TruckPlacesData = { places, carriers: carrierIds.map((id) => ({ id, spans: [{ fromS: 0, ...FREE }] })), stays: [] }
  const byId = new Map(data.carriers.map((c) => [c.id, c.spans]))
  const stay = new Map<string, PlaceStay>()
  return {
    data,
    take(e: EngineEvent): void {
      switch (e.type) {
        case 'TruckStallAssigned': {
          const s: PlaceStay = { placeId: e.payload.stallId, truckId: e.payload.truckId, keptS: e.t, atS: null, doneS: null }
          stay.set(s.truckId, s)
          data.stays.push(s)
          break
        }
        case 'TruckAtStall':
          stay.get(e.payload.truckId)!.atS = e.t
          break
        case 'TruckInterchangeDone':
          stay.get(e.payload.truckId)!.doneS = e.t
          break
        case 'LandCarrierAssigned':
          byId.get(e.payload.carrierId)!.push({ fromS: e.t, state: 'fetch', truckId: e.payload.truckId, boxId: e.payload.containerId, blockId: blockOfPad(e.payload.padId), toYard: e.payload.kind === 'drop' })
          break
        case 'LandCarrierPicked': {
          const spans = byId.get(e.payload.carrierId)!
          spans.push({ ...spans[spans.length - 1], fromS: e.t, state: 'carry', toYard: !isLandPadId(e.payload.from) })
          break
        }
        case 'LandCarrierDropped':
          byId.get(e.payload.carrierId)!.push({ fromS: e.t, ...FREE })
          break
      }
    },
  }
}

const by = (s: number | null, nowS: number): boolean => s !== null && s <= nowS

export function placesNow(data: TruckPlacesData, nowS: number): TruckPlacesNow {
  const here = new Map(data.stays.filter((s) => by(s.keptS, nowS) && !by(s.doneS, nowS)).map((s) => [s.placeId, s]))
  return {
    places: data.places.map((id) => {
      const s = here.get(id)
      return { id, truck: s ? { id: s.truckId, atS: by(s.atS, nowS) ? s.atS : null } : null }
    }),
    carriers: data.carriers.map(({ id, spans }) => {
      let i = spans.length - 1
      while (i > 0 && spans[i].fromS > nowS) i--
      return { id, ...spans[i] }
    }),
  }
}
