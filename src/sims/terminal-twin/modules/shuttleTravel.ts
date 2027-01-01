/** How far the quay's shuttle carriers drove empty (#647). Carriers and tractors of the land side are not in these series. Pure TS. */
import type { HeadlineKpis, KpiSeriesReport } from '../engine'

export interface ShuttleTravel {
  emptyM: number
  /** Completed trips: one with two boxes counts once. */
  trips: number
  /** Metres empty per completed trip over the whole fleet; null before the first. */
  perTripM: number | null
  /** Mean over the carriers of each one's empty share (0 to 1). */
  meanEmptyShare: number | null
}

/** Null without shuttle carriers. */
export function shuttleTravel(series: KpiSeriesReport, headline: Pick<HeadlineKpis, 'shcEmptyDistanceM' | 'shcEmptyTravelRatio'>): ShuttleTravel | null {
  const emptyM = headline.shcEmptyDistanceM
  if (emptyM === null) return null
  const trips = Object.values(series.series['shc.jobs']?.entities ?? {}).reduce((n, e) => n + (e.total ?? 0), 0)
  return { emptyM, trips, perTripM: trips > 0 ? emptyM / trips : null, meanEmptyShare: headline.shcEmptyTravelRatio }
}
