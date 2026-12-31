/** The machines that serve trucks beside the gate (#577) and trains (#564) on the all equipment page: what each does now and how much it did. Pure. */
import { t } from '../i18n/messages'
import type { TrainsData } from './trains'
import { placesNow, type TruckPlacesData, type TruckPlacesNow } from './truckPlaces'

type Carrier = TruckPlacesNow['carriers'][number]

export interface LandMachines {
  carriers: (Carrier & {
    /** Share of the period on a job, driving to the box included (0 to 1). */
    busy: number
    boxesHour: number
  })[]
  stackers: { id: string; carrying: string | null; boxesHour: number }[]
}

export function landMachines(places: TruckPlacesData, trains: Pick<TrainsData, 'stackers'> | null, nowS: number, periodS: number): LandMachines {
  const fromS = nowS - periodS
  return {
    carriers: placesNow(places, nowS).carriers.map((c, k) => {
      const { spans } = places.carriers[k]
      let busyS = 0
      let boxesHour = 0
      spans.forEach((s, i) => {
        const endS = Math.min(nowS, spans[i + 1]?.fromS ?? Infinity)
        if (s.state !== 'free') busyS += Math.max(0, endS - Math.max(fromS, s.fromS))
        // a carry ends with the box set down
        if (s.state === 'carry' && spans[i + 1] && spans[i + 1].fromS <= nowS && spans[i + 1].fromS > nowS - 3600) boxesHour++
      })
      return { ...c, busy: periodS > 0 ? busyS / periodS : 0, boxesHour }
    }),
    stackers: (trains?.stackers ?? []).map((s) => ({ id: s.id, carrying: s.carrying, boxesHour: s.liftsHour })),
  }
}

/** What a shuttle beside the gate is doing, by the way its box goes. */
export function carrierDoing(c: Carrier): string {
  if (c.state === 'free') return t('gatehouse.places.free')
  if (c.truckId === null) return t(`gatehouse.places.${c.state}.${c.toYard ? 'offTrain' : 'toTrain'}`, { block: c.blockId ?? '' })
  return t(`gatehouse.places.${c.state}.${c.toYard ? 'toYard' : 'toTruck'}`, { block: c.blockId ?? '', truck: c.truckId })
}
