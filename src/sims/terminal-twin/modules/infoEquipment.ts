/**
 * The figures of the all equipment page (info window, #517): the three type pages' own data side by side, and the little
 * that joins them. Pure. Nothing is counted here: every figure comes from the functions behind the type pages.
 */
import type { MachineKind } from './infoPages'
import type { LandMachines } from './landMachines'
import { totalHourly as shuttlesHourly, type ShuttlesData } from './shuttles'
import { totalHourly as quayHourly, type NextBox, type QuayCranesData } from './quayCranes'
import { totalYardHourly, worksJob, type YardCrane, type YardCranesData } from './yardCranes'

/** The three pages' data at one time; null for a type the scenario does not have. */
export interface EquipmentData {
  nowS: number
  /** Length of the period, the same for all three. */
  periodS: number
  quay: QuayCranesData | null
  shuttles: ShuttlesData | null
  yard: YardCranesData | null
  /** The shuttles for trucks and trains and the reach stackers, where trucks are served beside the gate (#577). */
  land?: LandMachines
}

export interface WaitingCrane {
  id: string
  waitS: number
  /** The box it waits for. */
  box: NextBox | null
}

/** The quay cranes that stand waiting for a box now, longest first. */
export const waitingCranes = ({ nowS, cranes }: QuayCranesData): WaitingCrane[] =>
  cranes
    .flatMap((c) => (c.now?.activity === 'box' ? [{ id: c.id, waitS: nowS - c.now.sinceS, box: c.next[0] ?? null }] : []))
    .sort((a, b) => b.waitS - a.waitS)

export interface YardCause {
  crane: YardCrane
  /** `dig`: getting boxes off it. `fetch`: has it, or is on its way to it. `other`: busy with something else first. */
  doing: 'dig' | 'fetch' | 'other'
}

/** What the yard crane that has to bring a box is doing, or null when the box is not in the yard or no crane is at work. */
export function yardCause(box: NextBox, yard: YardCranesData): YardCause | null {
  if (box.at !== 'yardSlot' && box.at !== 'asc') return null
  const cranes = yard.cranes.filter((c) => c.blockId === box.holderId)
  const digs = cranes.find((c) => c.now.forBoxId === box.id)
  if (digs) return { crane: digs, doing: 'dig' }
  const fetches = cranes.find((c) => c.now.boxId === box.id)
  if (fetches) return { crane: fetches, doing: 'fetch' }
  const busy = cranes.find((c) => worksJob(c.end, { task: 'fetch' }) && c.now.task !== null)
  return busy ? { crane: busy, doing: 'other' } : null
}

export interface WorkDone {
  kind: MachineKind
  /** Boxes moved or carried, or yard crane jobs, in the last hour (since the start before that). */
  total: number
  /** The same per machine, over those that had work in that hour; null when none had. */
  each: number | null
}

export function workDone({ quay, shuttles, yard }: EquipmentData): WorkDone[] {
  const row = (kind: MachineKind, machines: readonly { hourly: (number | null)[] }[], hourly: (number | null)[]): WorkDone => {
    const last = hourly.length - 1
    const total = hourly[last] ?? 0
    const atWork = machines.filter((m) => m.hourly[last] !== null).length
    return { kind, total, each: atWork > 0 ? total / atWork : null }
  }
  return [
    ...(quay ? [row('sts', quay.cranes, quayHourly(quay.cranes))] : []),
    ...(shuttles ? [row('shc', shuttles.shuttles, shuttlesHourly(shuttles.shuttles))] : []),
    ...(yard ? [row('asc', yard.cranes, totalYardHourly(yard.cranes, 'hourly'))] : []),
  ]
}
