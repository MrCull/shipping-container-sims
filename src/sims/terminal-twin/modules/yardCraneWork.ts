/**
 * What happened in the yard so far, as the worker reads it from the event log (`worker/yardCraneWork.ts`). Raw times
 * only; the pages' figures come from `modules/yardCranes.ts`, cut at the time the 3D view shows. Pure types.
 */

/** `stack` and `fetch` work a ship's box, `unload` and `load` a truck, `offTrain` and `toTrain` a train's box (#564); `dig` moves a box that stands on a wanted one. */
export type YardTask = 'stack' | 'fetch' | 'unload' | 'load' | 'offTrain' | 'toTrain' | 'dig'

/** A stretch of a crane's time that was not free: a job, or stepping aside for the block's other crane (`clear`). */
export interface YardSpan {
  task: YardTask | 'clear'
  fromS: number
  /** When the crane was free again; null while it is still at it. */
  toS: number | null
  /** The rest is null when it steps aside. */
  jobId: string | null
  boxId: string | null
  truckId: string | null
  /** The box it digs for (`dig` only). */
  forBoxId: string | null
}

export interface YardCraneLog {
  spans: YardSpan[]
  /** When each dug-out box was set down in its new place. The one count behind every "digging lifts" figure. */
  digTimes: number[]
}

/** A truck's stay in a truck bay of a block (LSTP). Null until it happens. */
export interface TruckStay {
  truckId: string
  blockId: string
  stallId: string
  /** The bay was kept for it, it stood there, its last box was done, it drove out. */
  keptS: number
  atS: number | null
  doneS: number | null
  leftS: number | null
}

export interface YardLog {
  /** Per block, when boxes were stacked and taken out for good; digging is neither. */
  flows: Map<string, { ins: number[]; outs: number[] }>
  stays: TruckStay[]
  /** Per ship, when it was made fast and when its work was done. */
  berthed: Map<string, { fromS: number; toS: number | null }>
  /** When an empty was given to a ship: before that no ship wanted it. */
  givenAt: Map<string, number>
  /** When the truck that collects a box came to the gate: it was given that box then. */
  truckCameAt: Map<string, number>
  cranes: Map<string, YardCraneLog>
  /** When each truck was through the gate, and the boxes trucks collect beside the gate (#577): ready once they stand on the block's landside place. */
  truckInAt: Map<string, number>
  /** The truck that brings or collects each box: a crane's job on a landside ground place does not name it. */
  truckOf: Map<string, string>
  truckBoxes: { blockId: string; truckId: string; readyS: number }[]
  /** When a shuttle set a box down at a block's ground place, and when a truck stood in its bay: from then on a crane can work it. */
  padAt: Map<string, number>
  stallAt: Map<string, number>
  /** When a quay crane got a place on the quay for a box: from then on it is fetched. */
  calledAt: Map<string, number>
  /** Per job, the boxes that had to be dug out first. */
  digs: Map<string, { t: number; boxIds: string[] }>
  /** Job numbers count up, so a job existed by the first time its number or a higher one was seen. Both rise. */
  numbers: { n: number; t: number }[]
}

export const jobNumber = (jobId: string): number => Number(jobId.slice(1))
