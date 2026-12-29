/**
 * What the yard cranes have done so far, as the worker reads it from the event log (`worker/yardCraneWork.ts`). Raw times
 * only; the pages' figures come from `modules/yardCranes.ts`, cut at the time the 3D view shows. Pure types.
 */

/** `stack` and `fetch` work a ship's box, `unload` and `load` a truck; `dig` moves a box that stands on a wanted one. */
export type YardTask = 'stack' | 'fetch' | 'unload' | 'load' | 'dig'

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

export interface YardLog {
  cranes: Map<string, YardCraneLog>
  /** When a shuttle set a box down at a WSTP, and when a truck stood in its bay: from then on a crane can work it. */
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
