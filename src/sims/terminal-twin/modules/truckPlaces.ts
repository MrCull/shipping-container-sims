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
  /** Null while it is free, and for a train's box (#564). */
  truckId: string | null
  boxId: string | null
  /** The block the box goes to or comes from. */
  blockId: string | null
  /** Off a truck or a train, to the yard. */
  toYard: boolean
}

/**
 * What a truck waits for next. Its own box first (`drop`): a free shuttle, or the one on its way. Then the box it collects:
 * its turn in the block, the boxes above it, the yard crane that brings it out, a shuttle, or the shuttle that carries it.
 */
export type TruckWait = 'drop.shuttle' | 'drop.coming' | 'pick.turn' | 'pick.dig' | 'pick.crane' | 'pick.shuttle' | 'pick.coming'

export interface TruckStep {
  fromS: number
  wait: TruckWait
  blockId: string | null
}

/** A truck's stay on a place: kept for it, standing there, its last box done. */
export interface PlaceStay {
  placeId: string
  truckId: string
  keptS: number
  atS: number | null
  doneS: number | null
  /** What it waited for, from its arrival at the gate on. */
  steps: TruckStep[]
}

/** A box a carrier has set down, for a truck or for a train. */
export interface CarrierMove {
  atS: number
  by: 'truck' | 'train'
  boxId: string
}

export interface TruckPlacesData {
  places: string[]
  moves: CarrierMove[]
  carriers: { id: string; spans: CarrierSpan[] }[]
  stays: PlaceStay[]
}

export interface TruckPlaceNow {
  id: string
  /** The truck that has the place, and since when it stands there (null: it is on its way). */
  truck: { id: string; atS: number | null; step: TruckStep | null } | null
}

export interface TruckPlacesNow {
  places: TruckPlaceNow[]
  carriers: ({ id: string } & CarrierSpan)[]
  /** Up to now, in order. */
  moves: CarrierMove[]
}

export const blockOfPad = (padId: string): string => padId.slice(0, padId.lastIndexOf('-'))

const FREE = { state: 'free', truckId: null, boxId: null, blockId: null, toYard: false } as const

export function createTruckPlacesReader(places: string[], carrierIds: string[]) {
  const data: TruckPlacesData = { places, moves: [], carriers: carrierIds.map((id) => ({ id, spans: [{ fromS: 0, ...FREE }] })), stays: [] }
  const byId = new Map(data.carriers.map((c) => [c.id, c.spans]))
  const stay = new Map<string, PlaceStay>()
  interface Leg {
    truckId: string
    drop: boolean
    done: boolean
    wait: TruckWait
    blockId: string | null
  }
  const legs = new Map<string, Leg>()
  const trucks = new Map<string, { legs: Leg[]; steps: TruckStep[] }>()

  /** The leg of a box changed: note what its truck waits for now, if that is something else. */
  function moved(boxId: string, atS: number, change: Partial<Leg>): void {
    const leg = legs.get(boxId)
    if (!leg || leg.done) return
    Object.assign(leg, change)
    const truck = trucks.get(leg.truckId)!
    const next = truck.legs.find((l) => l.drop && !l.done) ?? truck.legs.find((l) => !l.done)
    const last = truck.steps[truck.steps.length - 1]
    if (next && (last?.wait !== next.wait || last.blockId !== next.blockId)) truck.steps.push({ fromS: atS, wait: next.wait, blockId: next.blockId })
  }

  return {
    data,
    take(e: EngineEvent): void {
      switch (e.type) {
        case 'TruckArrived': {
          const own = e.payload.legs.map((l): Leg => ({ truckId: e.payload.truckId, drop: l.kind === 'drop', done: false, wait: l.kind === 'drop' ? 'drop.shuttle' : 'pick.turn', blockId: null }))
          trucks.set(e.payload.truckId, { legs: own, steps: [] })
          e.payload.legs.forEach((l, i) => legs.set(l.containerId, own[i]))
          for (const l of e.payload.legs) moved(l.containerId, e.t, {})
          break
        }
        case 'RehandleRequired':
          moved(e.payload.containerId, e.t, { wait: 'pick.dig', blockId: e.payload.blockId })
          break
        case 'AscJobAssigned':
          if (!e.payload.rehandle) moved(e.payload.containerId, e.t, { wait: 'pick.crane', blockId: e.payload.blockId })
          break
        case 'AscDroppedAtWtp':
          moved(e.payload.containerId, e.t, { wait: 'pick.shuttle' })
          break
        case 'TruckStallAssigned': {
          const s: PlaceStay = { placeId: e.payload.stallId, truckId: e.payload.truckId, keptS: e.t, atS: null, doneS: null, steps: trucks.get(e.payload.truckId)?.steps ?? [] }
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
          moved(e.payload.containerId, e.t, { wait: e.payload.kind === 'drop' ? 'drop.coming' : 'pick.coming', blockId: blockOfPad(e.payload.padId) })
          break
        case 'LandCarrierPicked': {
          const spans = byId.get(e.payload.carrierId)!
          spans.push({ ...spans[spans.length - 1], fromS: e.t, state: 'carry', toYard: !isLandPadId(e.payload.from) })
          if (!isLandPadId(e.payload.from)) moved(e.payload.containerId, e.t, { done: true })
          break
        }
        case 'LandCarrierDropped':
          data.moves.push({ atS: e.t, by: e.payload.truckId === null ? 'train' : 'truck', boxId: e.payload.containerId })
          byId.get(e.payload.carrierId)!.push({ fromS: e.t, ...FREE })
          moved(e.payload.containerId, e.t, { done: true })
          legs.delete(e.payload.containerId)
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
      return { id, truck: s ? { id: s.truckId, atS: by(s.atS, nowS) ? s.atS : null, step: s.steps.filter((x) => x.fromS <= nowS).pop() ?? null } : null }
    }),
    carriers: data.carriers.map(({ id, spans }) => {
      let i = spans.length - 1
      while (i > 0 && spans[i].fromS > nowS) i--
      return { id, ...spans[i] }
    }),
    moves: data.moves.filter((m) => m.atS <= nowS),
  }
}
