/**
 * The figures of the yard pages (info window): what stands in each block, which boxes the ships at the quay want and what is
 * in their way, and how long the block kept quay cranes waiting. Pure: `collectYard` runs in the worker over the yard log
 * (`worker/yardCraneWork.ts`), the quay crane logs and the engine state, and shows the yard as it stood at `nowS`, the time of
 * the 3D view (the engine runs ahead of it): a box is where its custody history had it then.
 */
import { BAYS_PER_RACK, blockCells, firstRackBay, blockersOf, isRailTractorId, landCarrierGraphOf, parsePlaceId, parseYardSlotId, wtpPadLayout, yardBoxView, yardGroupKey, type ContainerState, type DigCounts, type SimQuery, type YardSlotState } from '../engine'
import { leavesBy, type CarrierKind } from './carrierKind'
import { compareKeys, loadSequenceKey } from '../scenario/exportYard'
import type { ScenarioConfig } from '../scenario/types'
import type { CraneLog } from './craneWork'
import { loadTimes } from './loadTimes'
import { lastHours, lastWhere, PERIOD_S } from './infoPeriod'
import { blockWaits, waitingForYard } from './quayCranes'
import { sortRows } from './tableSort'
import type { YardLog } from './yardCraneWork'
import { collectYardCranes, totalYardHourly, type YardCranesData } from './yardCranes'

const NEXT_BOXES = 5
/** [A] A truck has its box this long after it came to the gate, about the average visit on the peak day (17 min). */
const TRUCK_COLLECTS_S = 1200

export const BOX_KINDS = ['import', 'export', 'transhipment', 'empty'] as const
export type BoxKind = (typeof BOX_KINDS)[number]

/** A box in its stack; a 40 ft box (`span` 2) also covers the next bay. */
export interface YardBox {
  id: string
  bay: number
  row: number
  tier: number
  span: 1 | 2
  kind: BoxKind
  /** Since when it stands in the yard (negative: before the start). */
  sinceS: number
  /** Boxes that must be moved to reach it, less those that leave before it anyway; null when no ship at the quay wants it. */
  inWay: number | null
  /** Those boxes, and the ship that wants it. */
  over: string[]
  vesselId: string | null
  /** What takes it away, and its train. */
  leavesBy: CarrierKind
  trainId: string | null
}

export interface DigBox {
  id: string
  inWay: number
  vesselId: string
  stsId: string | null
  /** Its bay is one that its quay crane loads now or next; else it is wanted later. */
  called: boolean
}

export interface YardBlock {
  id: string
  bays: number
  /** Reefer racks at the truck end. */
  reeferRacks: number
  rows: number
  tiers: number
  boxes: YardBox[]
  /** Share of the places taken (0 to 1). */
  fill: number
  /** Boxes stacked, and boxes taken out, in the last hour; digging is neither. */
  inHour: number
  outHour: number
  /** Boxes wanted by ships at the quay, those with boxes in their way, those of them called for, and the boxes in the way. */
  wanted: number
  toDig: number
  calledToDig: number
  lifts: number
  /** Boxes the next train takes from here, and those of them with others on top (#564). */
  forTrain: number
  trainToDig: number
  /** Boxes the trains after it take from here. */
  forLaterTrains: number
  /** The next boxes to dig out, those called for first. */
  next: DigBox[]
  /** Seconds quay cranes stood waiting for boxes from here: in the period, and in each of the last whole hours. */
  waitS: number
  hourlyWaitS: number[]
  /** Quay cranes that wait for a box from here now. */
  waitingSts: string[]
  /** Digging lifts in each of the last whole hours; null for an hour in which its cranes had no work. */
  hourlyDigs: (number | null)[]
  /** Boxes that stand on another box, and how many of them on one of their own kind. */
  onTop: number
  onOwnKind: number
  /** The WSTP: per pad, whether a box stands there. */
  pads: boolean[]
  /** Pads side by side in one row (`pads` runs row by row, the one nearest the quay first). */
  padsPerRow: number
  /** The LSTP: per truck bay, the truck that has it and since when it stands there (null: it is on its way). */
  truckBays: ({ truckId: string; atS: number | null } | null)[]
  /** Trucks served beside the gate (#577): per landside ground place, whether a box stands there. Empty with truck bays. */
  landPads: boolean[]
  /** Trucks served in the period, and the seconds they stood in the block; with `landPads` the boxes trucks collected, and the seconds from gate to ground place. */
  trucks: number
  truckS: number
}

export interface YardData {
  nowS: number
  periodS: number
  blocks: YardBlock[]
  cranes: YardCranesData
  /** Boxes still to come off the ships at the quay. */
  toCome: number
  /** The train that takes the next boxes: the one at the track, else the next to come. Null without trains. */
  nextTrainId: string | null
  /** What keeping off digs did in the whole yard so far (#657); null with that setting off. */
  digs: DigCounts | null
}

/** Slot ids repeat from second to second, and reading one is the slowest step of a walk over every box. */
const cells = new Map<string, ReturnType<typeof parseYardSlotId>>()
function cellAt(slotId: string) {
  let c = cells.get(slotId)
  if (!c) cells.set(slotId, (c = parseYardSlotId(slotId)))
  return c
}

/** The kind a box belongs with, as the `grouped` strategy sees it. Its properties never change; an empty given to a ship gets new ones. */
const groups = new WeakMap<ContainerState['props'], string>()
function groupOf(box: ContainerState): string {
  let g = groups.get(box.props)
  if (!g) groups.set(box.props, (g = yardGroupKey(yardBoxView(box))))
  return g
}

/** Since when each box of the start yard has stood there (before 0). Read it when the run starts: digging a box out resets the engine's own time. */
export const startAges = (q: SimQuery): Map<string, number> => new Map(q.containers().flatMap((c) => (c.custody.kind === 'yardSlot' ? [[c.id, c.yardSince ?? 0] as const] : [])))

/** "In the last hour" and the like: times after `fromS`, up to and including `toS`. */
const countIn = (times: readonly number[] | undefined, fromS: number, toS: number): number => (times ?? []).filter((s) => s > fromS && s <= toS).length

const kindOf = (box: ContainerState): BoxKind => (!box.full ? 'empty' : box.props.direction === 'IMPORT' ? 'import' : box.props.direction === 'EXPORT' ? 'export' : box.props.direction === 'TRANSSHIPMENT' ? 'transhipment' : 'empty')

/** Every yard block of the scenario, as it stands at `nowS` (at most the engine's own time). */
export function collectYard(q: SimQuery, config: ScenarioConfig, log: YardLog, quayLogs: ReadonlyMap<string, CraneLog>, ages: ReadonlyMap<string, number>, nowS: number): YardData {
  const periodS = Math.min(PERIOD_S, nowS)
  const hours = lastHours(nowS)

  // where every box stood
  const yardSlots: Record<string, YardSlotState> = {}
  const byBlock = new Map<string, YardSlotState[]>()
  const atPad = new Set<string>()
  const aboard = new Set<string>()
  const boxes = new Map<string, ContainerState>()
  for (const box of q.containers()) {
    const at = lastWhere(box.custodyHistory, (r) => r.t <= nowS)?.owner
    if (at?.kind === 'wtpPad') atPad.add(parsePlaceId(at.id).placeId)
    if (at?.kind === 'vesselSlot') aboard.add(box.id)
    if (at?.kind !== 'yardSlot') continue
    const slot: YardSlotState = { id: at.id, ...cellAt(at.id), span: box.size === '20' ? 1 : 2, containerId: box.id }
    yardSlots[slot.id] = slot
    boxes.set(box.id, box)
    const list = byBlock.get(slot.blockId)
    if (list) list.push(slot)
    else byBlock.set(slot.blockId, [slot])
  }

  // which ship each is booked to, and its place in that ship's stow
  const booked = new Map<string, { vesselId: string; key: number[] }>()
  for (const s of q.vesselSlots()) {
    const id = s.plannedContainerId
    if (!id || !boxes.has(id) || (log.givenAt.get(id) ?? 0) > nowS) continue
    booked.set(id, { vesselId: s.vesselId, key: loadSequenceKey(s) })
  }
  const atQuay = new Set([...log.berthed].filter(([, b]) => b.fromS <= nowS && (b.toS === null || b.toS > nowS)).map(([id]) => id))
  // when each leaves its stack for good: a box that does so before the wanted one is not in its way. Only a truck that has
  // come counts: a booking names no box, the truck gets one when it arrives
  const leavesAt = loadTimes(q, atQuay, aboard, nowS)
  for (const [id, t] of log.truckCameAt) if (t <= nowS) leavesAt.set(id, Math.max(nowS, t + TRUCK_COLLECTS_S))
  const leaveS = (id: string): number => leavesAt.get(id) ?? Infinity
  const leavesFirst = (id: string, wantedId: string): boolean => {
    if (leaveS(id) !== leaveS(wantedId)) return leaveS(id) < leaveS(wantedId)
    // no crane plan yet: the ship's own stow order
    const [a, b] = [booked.get(id), booked.get(wantedId)]
    return a !== undefined && b !== undefined && a.vesselId === b.vesselId && compareKeys(a.key, b.key) < 0
  }
  const loading = new Map<string, { stsId: string; called: boolean }>()
  for (const p of q.workPackages()) if (p.kind === 'load') for (const id of p.containerIds) loading.set(id, { stsId: p.stsId, called: p.releasedAt !== null && p.releasedAt <= nowS })

  const cranes = collectYardCranes(q, config, log, quayLogs, nowS)
  const hourlyWaits = hours.map((h) => new Map(blockWaits(q, quayLogs.values(), h.fromS, h.toS).map((w) => [w.blockId, w.s])))
  const waiting = waitingForYard(q, quayLogs.values(), nowS)
  const pads = wtpPadLayout(config)
  const stalls = q.transferStalls()
  const landPads = landCarrierGraphOf(config)?.pads ?? []

  const nextTrainId = q.trains().find((x) => x.departedAt === null || x.departedAt > nowS)?.id ?? null

  const blocks = q.yardBlocks().map((b): YardBlock => {
    const slots = byBlock.get(b.id) ?? []
    const place = (bay: number, row: number, tier: number): number => ((bay - 1) * b.rows + row - 1) * b.tiers + tier - 1
    const boxAt: YardSlotState[] = []
    for (const s of slots) for (let k = 0; k < s.span; k++) boxAt[place(s.bay + k, s.row, s.tier)] = s
    const inTheWay = new Set<string>()
    const digs: (DigBox & { key: number[] })[] = []
    let [wanted, taken, onTop, onOwnKind] = [0, 0, 0, 0]
    let [forTrain, trainToDig, forLaterTrains] = [0, 0, 0]
    const group = (id: string): string => ((log.givenAt.get(id) ?? 0) > nowS ? yardGroupKey({ ...yardBoxView(boxes.get(id)!), direction: 'STORAGE' }) : groupOf(boxes.get(id)!))
    const out = slots.map((s): YardBox => {
      const id = s.containerId!
      const box = boxes.get(id)!
      taken += s.span
      const below = s.tier > 1 ? boxAt[place(s.bay, s.row, s.tier - 1)] : undefined
      if (below) {
        onTop++
        if (group(id) === group(below.containerId!)) onOwnKind++
      }
      let inWay: number | null = null
      let blockers: string[] = []
      const booking = booked.get(id)
      if (booking && atQuay.has(booking.vesselId)) {
        wanted++
        const over = blockersOf({ yardSlots }, s).filter((x) => !leavesFirst(x.containerId!, id))
        inWay = over.length
        blockers = over.map((x) => x.containerId!)
        for (const other of blockers) inTheWay.add(other)
        if (inWay > 0) digs.push({ id, inWay, vesselId: booking.vesselId, stsId: loading.get(id)?.stsId ?? null, called: loading.get(id)?.called ?? false, key: booking.key })
      }
      const trainId = box.props.outbound.kind === 'rail' ? box.props.outbound.id! : null
      if (trainId !== null && trainId === nextTrainId) {
        forTrain++
        if (blockersOf({ yardSlots }, s).length > 0) trainToDig++
      } else if (trainId !== null) forLaterTrains++
      return { id, bay: s.bay, row: s.row, tier: s.tier, span: s.span, kind: kindOf(box), sinceS: ages.get(id) ?? box.custodyHistory.find((r) => r.owner.kind === 'yardSlot')!.t, inWay, over: blockers, vesselId: inWay === null ? null : booking!.vesselId, leavesBy: leavesBy(box.props, box.full), trainId }
    })
    digs.sort((x, y) => Number(y.called) - Number(x.called) || (leaveS(x.id) === leaveS(y.id) ? compareKeys(x.key, y.key) : leaveS(x.id) - leaveS(y.id)))
    const flow = log.flows.get(b.id)
    const inPeriod = (s: number | null): s is number => s !== null && s > nowS - periodS && s <= nowS
    const served =
      landPads.length > 0
        ? log.truckBoxes.filter((x) => x.blockId === b.id && inPeriod(x.readyS)).map((x) => x.readyS - log.truckInAt.get(x.truckId)!)
        : log.stays.filter((s) => s.blockId === b.id && !isRailTractorId(s.truckId) && s.atS !== null && inPeriod(s.doneS)).map((s) => s.doneS! - s.atS!)
    return {
      id: b.id,
      bays: b.bays,
      rows: b.rows,
      tiers: b.tiers,
      reeferRacks: b.reeferRacks ?? 0,
      boxes: out,
      fill: taken / blockCells(b),
      inHour: countIn(flow?.ins, nowS - 3600, nowS),
      outHour: countIn(flow?.outs, nowS - 3600, nowS),
      wanted,
      toDig: digs.length,
      calledToDig: digs.filter((d) => d.called).length,
      lifts: inTheWay.size,
      forTrain,
      trainToDig,
      forLaterTrains,
      next: digs.slice(0, NEXT_BOXES).map(({ id, inWay, vesselId, stsId, called }) => ({ id, inWay, vesselId, stsId, called })),
      waitS: cranes.blocks.find((x) => x.id === b.id)?.waitS ?? 0,
      hourlyWaitS: hourlyWaits.map((w) => w.get(b.id) ?? 0),
      waitingSts: waiting.filter((w) => w.blockId === b.id).map((w) => w.stsId),
      hourlyDigs: totalYardHourly(cranes.cranes.filter((c) => c.blockId === b.id), 'hourlyDigs'),
      onTop,
      onOwnKind,
      pads: pads.filter((p) => p.blockId === b.id).map((p) => atPad.has(p.id)),
      padsPerRow: pads.filter((p) => p.blockId === b.id && p.row === 0).length,
      truckBays: stalls
        .filter((s) => s.blockId === b.id)
        .map((stall) => {
          const stay = lastWhere(log.stays, (s) => s.stallId === stall.id && s.keptS <= nowS)
          return stay && (stay.leftS === null || stay.leftS > nowS) ? { truckId: stay.truckId, atS: stay.atS !== null && stay.atS <= nowS ? stay.atS : null } : null
        }),
      trucks: served.length,
      landPads: landPads.filter((p) => p.blockId === b.id).map((p) => atPad.has(p.id)),
      truckS: served.reduce((n, s) => n + s, 0),
    }
  })
  let toCome = 0
  for (const p of q.workPackages()) if (p.kind === 'discharge' && atQuay.has(p.vesselId)) toCome += p.containerIds.filter((id) => aboard.has(id)).length
  return { nowS, periodS, blocks, cranes, toCome, nextTrainId, digs: q.digCounts() }
}

// ---- Reading a block ----

/** The places beside a block's reefer racks: their first bay, and the bay each rack stands behind. Null without racks. */
export function reeferPlaces(block: Pick<YardBlock, 'bays' | 'reeferRacks'>): { firstBay: number; racksAfter: number[] } | null {
  if (block.reeferRacks === 0) return null
  const firstBay = firstRackBay(block)
  return { firstBay, racksAfter: Array.from({ length: block.reeferRacks }, (_, i) => firstBay + i * BAYS_PER_RACK + 1) }
}

/** The boxes of a bay, end on: a 40 ft box is in both bays it covers. */
export const boxesInBay = (block: Pick<YardBlock, 'boxes'>, bay: number): YardBox[] => block.boxes.filter((b) => bay >= b.bay && bay < b.bay + b.span)

/** The bay where most boxes need digging out: the one a block's page opens on. Bay 1 when nothing does. */
export function worstBay(block: Pick<YardBlock, 'boxes' | 'bays'>): number {
  const n = new Array<number>(block.bays + 2).fill(0)
  for (const b of block.boxes) if (b.inWay) for (let k = 0; k < b.span; k++) n[b.bay + k]++
  return Math.max(1, n.indexOf(Math.max(...n)))
}

/** The mean of a figure over the blocks. */
/** How full several blocks are together, from 0 to 1. */
export function yardFill(blocks: readonly Pick<YardBlock, 'fill' | 'bays' | 'rows' | 'tiers' | 'reeferRacks'>[]): number {
  const places = (b: (typeof blocks)[number]): number => blockCells(b)
  return blocks.reduce((n, b) => n + b.fill * places(b), 0) / Math.max(1, blocks.reduce((n, b) => n + places(b), 0))
}

/** Boxes that ships at the quay want, and how many of them have others in the way. */
export const totalDigs = (blocks: readonly Pick<YardBlock, 'wanted' | 'toDig'>[]): { wanted: number; toDig: number } => ({
  wanted: blocks.reduce((n, b) => n + b.wanted, 0),
  toDig: blocks.reduce((n, b) => n + b.toDig, 0),
})

export const averageBlock = (data: YardData, of: (b: YardBlock) => number): number => data.blocks.reduce((n, b) => n + of(b), 0) / Math.max(1, data.blocks.length)

/** Share of the stacked boxes that stand on their own kind, or null when none stands on another. */
export const ownKind = (blocks: readonly YardBlock[]): number | null => {
  const onTop = blocks.reduce((n, b) => n + b.onTop, 0)
  return onTop > 0 ? blocks.reduce((n, b) => n + b.onOwnKind, 0) / onTop : null
}

/** The columns of the table of blocks, all of which sort it. */
export const BLOCK_COLUMNS = ['block', 'waited', 'dig', 'wanted', 'train', 'full', 'truck'] as const
export type BlockColumn = (typeof BLOCK_COLUMNS)[number]

const VALUE: Record<BlockColumn, ((b: YardBlock) => number | null) | null> = {
  block: null,
  waited: (b) => b.waitS,
  dig: (b) => b.toDig,
  wanted: (b) => b.wanted,
  train: (b) => b.forTrain,
  full: (b) => b.fill,
  truck: (b) => (b.trucks > 0 ? b.truckS / b.trucks : null),
}

/** The blocks by one column, `down` from high to low; blocks that are level stay in the order of their numbers. */
export function sortBlocks(blocks: readonly YardBlock[], by: BlockColumn, down = true): YardBlock[] {
  return sortRows(blocks, VALUE[by], down)
}

/** One stack seen from above. */
export interface YardStack {
  bay: number
  row: number
  span: 1 | 2
  /** The box that speaks for the stack: the one with most in its way, else a wanted one, else the top one. */
  worst: YardBox
  top: YardBox
  oldest: YardBox
  /** The box that leaves by train, of the next one if there is one; else the top box. */
  leaving: YardBox
}

export function stacksOf(block: Pick<YardBlock, 'boxes'>, nextTrainId: string | null = null): YardStack[] {
  const byTrain = (b: YardBox): number => (b.trainId === null ? 0 : b.trainId === nextTrainId ? 2 : 1)
  const stacks = new Map<string, YardStack>()
  const weight = (b: YardBox): number => b.inWay ?? -1
  for (const b of block.boxes) {
    const key = `${b.bay}:${b.row}`
    const s = stacks.get(key)
    if (!s) {
      stacks.set(key, { bay: b.bay, row: b.row, span: b.span, worst: b, top: b, oldest: b, leaving: b })
      continue
    }
    if (b.tier > s.top.tier) s.top = b
    if (byTrain(b) > byTrain(s.leaving) || (byTrain(b) === byTrain(s.leaving) && b.tier > s.leaving.tier)) s.leaving = b
    if (b.sinceS < s.oldest.sinceS) s.oldest = b
    if (weight(b) > weight(s.worst)) s.worst = b
    if (b.span > s.span) s.span = b.span
  }
  return [...stacks.values()]
}
