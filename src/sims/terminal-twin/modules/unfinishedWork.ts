/**
 * What a run left unfinished when it stopped (#637), from the final KPI report. Counts at the end time, not totals over
 * the measured period. A part the terminal does not have is null, so it never reads as zero.
 */
import type { KpiReport } from '../engine'

export interface UnfinishedWork {
  /** Ships that have arrived (at anchor or at the quay) and not left. */
  ships: number
  /** Trains of the report that are not ready to leave. */
  trains: number | null
  /** Road trucks: in the queue at the gate, and past it (at the kiosk, on the terminal or driving out). */
  trucks: { queued: number; past: number } | null
}

export function unfinishedWork(kpis: Pick<KpiReport, 'vessels' | 'rail' | 'landside'>): UnfinishedWork {
  const { rail, landside } = kpis
  return {
    ships: Object.values(kpis.vessels).filter((v) => v.arrivedAtS !== null && v.departedAtS === null).length,
    trains: rail ? Object.values(rail.trains).filter((k) => k.readyS === null).length : null,
    // `trucksInside` counts every road truck that is here, the queue included
    trucks: landside ? { queued: landside.gateQueue, past: landside.trucksInside - landside.gateQueue } : null,
  }
}
