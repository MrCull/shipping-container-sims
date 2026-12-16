/**
 * Bay-plan generator: turns the vessel table plus the seed into vessel
 * slots and discharge containers. Pure and deterministic; it uses its own
 * RNG stream, so the engine's main RNG (move variation) is unaffected.
 *
 * The engine builds its initial state from it, and the browser scene model
 * calls it too (same config + seed = same boxes), so bay plans never travel
 * over the worker protocol.
 *
 * Rules [A]:
 * - Discharge boxes are spread unevenly over the bays (seeded weights). Within a bay
 *   they are split between hold and deck in proportion to their tiers (all on deck with `deckOnly`) and
 *   stacked from the bottom (hold floor / hatch cover) up, so nothing floats.
 * - 20 ft boxes are paired fore/aft in one cell (a twin-20 candidate); an odd
 *   one out takes the aft half of a cell alone. 40 ft and HC fill a cell.
 * - Stowage (TT-R07): a 20 ft box never sits on a 40 ft box, and a 40 ft box rests only on a 40 or on two filled
 *   20 ft halves. A stack (one bay x row x hold/deck section) therefore reads, bottom up, twin-20 cells, then either
 *   40 ft cells or lone 20 ft halves ({@link stackAccepts}).
 * - Load and transshipment slots are reserved (empty, purpose set) in free
 *   cells, spread round-robin over the bays, hold first. With load flow, the load boxes are booked by the one
 *   load-booking function (`loadBooking.ts`): by profile under `grouped` (#430, default), round-robin otherwise.
 */
import { nextRandom } from '../engine/rng'
import { makeIso6346Id } from './iso6346'
import { LINE_OWNER_PREFIX } from './lines'
import { isReefer } from './reefer'
import { sampleDwell, transshipmentConfig } from './dwell'
import type { ContainerSize, LoadStowage, ScenarioConfig, VesselConfig, Weights } from './types'
import { isCellUsable, rowRange, vesselClass, vesselSlotId, type CellHalf, type VesselClassSpec } from './vesselClasses'
import { hullStackFloors, robStackFloors, stackKey, type StackFloors, type StackFloorsFor } from './stackFloors'
import { makePlannedContainer } from './containerFactory'
import { drawContainerProps, grossKgOf, isoTypeOf, resolveContainerProps, type ContainerProps } from './containerProps'
import { arrivalRobBayCount, arrivalStowOf, fillLayeredRob, fillRobBays, pickRobBays, robBayFractionOf, workableCells, type RobBox } from './robBays'
import { podRank, stowByPodWeight, vesselOrderingOf, type StowItem } from '../engine/vesselOrdering'
import {
  bookLoadCell,
  bookLoadCells,
  cellKindOf,
  loadFreeCellsOf,
  byProfileStowage,
  loadStowageOf,
  planningFreeCells,
  type BookedSlotView,
  type CellKind,
  type LoadBookingBox,
} from './loadBooking'

export type SlotPurpose = 'discharge' | 'load' | 'transshipment'

export interface PlannedSlot {
  id: string
  vesselId: string
  bay: number
  row: number
  tier: number
  /** On deck (true) or in the hold. */
  deck: boolean
  half: CellHalf
  purpose: SlotPurpose
  /**
   * Shared cell (#203): a discharge slot that also carries a load booking of the same shape. The booking
   * (`plannedContainerId` or `emptyReq`, and this purpose) becomes the slot's `purpose` once the discharge box has left.
   * A load booking of the other shape (two 20s where a 40 was, or the reverse) is a separate slot of the same cell.
   */
  loadPurpose?: Exclude<SlotPurpose, 'discharge'>
  /** Empty-container slot (TT-11): which requirement (index in `VesselConfig.empties`) it is booked for. */
  emptyReq?: { index: number; size: ContainerSize; line: string; isoType?: string }
  /** Transshipment slot linked to a box that arrives on an earlier vessel (TT-11). */
  plannedContainerId?: string
}

/** The purpose a slot has as a load booking: its own when it is a load slot, `loadPurpose` on a shared cell, else null. */
export function loadPurposeOf(s: Pick<PlannedSlot, 'purpose' | 'loadPurpose'>): Exclude<SlotPurpose, 'discharge'> | null {
  return s.loadPurpose ?? (s.purpose === 'discharge' ? null : s.purpose)
}

export interface PlannedContainer {
  id: string
  size: ContainerSize
  full: boolean
  line: string
  vesselId: string
  /** The discharge box's slot on board, or the load box's booked (empty) load slot. */
  slotId: string
  /** discharge: starts on the vessel; load: an export box starting in the yard (TT-10). */
  flow: 'discharge' | 'load' | 'pool'
  /**
   * Discharge boxes linked to an onward vessel (TT-11): the vessel and slot that will load it, and how long it
   * dwells in the yard first (s).
   */
  transshipment?: { onwardVesselId: string; onwardSlotId: string; dwellS: number }
  /** Empty-pool boxes (TT-11): how long the box has stood in the yard at t = 0 (s). Internal scratch for transshipment dwell. */
  ageS?: number
  /** Reefer (R19): needs a powered yard row, at most `REEFER_MAX_TIERS` high. Absent = not a reefer. */
  reefer?: true
  /** Stored properties (spec #106); `planCargo` sets them on every container before it returns. */
  props?: ContainerProps
}

/** True when export boxes exist: the load flow needs yard blocks and SHCs to carry them. */
export function loadFlowEnabled(config: ScenarioConfig): boolean {
  return (config.yard?.blocks.length ?? 0) > 0 && (config.shcs?.length ?? 0) > 0
}

export interface CargoPlan {
  slots: PlannedSlot[]
  containers: PlannedContainer[]
  /** ROB bays by vessel id (spec #106): never worked, no slot or container in them. Only vessels that have some. */
  robBays: Record<string, number[]>
  /** The display-only ROB boxes of those bays (not containers). */
  rob: RobBox[]
}

/** `ContainerState.vesselId` of empty-pool boxes (they belong to no vessel). */
export const POOL_VESSEL_ID = 'POOL'

/** Seed offset of the scenario-generation RNG stream. */
const STREAM = 0x9e3779b9

type Rng = () => number

function makeRng(seed: number): Rng {
  let state = (seed ^ STREAM) >>> 0
  return () => {
    const [value, next] = nextRandom(state)
    state = next
    return value
  }
}

/** Draw a key with probability proportional to its weight. */
export function pickWeighted<K extends string>(weights: Weights<K>, rng: Rng): K {
  const entries = (Object.entries(weights) as [K, number][]).filter(([, w]) => w > 0)
  if (entries.length === 0) throw new Error('Weights must have at least one positive entry')
  const total = entries.reduce((sum, [, w]) => sum + w, 0)
  let r = rng() * total
  for (const [k, w] of entries) {
    r -= w
    if (r < 0) return k
  }
  return entries[entries.length - 1][0]
}

interface Unit {
  boxes: { size: ContainerSize; full: boolean; line: string }[]
}

export { stackAccepts, type CellKind, type StackState } from './loadBooking'

/** Split `total` over buckets in proportion to `weights`, capped per bucket (largest remainder). */
function apportion(total: number, weights: number[], caps: number[]): number[] {
  const out = weights.map(() => 0)
  let left = total
  let open = weights.map((_, i) => i).filter((i) => caps[i] > 0)
  while (left > 0 && open.length > 0) {
    const sum = open.reduce((s, i) => s + weights[i], 0)
    const share = open.map((i) => ({ i, exact: (left * weights[i]) / sum }))
    let given = 0
    for (const { i, exact } of share) {
      const n = Math.min(Math.floor(exact), caps[i] - out[i])
      out[i] += n
      given += n
    }
    // hand out the remainder one by one, largest fraction first
    share.sort((a, b) => b.exact - Math.floor(b.exact) - (a.exact - Math.floor(a.exact)) || a.i - b.i)
    for (const { i } of share) {
      if (given >= left) break
      if (out[i] < caps[i]) {
        out[i]++
        given++
      }
    }
    left -= given
    open = open.filter((i) => out[i] < caps[i])
    if (given === 0) break
  }
  return out
}

/**
 * Reorders the discharge cells of every stack so nothing breaks the stowage rule (TT-R07): twin-20 cells at the
 * bottom, then the 40 ft cells or the lone 20 ft half, never both. `units[i]` sits in `cells[i]`; units only
 * move within a stack, except the odd lone half, which swaps into a stack that has no 40 ft box when its own has one.
 */
function stowDischarge(
  units: Unit[],
  cells: { bay: number; row: number; tier: number }[],
  holdTiers: number,
  fullStart: (bay: number, row: number, deck: boolean) => boolean = () => false,
): void {
  const stackOf = (i: number) => stackKey(cells[i].bay, cells[i].row, cells[i].tier >= holdTiers)
  const members = new Map<string, number[]>()
  cells.forEach((_, i) => members.set(stackOf(i), [...(members.get(stackOf(i)) ?? []), i]))
  const kinds = (idx: number[]) => idx.map((i) => cellKindOf(units[i].boxes))
  const swap = (a: number, b: number) => ([units[a], units[b]] = [units[b], units[a]])
  // #446: a stack that starts `full` (a 40 ft ROB cell below its floor) takes 40 ft boxes only; its 20s trade places
  // with 40s of stacks still open
  const startsFull = (i: number) => fullStart(cells[i].bay, cells[i].row, cells[i].tier >= holdTiers)
  const spare = cells.map((_, i) => i).filter((i) => !startsFull(i) && cellKindOf(units[i].boxes) === 'full')
  for (let i = 0; i < cells.length; i++)
    if (startsFull(i) && cellKindOf(units[i].boxes) !== 'full') {
      const j = spare.shift()
      if (j === undefined) throw new Error('No 40 ft box left for a stack that starts on a 40 ft ROB cell (a 20 never sits on a 40)')
      swap(i, j)
    }
  const lone = units.findIndex((u) => cellKindOf(u.boxes) === 'lone')
  if (lone >= 0 && kinds(members.get(stackOf(lone)) as number[]).includes('full')) {
    const groups = [...members.values()].filter((g) => !startsFull(g[0]))
    const clean = groups.find((g) => !kinds(g).includes('full') && !kinds(g).includes('lone'))
    if (clean) swap(lone, clean[0])
    else {
      // every stack holds a 40 ft box: trade places with the only 40 ft box of a stack
      const single = groups.find((g) => kinds(g).filter((k) => k === 'full').length === 1 && !kinds(g).includes('lone'))
      if (!single) throw new Error('No legal cell for the odd 20 ft box: every stack holds 40 ft boxes (a 20 never sits on a 40)')
      swap(lone, single[kinds(single).indexOf('full')] as number)
    }
  }
  const rank = { pair: 0, full: 1, lone: 1 }
  for (const idx of members.values()) {
    const sorted = [...idx].sort((a, b) => cells[a].tier - cells[b].tier)
    const ordered = sorted.map((i) => units[i]).sort((a, b) => rank[cellKindOf(a.boxes)] - rank[cellKindOf(b.boxes)])
    sorted.forEach((i, k) => (units[i] = ordered[k]))
  }
}

/**
 * #446: stacks that start `full` (over a 40 ft ROB cell) take 40 ft boxes only. When the call has fewer 40s than such
 * cells, the top cells of those stacks move onto the lowest stacks still open (the deck, or a hold stack over twin-20
 * ROB), so a section's tops may differ by two tiers there. `topOf` is the top discharge cell of each stack (not ROB).
 */
function moveFullStartExcess(
  units: readonly Unit[],
  cells: { bay: number; row: number; tier: number }[],
  occupied: Set<string>,
  spec: VesselClassSpec,
  floors: StackFloors,
  rowsOut: readonly number[],
  robBays: ReadonlySet<number>,
): void {
  const tiers = spec.holdTiers + spec.deckTiers
  const startsFull = (c: { bay: number; row: number; tier: number }) => floors(c.bay, c.row, c.tier >= spec.holdTiers).state === 'full'
  let excess = cells.filter(startsFull).length - units.filter((u) => cellKindOf(u.boxes) === 'full').length
  if (excess <= 0) return
  const topOf = new Map<string, number>()
  for (const c of cells) {
    const k = stackKey(c.bay, c.row, c.tier >= spec.holdTiers)
    topOf.set(k, Math.max(topOf.get(k) ?? -1, c.tier))
  }
  const openTops: { bay: number; row: number; deck: boolean; next: number }[] = []
  for (let bay = 0; bay < spec.bays; bay++)
    for (const deck of [false, true])
      for (const row of rowsOut) {
        const floor = floors(bay, row, deck)
        if (robBays.has(bay) || floor.state !== 'open') continue
        openTops.push({ bay, row, deck, next: Math.max(floor.tier, (topOf.get(stackKey(bay, row, deck)) ?? -1) + 1) })
      }
  // the highest full-start cells go first, so their stacks never float
  const movable = cells.map((_, i) => i).filter((i) => startsFull(cells[i])).sort((a, b) => cells[b].tier - cells[a].tier)
  for (const i of movable) {
    if (excess <= 0) break
    const c = cells[i]
    if (c.tier !== topOf.get(stackKey(c.bay, c.row, c.tier >= spec.holdTiers))) continue
    let pick: (typeof openTops)[number] | null = null
    for (const o of openTops) if (o.next < (o.deck ? tiers : spec.holdTiers) && isCellUsable(spec, o.row, o.next) && (!pick || o.next < pick.next)) pick = o
    if (!pick) break
    occupied.delete(`${c.bay}:${c.row}:${c.tier}`)
    topOf.set(stackKey(c.bay, c.row, c.tier >= spec.holdTiers), c.tier - 1)
    cells[i] = { bay: pick.bay, row: pick.row, tier: pick.next }
    occupied.add(`${pick.bay}:${pick.row}:${pick.next}`)
    pick.next++
    excess--
  }
}

function planVessel(
  config: ScenarioConfig,
  v: VesselConfig,
  rng: Rng,
  serials: Map<string, number>,
  plan: CargoPlan,
  loadRng: Rng,
  seed: number,
  dwellRng: Rng,
  tsSources: PlannedContainer[],
  robBays: ReadonlySet<number>,
  floors: StackFloors,
): void {
  const spec = vesselClass(v.sizeClass)
  const tiers = spec.holdTiers + spec.deckTiers
  /** Free cells of a bay section from each stack's floor up (#445). */
  const sectionRoom = (bay: number, deck: boolean): number => {
    let n = 0
    for (let row = 0; row < spec.rows; row++)
      for (let t = floors(bay, row, deck).tier; t < (deck ? tiers : spec.holdTiers) && isCellUsable(spec, row, t); t++) n++
    return n
  }
  const { cargo } = config

  // 1. Boxes and their cells (units).
  const twenties: Unit['boxes'] = []
  const units: Unit[] = []
  const tsBoxes = new Set<object>()
  const tsCount = Math.min(v.discharge, v.dischargeTransshipment ?? 0)
  for (let i = 0; i < v.discharge; i++) {
    const box = {
      size: pickWeighted(v.sizeMix ?? cargo.sizeMix, rng),
      full: rng() >= cargo.emptyShare,
      line: pickWeighted(cargo.lines, rng),
    }
    if (i < tsCount) tsBoxes.add(box)
    if (box.size === '20') twenties.push(box)
    else units.push({ boxes: [box] })
  }
  for (let i = 0; i < twenties.length; i += 2) units.push({ boxes: twenties.slice(i, i + 2) })
  for (let i = units.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[units[i], units[j]] = [units[j], units[i]]
  }
  const withLoad = loadFlowEnabled(config)
  const reserved = withLoad ? 0 : v.load + v.transshipment
  const capacity = workableCells(v, [...robBays])
  const robNote =
    robBays.size > 0 ? `; ${robBays.size} bay(s) are set aside for ROB (robBayFraction ${robBayFractionOf(config)}), lower robBayFraction` : ''
  // The discharge and the load share the bay's cells (#203), so each is checked against the non-ROB cells on its own.
  if (units.length + reserved > capacity)
    throw new Error(
      `Vessel ${v.id} (${spec.label}): ${units.length} discharge cells ${reserved > 0 ? `+ ${reserved} load/transshipment slots ` : ''}do not fit (capacity ${capacity} cells)` + robNote,
    )

  // 2. Discharge cells: spread over bays with jitter, hold/deck in proportion, bottom-up.
  const occupied = new Set<string>()
  const cells: { bay: number; row: number; tier: number }[] = []
  // somewhat uneven (#439): a bay carries 0.6 to 1.4 times the mean share (one draw per bay, as before)
  const bayWeights = Array.from({ length: spec.bays }, () => 0.6 + 0.8 * rng())
  const bayCaps = Array.from({ length: spec.bays }, (_, bay) => (robBays.has(bay) ? 0 : sectionRoom(bay, false) + sectionRoom(bay, true)))
  // The odd 20 ft box (a lone half) may not share a stack with a 40, so it gets a stack of its own when one is free
  // (set last in `units`, placed after the rest); only a vessel with no free stack left falls back to `stowDischarge`.
  const loneAt = units.findIndex((u) => cellKindOf(u.boxes) === 'lone')
  if (loneAt >= 0) units.push(...units.splice(loneAt, 1))
  const spareLone = loneAt >= 0
  const mid = (spec.rows - 1) / 2
  /** Rows from the centreline out (ties: the lower row first). */
  const rowsOut = Array.from({ length: spec.rows }, (_, row) => row).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid) || a - b)
  /**
   * Fill `n` cells of one section (hold or deck) of a bay, level over its full width (#164, #439): each next box goes
   * on the lowest stack of every usable row (ties nearest the centreline), so discharge lies in even layers across the
   * hatch. A stack starts at its floor (#445: the hull floor or the hatch cover by default), so nothing floats, and the tops of the stacks differ by
   * at most one tier (except where the hull profile makes a row shorter).
   */
  const fill = (bay: number, fromTier: number, toTier: number, n: number) => {
    const used = rowsOut.map((row) => ({ row, next: floors(bay, row, fromTier >= spec.holdTiers).tier }))
    for (; n > 0; n--) {
      let pick: { row: number; next: number } | null = null
      for (const s of used) if (s.next < toTier && isCellUsable(spec, s.row, s.next) && (!pick || s.next < pick.next)) pick = s
      if (!pick) break
      cells.push({ bay, row: pick.row, tier: pick.next })
      occupied.add(`${bay}:${pick.row}:${pick.next}`)
      pick.next++
    }
  }
  const layOut = (count: number): number[] => {
    const perBay = apportion(count, bayWeights, bayCaps)
    perBay.forEach((q, bay) => {
      const holdCap = sectionRoom(bay, false)
      const deckCap = sectionRoom(bay, true)
      let deck = Math.min(deckCap, v.deckOnly ? q : Math.round((q * spec.deckTiers) / tiers))
      let hold = q - deck
      if (hold > holdCap) {
        deck += hold - holdCap
        hold = holdCap
      }
      fill(bay, spec.holdTiers, tiers, deck)
      fill(bay, 0, spec.holdTiers, hold)
    })
    return perBay
  }
  const perBay = layOut(units.length - (spareLone ? 1 : 0))
  if (spareLone) {
    const bays = [...perBay.keys()].filter((b) => bayCaps[b] > 0).sort((a, b) => perBay[b] - perBay[a] || a - b)
    // Level (#164): the odd half goes on top of the lowest stack that has room (a lone half may sit on twin-20 cells
    // only, so the stack's 40 ft cells first trade places with twin-20 cells of other stacks; only kinds of cell move,
    // the cells stay), so the section stays level. Else on the floor of the free stack that leaves its section most level.
    const stacks = new Map<string, { bay: number; row: number; deck: boolean; top: number; members: number[] }>()
    cells.forEach((c, i) => {
      const deck = c.tier >= spec.holdTiers
      const k = stackKey(c.bay, c.row, deck)
      const s = stacks.get(k) ?? { bay: c.bay, row: c.row, deck, top: 0, members: [] }
      s.top = Math.max(s.top, c.tier + 1)
      s.members.push(i)
      stacks.set(k, s)
    })
    const isPair = (i: number) => cellKindOf(units[i].boxes) === 'pair'
    const pairCount = cells.reduce((n, _, i) => n + Number(isPair(i)), 0)
    const order = (s: { bay: number; row: number; top: number }) => (s.top * spec.rows + rowsOut.indexOf(s.row)) * spec.bays + bays.indexOf(s.bay)
    const target = [...stacks.values()]
      .filter((s) => s.top < (s.deck ? tiers : spec.holdTiers) && isCellUsable(spec, s.row, s.top))
      .filter((s) => s.members.filter((i) => !isPair(i)).length <= pairCount - s.members.filter(isPair).length)
      .sort((a, b) => order(a) - order(b))[0]
    let found: { bay: number; row: number; tier: number } | null = null
    if (target) {
      const inTarget = new Set(target.members)
      const spares = cells.map((_, i) => i).filter((i) => !inTarget.has(i) && isPair(i))
      for (const i of target.members) {
        if (isPair(i)) continue
        const j = spares.shift() as number
        ;[units[i], units[j]] = [units[j], units[i]]
      }
      found = { bay: target.bay, row: target.row, tier: target.top }
    }
    // no stack takes it (no twin-20 cell to trade): the floor of the free stack that leaves its section most level
    const sectionTop = (bay: number, deck: boolean) => [...stacks.values()].reduce((m, s) => (s.bay === bay && s.deck === deck ? Math.max(m, s.top) : m), 0)
    let leastStep = Infinity
    if (!found)
      for (const bay of bays)
        for (const deck of [false, true])
          for (const row of rowsOut) {
            const tier = floors(bay, row, deck).tier
            const step = Math.max(0, sectionTop(bay, deck) - tier - 1)
            if (step < leastStep && tier < tiers && isCellUsable(spec, row, tier) && (tier >= spec.holdTiers) === deck && !occupied.has(`${bay}:${row}:${tier}`)) {
              leastStep = step
              found = { bay, row, tier }
            }
          }
    if (found) {
      cells.push(found)
      occupied.add(`${found.bay}:${found.row}:${found.tier}`)
    } else {
      // no free stack: lay everything out again with the odd box in the regular order
      occupied.clear()
      cells.length = 0
      layOut(units.length)
    }
  }

  moveFullStartExcess(units, cells, occupied, spec, floors, rowsOut, robBays)

  stowDischarge(units, cells, spec.holdTiers, (bay, row, deck) => floors(bay, row, deck).state === 'full')
  /** Stacks that end in a lone 20 ft half: nothing but another half may go on top. */
  const loneStacks = new Set(
    units.flatMap((u, i) => (cellKindOf(u.boxes) === 'lone' ? [stackKey(cells[i].bay, cells[i].row, cells[i].tier >= spec.holdTiers)] : [])),
  )

  const addSlot = (bay: number, row: number, tier: number, half: CellHalf, purpose: SlotPurpose): string => {
    const id = vesselSlotId(v.id, bay, row, tier, half)
    plan.slots.push({ id, vesselId: v.id, bay, row, tier, deck: tier >= spec.holdTiers, half, purpose })
    return id
  }
  units.forEach((unit, i) => {
    const { bay, row, tier } = cells[i]
    unit.boxes.forEach((box, k) => {
      const half: CellHalf = box.size === '20' ? (k === 0 ? 'aft' : 'fore') : null
      const slotId = addSlot(bay, row, tier, half, 'discharge')
      const prefix = LINE_OWNER_PREFIX[box.line]
      if (!prefix) throw new Error(`Unknown shipping line ${box.line} (no owner prefix)`)
      const serial = (serials.get(prefix) ?? 100000 + Math.floor(rng() * 400000)) + 1 + Math.floor(rng() * 5)
      if (serial > 999999) throw new Error(`Owner prefix ${prefix} ran out of serial numbers`)
      serials.set(prefix, serial)
      const id = makeIso6346Id(prefix, serial)
      const planned = makePlannedContainer({ id, size: box.size, full: box.full, line: box.line, vesselId: v.id, slotId, flow: 'discharge', reefer: isReefer(cargo, id, box.full) })
      plan.containers.push(planned)
      if (tsBoxes.has(box)) tsSources.push(planned)
    })
  })

  // 2b. Load boxes (load flow): exports, transshipment boxes and empties fill every non-ROB cell of each bay bottom-up
  // (hold before deck, lowest tier first, level across the stacks). They share cells with the discharge (#203): the
  // engine loads a cell only once its discharge box has left. Empties are placed after everything else, so they never
  // lie below a box loaded with them.
  const emptiesTotal = (v.empties ?? []).reduce((n, e) => n + e.count, 0)
  if (withLoad && v.load + v.transshipment + emptiesTotal > 0) {
    interface LoadBox {
      size: ContainerSize
      full: boolean
      line: string
      kind: 'export' | 'ts' | 'empty'
      req?: number
      isoType?: string
    }
    interface LoadUnit {
      boxes: LoadBox[]
    }
    const loadUnits: LoadUnit[] = []
    /** 20 ft boxes of one group share cells in pairs; the rest take a cell each. */
    const addGroup = (boxes: LoadBox[], into: LoadUnit[]) => {
      const twenties = boxes.filter((x) => x.size === '20')
      for (const x of boxes) if (x.size !== '20') into.push({ boxes: [x] })
      for (let i = 0; i < twenties.length; i += 2) into.push({ boxes: twenties.slice(i, i + 2) })
    }
    const draw = (count: number, kind: 'export' | 'ts'): LoadBox[] =>
      Array.from({ length: count }, () => ({
        size: pickWeighted(v.sizeMix ?? cargo.sizeMix, loadRng),
        full: true,
        line: pickWeighted(cargo.lines, loadRng),
        kind,
      }))
    addGroup(draw(v.load, 'export'), loadUnits)
    addGroup(draw(v.transshipment, 'ts'), loadUnits)
    for (let i = loadUnits.length - 1; i > 0; i--) {
      const j = Math.floor(loadRng() * (i + 1))
      ;[loadUnits[i], loadUnits[j]] = [loadUnits[j], loadUnits[i]]
    }
    // twin-20 cells first (stable): they leave their stacks open for the 40 ft cells after them, so no 20 is left without a legal stack
    loadUnits.sort((a, b) => Number(cellKindOf(a.boxes) === 'full') - Number(cellKindOf(b.boxes) === 'full'))
    ;(v.empties ?? []).forEach((e, index) => {
      if (!(e.line in LINE_OWNER_PREFIX)) throw new Error(`Unknown shipping line ${e.line} (no owner prefix)`)
      const boxes: LoadBox[] = Array.from({ length: e.count }, () => ({ size: e.size, full: false, line: e.line, kind: 'empty' as const, req: index, isoType: e.isoType ?? isoTypeOf(e.size, false) }))
      addGroup(boxes, loadUnits)
    })
    let room = 0
    for (let bay = 0; bay < spec.bays; bay++)
      if (!robBays.has(bay)) for (let tier = 0; tier < tiers; tier++) room += rowRange(spec, tier).to - rowRange(spec, tier).from
    if (loadUnits.length > room)
      throw new Error(`Vessel ${v.id} (${spec.label}): ${loadUnits.length} load cells do not fit (capacity ${room} cells)` + robNote)
    // Draw order (#429): each load box's id and stored properties (POD, weight, laden or empty) are drawn before it is
    // booked, so the booking can read them. Ids are drawn in unit order, as the booking loop used to.
    const toBook = loadUnits.map((unit) => ({
      unit,
      ids: [] as string[],
      booking: {
        boxes: unit.boxes.map((box): LoadBookingBox => {
          const purpose = box.kind === 'ts' ? 'transshipment' : 'load'
          return box.kind === 'empty' ? { size: box.size, purpose, emptyReq: box.req as number } : { size: box.size, purpose }
        }),
      },
    }))
    const reefers = new Set<string>()
    for (const t of toBook)
      t.unit.boxes.forEach((box, k) => {
        if (box.kind === 'empty') return
        const prefix = LINE_OWNER_PREFIX[box.line]
        if (!prefix) throw new Error(`Unknown shipping line ${box.line} (no owner prefix)`)
        const serial = (serials.get(prefix) ?? 100000 + Math.floor(loadRng() * 400000)) + 1 + Math.floor(loadRng() * 5)
        if (serial > 999999) throw new Error(`Owner prefix ${prefix} ran out of serial numbers`)
        serials.set(prefix, serial)
        const id = makeIso6346Id(prefix, serial)
        const reefer = isReefer(config.cargo, id, box.full) === true
        if (reefer) reefers.add(id)
        t.ids[k] = id
        const ts = box.kind === 'ts'
        t.booking.boxes[k].props = drawContainerProps(config, seed, {
          id,
          size: box.size,
          full: box.full,
          line: box.line,
          reefer,
          direction: ts ? 'TRANSSHIPMENT' : 'EXPORT',
          inbound: ts ? { kind: 'vessel' } : { kind: 'truck' },
          outboundVesselId: v.id,
          arrivalS: 0,
        })
      })
    const slotsHere = new Map(plan.slots.filter((x) => x.vesselId === v.id).map((x) => [x.id, x]))
    const rule = loadStowageOf(config)
    const ports = resolveContainerProps(config).portRotation.ports
    // grouped (#430): the 20s of one kind pair up by POD and weight after their draws, so a twin cell holds one profile
    const booked = byProfileStowage(rule) ? pairTwentiesByPod(toBook, ports) : toBook
    const free = planningFreeCells(spec, [...robBays], rule, floors)
    // discharge moves per bay (#437): `grouped` sets each bay's laden load share against them
    const discharge = new Array<number>(spec.bays).fill(0)
    for (const x of slotsHere.values()) if (x.purpose === 'discharge') discharge[x.bay]++
    const cells = bookLoadCells(
      free,
      booked.map((t) => t.booking),
      ports,
      discharge,
    )
    for (const [n, { unit, ids, booking }] of booked.entries()) {
      const cell = cells[n]
      if (!cell)
        throw new Error(`Vessel ${v.id} (${spec.label}): no legal cell left for a ${cellKindOf(unit.boxes) === 'full' ? '40 ft' : '20 ft'} export box (a 20 never sits on a 40)`)
      occupied.add(`${cell.bay}:${cell.row}:${cell.tier}`)
      unit.boxes.forEach((box, k) => {
        const half = cell.halves[k]
        const purpose = booking.boxes[k].purpose
        // a booking of the same shape as the cell's discharge slot reuses that slot; the other shape is a slot of its own
        const shared = slotsHere.get(vesselSlotId(v.id, cell.bay, cell.row, cell.tier, half))
        let slotId: string
        let slot: PlannedSlot
        if (shared && shared.purpose === 'discharge') {
          shared.loadPurpose = purpose
          slotId = shared.id
          slot = shared
        } else {
          slotId = addSlot(cell.bay, cell.row, cell.tier, half, purpose)
          slot = plan.slots[plan.slots.length - 1]
        }
        if (box.kind === 'empty') {
          slot.emptyReq = { index: box.req as number, size: box.size, line: box.line, isoType: box.isoType as string }
          return
        }
        const id = ids[k]
        const loadBox = makePlannedContainer({ id, size: box.size, full: box.full, line: box.line, vesselId: v.id, slotId, flow: 'load', reefer: reefers.has(id) || undefined })
        loadBox.props = booking.boxes[k].props
        plan.containers.push(loadBox)
      })
    }
  }
  // dwell of each transshipment box discharged here (own stream: no effect on the other draws)
  const dwell = transshipmentConfig(config).dwell
  for (const c of tsSources) if (c.vesselId === v.id) c.ageS = sampleDwell(dwell, dwellRng)

  // 3. Reserved load / transshipment slots: free cells, round-robin over bays, hold first.
  const freeByBay: { row: number; tier: number }[][] = []
  for (let bay = 0; bay < spec.bays; bay++) {
    const free: { row: number; tier: number }[] = []
    for (let tier = 0; tier < (robBays.has(bay) ? 0 : tiers); tier++)
      for (let row = rowRange(spec, tier).from; row < rowRange(spec, tier).to; row++)
        if (
          tier >= floors(bay, row, tier >= spec.holdTiers).tier &&
          !occupied.has(`${bay}:${row}:${tier}`) &&
          !loneStacks.has(stackKey(bay, row, tier >= spec.holdTiers))
        )
          free.push({ row, tier })
    freeByBay.push(free)
  }
  const purposes: SlotPurpose[] = [
    ...Array.from({ length: withLoad ? 0 : v.load }, () => 'load' as const),
    ...Array.from({ length: withLoad ? 0 : v.transshipment }, () => 'transshipment' as const),
  ]
  let bay = 0
  for (const purpose of purposes) {
    while (freeByBay[bay].length === 0) bay = (bay + 1) % spec.bays
    const cell = freeByBay[bay].shift() as { row: number; tier: number }
    addSlot(bay, cell.row, cell.tier, null, purpose)
    bay = (bay + 1) % spec.bays
  }
}

/**
 * Grouped load stowage (#430): the laden 20 ft boxes of each kind (export, transshipment) pair up again in POD order
 * (later ports first), laden before empty, heavy first. Only two boxes of one POD (and laden or empty) make a pair, so
 * a twin-20 cell holds one profile; the odd box of a POD stays a lone 20 (the booking pairs it with another POD's lone
 * 20 only as a last resort, 0.69.0). Ids and stored properties travel with their box; nothing is drawn. Empties and
 * 40s stay as they are.
 */
function pairTwentiesByPod<
  T extends { unit: { boxes: { size: ContainerSize; kind: string; full: boolean }[] }; ids: string[]; booking: { boxes: LoadBookingBox[] } },
>(toBook: T[], ports: readonly string[]): T[] {
  const out: T[] = []
  const byKind = new Map<string, { box: T['unit']['boxes'][number]; id: string; booking: LoadBookingBox }[]>()
  for (const t of toBook) {
    if (t.unit.boxes[0].size !== '20' || t.unit.boxes[0].kind === 'empty') {
      out.push(t)
      continue
    }
    t.unit.boxes.forEach((box, k) => {
      const list = byKind.get(box.kind) ?? []
      list.push({ box, id: t.ids[k], booking: t.booking.boxes[k] })
      byKind.set(box.kind, list)
    })
  }
  const kg = (b: LoadBookingBox) => (b.props ? grossKgOf(b.props) : 0)
  for (const list of byKind.values()) {
    list.sort(
      (a, b) =>
        podRank(ports, b.booking.props?.pod) - podRank(ports, a.booking.props?.pod) ||
        Number(b.box.full) - Number(a.box.full) ||
        kg(b.booking) - kg(a.booking) ||
        (a.id < b.id ? -1 : 1),
    )
    const sameProfile = (a: (typeof list)[number], b: (typeof list)[number] | undefined) =>
      b !== undefined && a.booking.props?.pod === b.booking.props?.pod && a.box.full === b.box.full
    for (let i = 0; i < list.length; ) {
      const pair = list.slice(i, sameProfile(list[i], list[i + 1]) ? i + 2 : i + 1)
      i += pair.length
      out.push({ unit: { boxes: pair.map((p) => p.box) }, ids: pair.map((p) => p.id), booking: { boxes: pair.map((p) => p.booking) } } as T)
    }
  }
  return out
}

/** A cell of a vessel's bay plan for a box booked after the plan was made (V11-14). */
export interface ExtraLoadCell {
  bay: number
  row: number
  tier: number
  deck: boolean
  half: CellHalf
}

/**
 * The cell for one more export box booked to a vessel after planning (a box a truck delivers with any yard start),
 * through the one load-booking function ({@link bookLoadCell}, #429) over the vessel's free cells
 * ({@link loadFreeCellsOf}: every non-ROB cell above the stack's load bookings, whether or not the cell holds a
 * discharge box at arrival, #203). Null when the vessel has no such cell left. The caller reuses the cell's discharge
 * slot when one of the same shape stands there. Under `grouped` (`booking.rule`, #432) the box goes into a band of its
 * `booking.profile` when one has room (the slots carry their `profile`), else bottom-up; a lone 20 there completes a
 * lone aft half of its own POD (`booking.props.pod`) before another POD's.
 */
export function extraLoadCell(
  sizeClass: VesselConfig['sizeClass'],
  allSlots: readonly BookedSlotView[],
  size: ContainerSize,
  robBays: readonly number[] = [],
  booking: { rule?: LoadStowage; profile?: string; props?: ContainerProps; floors?: StackFloors } = {},
): ExtraLoadCell | null {
  const cell = bookLoadCell(loadFreeCellsOf(sizeClass, allSlots, robBays, booking.rule, booking.floors), {
    boxes: [{ size, purpose: 'load', props: booking.props }],
    profile: booking.profile,
  })
  return cell && { bay: cell.bay, row: cell.row, tier: cell.tier, deck: cell.deck, half: cell.halves[0] }
}

/**
 * Generate every vessel's bay plan and boxes (vessel table order), then link transshipment boxes to their onward
 * vessels and add the empty pool.
 *
 * Transshipment link [A]: each box a vessel discharges as transshipment (`dischargeTransshipment`) may be loaded
 * by a LATER vessel's transshipment slot of the same size, first come first served, if its dwell fits before that
 * vessel arrives (discharge vessel arrival + dwell <= onward arrival). Transshipment slots with no such box
 * hold a box that is already in the yard at t = 0 (it came on an earlier vessel); discharged boxes with no
 * onward slot stay in the yard like imports.
 */
export function planCargo(config: ScenarioConfig, seed: number, options: { stackFloors?: StackFloorsFor } = {}): CargoPlan {
  /** The plan's own floors (`own`: the hull's, or the ROB floors under layered), or the test override composed on them. */
  const floorsOf = (v: VesselConfig, spec: VesselClassSpec, own: StackFloors) => options.stackFloors?.(v, spec, own) ?? own
  const layered = arrivalStowOf(config) === 'layered'
  const rng = makeRng(seed)
  const loadRng = makeRng(seed ^ 0x51ed270b)
  const dwellRng = makeRng(seed ^ 0x7a3b9c11)
  const serials = new Map<string, number>()
  const plan: CargoPlan = { slots: [], containers: [], robBays: {}, rob: [] }
  const tsSources: PlannedContainer[] = []
  for (const v of config.vessels) {
    const reserved = v.load + v.transshipment + (v.empties ?? []).reduce((n, e) => n + e.count, 0)
    const spec = vesselClass(v.sizeClass)
    if (layered) {
      // #446: ROB in every hold below this port's discharge; it raises each stack's floor
      const rob = fillLayeredRob(config, seed, v, reserved)
      planVessel(config, v, rng, serials, plan, loadRng, seed, dwellRng, tsSources, new Set(), floorsOf(v, spec, robStackFloors(spec, rob)))
      plan.rob.push(...rob)
      continue
    }
    const robBays = pickRobBays(config, seed, v, arrivalRobBayCount(config, v, reserved))
    if (robBays.length > 0) plan.robBays[v.id] = robBays
    planVessel(config, v, rng, serials, plan, loadRng, seed, dwellRng, tsSources, new Set(robBays), floorsOf(v, spec, hullStackFloors(spec)))
    plan.rob.push(...fillRobBays(config, seed, v, robBays))
  }
  if (loadFlowEnabled(config)) {
    linkTransshipment(config, plan, tsSources)
    addEmptyPool(config, seed, plan, serials)
  } else for (const c of tsSources) delete c.ageS
  assignProps(config, seed, plan, new Set(tsSources.map((c) => c.id)))
  stowArrivalByPolWeight(config, plan)
  if (vesselOrderingOf(config) === 'pod-weight') stowLoadByPodWeight(config, plan)
  return plan
}

/**
 * Arrival stow (#148): the discharge boxes of a vessel trade cells so the ship looks really stowed. The cells, their
 * kinds (twin-20, 40 ft, lone half) and the slot ids stay as planned; only which box sits where changes. Boxes go in
 * port-of-loading order along the bays (aft to fore), so one POL is a block of neighbouring bays; within a bay the
 * heavier units take the lower tiers, so weight never grows upwards in a stack of one kind of cell. 20 ft boxes pair
 * in order (a pair shares a POL and a weight band), the odd one stays in its lone cell. Runs after the properties are
 * drawn (it reads POL and weight) and draws nothing itself.
 */
function stowArrivalByPolWeight(config: ScenarioConfig, plan: CargoPlan): void {
  const ports = resolveContainerProps(config).portRotation.ports
  const polRank = (c: PlannedContainer): number => {
    const i = ports.indexOf(c.props?.pol ?? '')
    return i < 0 ? ports.length : i
  }
  const kg = (c: PlannedContainer): number => (c.props ? grossKgOf(c.props) : 0)
  const byPolWeight = (a: PlannedContainer, b: PlannedContainer) => polRank(a) - polRank(b) || kg(b) - kg(a) || (a.id < b.id ? -1 : 1)
  interface Cell {
    bay: number
    row: number
    tier: number
    kind: CellKind
    slots: PlannedSlot[]
  }
  type Unit = PlannedContainer[]
  const unitKg = (u: Unit) => u.reduce((n, x) => n + kg(x), 0)
  /** Units in POL order go to the cells in bay order; then each bay re-sorts its units heavy first onto its low tiers. */
  const place = (list: Unit[], group: Cell[]): [Unit, Cell][] => {
    const out: [Unit, Cell][] = []
    for (const bay of new Set(group.map((c) => c.bay))) {
      const idx = group.map((c, i) => (c.bay === bay ? i : -1)).filter((i) => i >= 0)
      const sorted = idx.map((i) => list[i]).sort((a, b) => unitKg(b) - unitKg(a))
      idx.forEach((i, k) => out.push([sorted[k], group[i]]))
    }
    return out
  }
  for (const v of config.vessels) {
    const boxes = plan.containers.filter((c) => c.flow === 'discharge' && c.vesselId === v.id)
    if (boxes.length < 2) continue
    const bySlot = new Map(plan.slots.filter((s) => s.vesselId === v.id).map((s) => [s.id, s]))
    const cellMap = new Map<string, Cell>()
    for (const c of boxes) {
      const s = bySlot.get(c.slotId) as PlannedSlot
      const key = `${s.bay}:${s.row}:${s.tier}`
      const cell = cellMap.get(key) ?? { bay: s.bay, row: s.row, tier: s.tier, kind: 'full' as CellKind, slots: [] }
      cell.slots.push(s)
      cellMap.set(key, cell)
    }
    const cells = [...cellMap.values()]
    for (const cell of cells) {
      cell.slots.sort((a, b) => (a.half === 'aft' ? 0 : 1) - (b.half === 'aft' ? 0 : 1))
      cell.kind = cell.slots[0].half === null ? 'full' : cell.slots.length === 2 ? 'pair' : 'lone'
    }
    const sortedCells = (kind: CellKind) => cells.filter((c) => c.kind === kind).sort((a, b) => a.bay - b.bay || a.tier - b.tier || a.row - b.row)
    const twenties = boxes.filter((c) => c.size === '20').sort(byPolWeight)
    const bigs = boxes.filter((c) => c.size !== '20').sort(byPolWeight)
    const pairCells = sortedCells('pair')
    const pairUnits: Unit[] = []
    for (let i = 0; i + 1 < twenties.length && pairUnits.length < pairCells.length; i += 2) pairUnits.push([twenties[i], twenties[i + 1]])
    const loneUnits: Unit[] = twenties.slice(pairUnits.length * 2).map((c) => [c])
    const placements = [...place(pairUnits, pairCells), ...place(bigs.map((c) => [c]), sortedCells('full')), ...place(loneUnits, sortedCells('lone'))]
    for (const [unit, cell] of placements) unit.forEach((box, k) => (box.slotId = cell.slots[k].id))
  }
}

/**
 * `pod-weight` stowage (spec #106): within a bay section, boxes for later PODs and heavier boxes are booked to the
 * lower tiers. Same-size, same-reefer-ness boxes trade booked cells; the slots, their purposes and every other
 * box stay as planned. Runs after the properties are drawn (it reads POD and weight) and draws nothing itself.
 */
function stowLoadByPodWeight(config: ScenarioConfig, plan: CargoPlan): void {
  const slots = new Map(plan.slots.map((s) => [s.id, s]))
  const items: StowItem[] = []
  for (const c of plan.containers) {
    const slot = slots.get(c.slotId)
    if (c.flow !== 'load' || !slot || loadPurposeOf(slot) !== 'load' || slot.emptyReq) continue
    items.push({ boxId: c.id, slotId: slot.id, cell: slot, size: c.size, reefer: c.reefer === true, props: c.props })
  }
  const moved = stowByPodWeight(items, resolveContainerProps(config).portRotation.ports)
  for (const c of plan.containers) {
    const to = moved.get(c.id)
    if (to) c.slotId = to
  }
}

/**
 * Stored properties (spec #106) of every planned container, drawn from the property stream (keyed by seed and box id),
 * after the plan is final: a discharge box is an import, or transshipment when it was discharged as such; a load box
 * is an export, or a transshipment box already in the yard for its slot; a pool box is storage.
 */
function assignProps(config: ScenarioConfig, seed: number, plan: CargoPlan, tsIds: Set<string>): void {
  const slots = new Map(plan.slots.map((s) => [s.id, s]))
  const arrival = new Map(config.vessels.map((v) => [v.id, v.arrivalS]))
  for (const c of plan.containers) {
    const base = { id: c.id, size: c.size, full: c.full, line: c.line, reefer: c.reefer === true }
    if (c.flow === 'discharge') {
      const ts = tsIds.has(c.id)
      c.props = drawContainerProps(config, seed, {
        ...base,
        direction: ts ? 'TRANSSHIPMENT' : c.full ? 'IMPORT' : null,
        inbound: { kind: 'vessel', id: c.vesselId },
        outboundVesselId: c.transshipment?.onwardVesselId,
        arrivalS: arrival.get(c.vesselId) ?? 0,
      })
    } else if (c.flow === 'load') {
      if (c.props) continue // drawn before the booking (#429)
      const ts = slots.get(c.slotId)?.purpose === 'transshipment'
      c.props = drawContainerProps(config, seed, {
        ...base,
        direction: ts ? 'TRANSSHIPMENT' : 'EXPORT',
        inbound: ts ? { kind: 'vessel' } : { kind: 'truck' },
        outboundVesselId: c.vesselId,
        arrivalS: 0,
      })
    } else {
      c.props = drawContainerProps(config, seed, { ...base, direction: 'STORAGE', inbound: { kind: 'truck' }, arrivalS: -(c.ageS ?? 0) })
    }
  }
}

function linkTransshipment(config: ScenarioConfig, plan: CargoPlan, sources: PlannedContainer[]): void {
  if (sources.length === 0) return
  const arrival = new Map(config.vessels.map((v) => [v.id, v.arrivalS]))
  const slots = new Map(plan.slots.map((s) => [s.id, s]))
  const free = sources
    .map((c, i) => ({ c, i }))
    .sort((a, b) => (arrival.get(a.c.vesselId) as number) - (arrival.get(b.c.vesselId) as number) || a.i - b.i)
    .map((x) => x.c)
  const used = new Set<string>()
  const replaced = new Set<string>()
  const targets = plan.containers
    .filter((c) => c.flow === 'load' && loadPurposeOf(slots.get(c.slotId) ?? { purpose: 'discharge' }) === 'transshipment')
    .sort((a, b) => (arrival.get(a.vesselId) as number) - (arrival.get(b.vesselId) as number))
  for (const target of targets) {
    const limit = arrival.get(target.vesselId) as number
    const source = free.find(
      (c) => !used.has(c.id) && c.size === target.size && c.vesselId !== target.vesselId && (arrival.get(c.vesselId) as number) + (c.ageS as number) <= limit,
    )
    if (!source) continue
    used.add(source.id)
    replaced.add(target.id)
    ;(slots.get(target.slotId) as PlannedSlot).plannedContainerId = source.id
    source.transshipment = { onwardVesselId: target.vesselId, onwardSlotId: target.slotId, dwellS: source.ageS as number }
  }
  for (const c of sources) delete c.ageS
  if (replaced.size > 0) plan.containers = plan.containers.filter((c) => !replaced.has(c.id))
}

/** The empty pool (TT-11): boxes in the yard at t = 0, each with an age. Own RNG stream. */
function addEmptyPool(config: ScenarioConfig, seed: number, plan: CargoPlan, serials: Map<string, number>): void {
  const pool = config.emptyPool
  if (!pool || pool.count <= 0) return
  const rng = makeRng(seed ^ 0x3c6ef372)
  for (let i = 0; i < pool.count; i++) {
    const size = pickWeighted(pool.sizeMix ?? config.cargo.sizeMix, rng)
    const line = pickWeighted(pool.lines ?? config.cargo.lines, rng)
    const prefix = LINE_OWNER_PREFIX[line]
    if (!prefix) throw new Error(`Unknown shipping line ${line} (no owner prefix)`)
    const serial = (serials.get(prefix) ?? 100000 + Math.floor(rng() * 400000)) + 1 + Math.floor(rng() * 5)
    if (serial > 999999) throw new Error(`Owner prefix ${prefix} ran out of serial numbers`)
    serials.set(prefix, serial)
    const id = makeIso6346Id(prefix, serial)
    plan.containers.push(
      makePlannedContainer({ id, size, full: false, line, vesselId: POOL_VESSEL_ID, slotId: '', flow: 'pool', ageS: Math.round(rng() * (pool.maxAgeS ?? 7 * 86400)) }),
    )
  }
}
