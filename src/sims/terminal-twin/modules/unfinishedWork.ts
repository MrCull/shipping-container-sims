/**
 * What a run left unfinished when it stopped (#637), from the final KPI report. Counts at the end time, not totals over
 * the measured period. A part the terminal does not have is null, so it never reads as zero.
 */
import type { KpiReport, TruckState } from '../engine'

export interface UnfinishedWork {
  /** Ships that have arrived (at anchor or at the quay) and not left. */
  ships: number
  /** Trains of the report that are not ready to leave. */
  trains: number | null
  /** Road trucks: in the queue at the gate, and past it (at the kiosk, on the terminal or driving to the out gate). */
  trucks: { queued: number; past: number } | null
}

/** Trucks through the out gate that are still driving off: their visit is over, but the KPI report counts them as here. */
export const trucksLeaving = (trucks: readonly Pick<TruckState, 'plan' | 'tractor'>[]): number => trucks.filter((x) => !x.tractor && x.plan[0]?.type === 'TruckDeparted').length

export function unfinishedWork(kpis: Pick<KpiReport, 'vessels' | 'rail' | 'landside'>, leaving: number): UnfinishedWork {
  const { rail, landside } = kpis
  return {
    ships: Object.values(kpis.vessels).filter((v) => v.arrivedAtS !== null && v.departedAtS === null).length,
    trains: rail ? Object.values(rail.trains).filter((k) => k.readyS === null).length : null,
    // `trucksInside` counts every road truck in the model: the queue, and those already out of the gate
    trucks: landside ? { queued: landside.gateQueue, past: landside.trucksInside - landside.gateQueue - leaving } : null,
  }
}
