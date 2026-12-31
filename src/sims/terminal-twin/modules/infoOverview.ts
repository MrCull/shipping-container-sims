/**
 * The figures of the terminal overview, the Dashboard's front page (#518): ships, machines, yard and trucks at one time.
 * Pure: `collectOverview` runs in the worker and puts together what the functions behind the other pages say, so a figure
 * is the same here and there. Counts only what has happened by `nowS`, the time the 3D view shows (the engine is ahead).
 */
import { hasLandside, type SimQuery } from '../engine'
import type { ScenarioConfig } from '../scenario/types'
import type { CraneLog } from './craneWork'
import { buildGateBook, type GateBookData, type GateRow } from './gateBookings'
import type { EquipmentData } from './infoEquipment'
import { lastHours } from './infoPeriod'
import { collectTrains, currentTrain, type TrainView } from './trains'
import { collectVesselStatusInput } from './vesselStatus'
import { totalDigs, yardFill, type YardData } from './yardBlocks'

export interface OverviewShip {
  id: string
  name: string
  /** `quay`: it has a berth (tying up and casting off included). `anchor`: it is here and waits for one. */
  at: 'quay' | 'anchor'
  /** Boxes to move on and off it, and how many are done. */
  boxes: number
  done: number
  /** The quay cranes working it now. */
  cranes: string[]
}

export interface OverviewData {
  nowS: number
  periodS: number
  equipment: EquipmentData
  /** Ships at the quay, then those at anchor, each in order of arrival. */
  ships: OverviewShip[]
  /** Ships that have not arrived yet, and those that have left. */
  shipsToCome: number
  shipsGone: number
  /** `fill` from 0 to 1; `toDig` of the `wanted` boxes have others in the way. Null without a yard. */
  yard: { fill: number; wanted: number; toDig: number } | null
  /** Trucks now, the average visit since the start, and trucks leaving in each of the last whole hours. Null without trucks. */
  /** The train at the track or the next to come (#564), and how many are still to come after it. Null without trains. */
  train: { view: TrainView; stackers: string[]; toCome: number } | null
  gate: { queue: number; inside: number; visitS: number | null; hourlyOut: number[] } | null
}

/** Boxes set down on or off a ship by all its cranes up to `nowS`. */
const boxesDone = (logs: Iterable<CraneLog>, vesselId: string, nowS: number): number =>
  [...logs].reduce((n, log) => n + log.calls.filter((c) => c.vesselId === vesselId).reduce((m, c) => m + log.moveTimes.slice(c.moves[0], c.moves[1] ?? undefined).filter((s) => s <= nowS).length, 0), 0)

/** Trucks that drove out in each of the last whole hours, oldest first. */
export const trucksOut = (rows: readonly Pick<GateRow, 'outS'>[], nowS: number): number[] =>
  lastHours(nowS).map(({ fromS, toS }) => rows.filter((r) => r.outS !== null && r.outS > fromS && r.outS <= toS).length)

function gateOf(book: GateBookData, nowS: number): OverviewData['gate'] {
  const { rows, totals } = buildGateBook(book, nowS)
  return { queue: totals.stages.gate, inside: totals.stages.inside, visitS: totals.meanTotalS, hourlyOut: trucksOut(rows, nowS) }
}

export function collectOverview(q: SimQuery, config: ScenarioConfig, equipment: EquipmentData, yard: YardData | null, book: GateBookData, logs: ReadonlyMap<string, CraneLog>): OverviewData {
  const { nowS, periodS } = equipment
  const by = (s: number | null): boolean => s !== null && s <= nowS
  const calls = config.vessels.map((v) => ({ v, call: q.vessel(v.id) }))
  const here = calls.filter(({ call }) => by(call.arrivedAt) && !by(call.departedAt)).sort((a, b) => a.call.arrivedAt! - b.call.arrivedAt!)
  const ships = here.map(({ v, call }): OverviewShip => ({
    id: v.id,
    name: v.name ?? v.id,
    at: by(call.berthAllocatedAt) ? 'quay' : 'anchor',
    boxes: collectVesselStatusInput(q, config, v.id).moves.total,
    done: boxesDone(logs.values(), v.id, nowS),
    cranes: equipment.quay?.cranes.filter((c) => c.vesselId === v.id).map((c) => c.id) ?? [],
  }))
  const trains = config.rail ? collectTrains(q, config, nowS) : null
  const current = trains && currentTrain(trains)
  return {
    nowS,
    periodS,
    equipment,
    train: trains && current ? { view: current, stackers: trains.stackers.map((s) => s.id), toCome: trains.trains.filter((x) => x.arriveS > current.arriveS).length } : null,
    ships: [...ships.filter((s) => s.at === 'quay'), ...ships.filter((s) => s.at === 'anchor')],
    shipsToCome: calls.filter(({ call }) => !by(call.arrivedAt)).length,
    shipsGone: calls.filter(({ call }) => by(call.departedAt)).length,
    yard: yard && { fill: yardFill(yard.blocks), ...totalDigs(yard.blocks) },
    gate: hasLandside(config) ? gateOf(book, nowS) : null,
  }
}
