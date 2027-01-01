/** The trains of an experiment's replicates, compared one by one (#655): a mean hides a train that one config never got ready. Runs in Node and in the browser. */
import type { KpiReport, TrainState } from '../engine'

/** One train of the measured period, as a replicate left it. */
export interface TrainOutcome {
  trainId: string
  /** How long after its time in the timetable it stood at its track (s). Its deadline moved by as much, so `spareS` does not show it. */
  arrivalDelayS: number
  /** Ready before its (moved) deadline by this much, below 0 when late (s); null while it is not ready, its last checks included. */
  spareS: number | null
  /** Bookings that missed it: not boxes, and not a measure of how late it is. */
  missed: number
}

export function trainOutcomes(rail: KpiReport['rail'], trains: readonly Pick<TrainState, 'id' | 'arriveS' | 'arrivedAt'>[]): TrainOutcome[] {
  return trains.flatMap(({ id, arriveS, arrivedAt }) => {
    const k = rail?.trains[id]
    return k && arrivedAt !== null ? [{ trainId: id, arrivalDelayS: Math.max(0, arrivedAt - arriveS), spareS: k.spareS, missed: k.missed }] : []
  })
}

/** One train of one seed on both sides; null where it did not arrive in the measured period. */
export interface TrainPair {
  config: string
  seed: number
  trainId: string
  baseline: TrainOutcome | null
  challenger: TrainOutcome | null
}

/** Every train of the seeds whose two runs are both valid, by seed and train. Leave `trains` out for a run that is not valid; a run without rail has none either. */
export function pairTrains({ configs, baseline, seeds, replicates }: {
  configs: readonly string[]
  baseline: string
  seeds: readonly number[]
  replicates: readonly { config: string; seed: number; trains?: readonly TrainOutcome[] }[]
}): TrainPair[] {
  const of = (config: string, seed: number) => replicates.find((r) => r.config === config && r.seed === seed)?.trains
  return configs.filter((c) => c !== baseline).flatMap((config) =>
    seeds.flatMap((seed) => {
      const [a, b] = [of(baseline, seed), of(config, seed)]
      if (!a || !b) return []
      const ids = [...new Set([...a, ...b].map((t) => t.trainId))].sort()
      const find = (side: readonly TrainOutcome[], id: string) => side.find((t) => t.trainId === id) ?? null
      return ids.map((trainId) => ({ config, seed, trainId, baseline: find(a, trainId), challenger: find(b, trainId) }))
    }),
  )
}
