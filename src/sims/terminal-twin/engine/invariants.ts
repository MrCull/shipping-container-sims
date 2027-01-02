/**
 * Invariant checker. When enabled, the engine checks invariants after every
 * processed event; a violation is logged as an `InvariantViolated` event
 * caused by the offending event and, in fail-fast mode, stops the run.
 *
 * Incremental checking (V11-18): each invariant declares the entity kinds it
 * `reads`. After an event, `InvariantTracker.check` runs only the invariants
 * whose kinds overlap the event's subjects, and those marked `scoped` run
 * against the touched containers / yard columns only. A full sweep
 * (`InvariantTracker.sweep`, every `sweepEvery` events and at the end of a run)
 * runs every invariant's full `check`, so a violation an incremental check
 * misses still surfaces.
 *
 * Add an invariant: append to INVARIANTS with a stable dotted id and its
 * `reads`. When a ticket adds a new custody owner kind, extend `custodyHolders`
 * and `heldAt`.
 */
import { boomAngleAt, positionAt, type MotionSegment } from './kinematics'
import { laneGraphOf } from './laneGraph'
import { halfPlaceId, isPlaceFree, parsePlaceId } from './twinPositions'
import { cassetteId, hasLandside, landsideGraphOf } from './landsideGraph'
import { CARRIER_CLEAR_M, isLandPadId, landCarrierGraphOf, landCarrierPositionAt } from './landCarrierGraph'
import { GANTRY_LEG_M, GANTRY_M, parseWagonPlaceId, railLayoutOf } from './railLayout'
import { trainBoxToPlace, trainPlanProblems, trainWagons } from './trainPlan'
import { overlappingNewReservations, overlappingReservations } from './reservations'
import type { EngineEvent } from './events'
import { columnKey, yardIndexOf } from './yardIndex'
import { vesselSlotsOf } from './vesselSlotIndex'
import { isSlotOccupant, vesselOccupancyOf } from './vesselOccupancy'
import {
  ascIndexOf,
  stsBoom,
  stsLimits,
  STS_WATER_RAIL_Z,
  type AscJob,
  type AscState,
  type CassetteTractorState,
  type CustodyRef,
  type HatchPanelState,
  type SimState,
  type RailState,
  type StackerState,
  type TrainState,
  type TruckState,
  type VesselSlotState,
  type YardSlotState,
} from './state'
import { ascPoseAt } from './subsystems/asc'
import { heldUpUntil } from './subsystems/ascOutage'
import { ascHoistAt } from './subsystems/ascReservations'
import { blockedByOlderClaim, isRetrievable, isTruckJob } from './subsystems/ascStorage'
import { boomObstacles } from './subsystems/boom'
import { gantryPositionAt, inRailReach, railOrder, railReach } from './subsystems/rail'
import { craneClearHalfM, railCrossings, shcPositionAt } from './craneClearance'
import { truckPositionAt, truckReadyForPick } from './subsystems/landside'
import { ASC_MIN_SEPARATION_M, blockSpecsById, fitsRacks, hasPlug, REEFER_MAX_TIERS, travelHoistM } from './yardLayout'
import type { RailConfig, ScenarioConfig } from '../scenario/types'
import { hatchPanelId, hatchPanelOfRow, isCellUsable, isStackBase, vesselClass, vesselSlotId } from '../scenario/vesselClasses'
import { hatchSettings } from './hatch'
import type { RobBox } from '../scenario/robBays'
import { robTopsOf, stackKey } from '../scenario/stackFloors'

export interface InvariantViolation {
  invariant: string
  message: string
  /** Offending event (set by the engine). */
  eventId?: number
  t?: number
  /** Set when a sweep-only run (no per-event check) found it: `eventId` is then the last event before the sweep, not the culprit. */
  foundBy?: 'sweep'
}

/**
 * What an invariant reads. An event touches `container` (and so `yardSlot`) when it lists containers in its subjects,
 * `vessel` for vessels, `equipment` for equipment or jobs (reservations and planned motions only change in equipment
 * events). `reservation` and `time` (positions at `state.now`, which move with the clock) are touched by every event.
 */
export type InvariantKind = 'container' | 'yardSlot' | 'vessel' | 'equipment' | 'reservation' | 'time'

const deckRobCache = new WeakMap<readonly RobBox[], RobBox[]>()
function deckRobOf(rob: readonly RobBox[] | undefined): RobBox[] {
  if (!rob || rob.length === 0) return []
  let deck = deckRobCache.get(rob)
  if (!deck) deckRobCache.set(rob, (deck = rob.filter((b) => b.deck)))
  return deck
}

/** What the last event touched, for invariants that can check less than the whole state. */
export interface InvariantScope {
  /** Containers named by the event's subjects. */
  containers: readonly string[]
  /** Yard columns (`yardIndex.columnKey`) the touched boxes stood in before and stand in now. */
  yardColumns: ReadonlySet<string>
  /** Custody owners (`kind:id`) the touched boxes left or entered, with the boxes recorded as held there. */
  custody: ReadonlyMap<string, ReadonlySet<string>>
  /** Equipment (and job) ids named by the event's subjects. */
  equipment: ReadonlySet<string>
  /** Vessels named by the event's subjects or holding a touched box (now or before). */
  vessels: ReadonlySet<string>
  /** Reservations with an id from here up were made since the last check. */
  newReservationsFrom: number
}

export interface Invariant {
  id: string
  description: string
  /** Entity kinds this invariant reads; it is skipped after an event that touches none of them. */
  reads: readonly InvariantKind[]
  /**
   * Returns one message per violation (empty = holds). Without a scope it checks the whole state. An invariant that sets
   * `scoped` also takes the scope of the last event and checks only what it touched, reporting what a full check would
   * report for those entities.
   */
  check(state: SimState, config: ScenarioConfig, scope?: InvariantScope): string[]
  scoped?: true
}

/** Where a rail gantry stands along the tracks (x). */
function alongAt(gantry: StackerState, t: number): number {
  const moves = gantry.motion.filter((s) => s.axis === 'x')
  const begun = moves.filter((s) => s.t0 <= t)
  return begun.length > 0 ? positionAt(begun[begun.length - 1], t) : (moves[0]?.from ?? gantry.x)
}

/** Half a tractor's trailer with a cassette, along and across (m). Measured on its own, not from `LEG_CLEAR_M`, by which gantries are planned. */
const TRACTOR_HALF_M = 7
const CASSETTE_HALF_W_M = 1.3

const refKey = (r: CustodyRef) => `${r.kind}:${r.id}`

/** The trains the event named, or whose wagons a touched box left or entered: what stands on any other is as the last check saw it. */
function touchedTrains(trains: RailState['trains'], scope: InvariantScope): TrainState[] {
  const wagons = [...scope.custody.keys()].map(parseRefKey).filter((ref) => ref.kind === 'wagon')
  const ids = new Set([...scope.equipment, ...wagons.map((ref) => parseWagonPlaceId(ref.id).trainId)])
  return [...ids].flatMap((id) => trains[id] ?? [])
}

/** Every place that physically holds a container, with what it holds. */
function custodyHolders(state: SimState): { owner: CustodyRef; containerId: string }[] {
  const holders: { owner: CustodyRef; containerId: string }[] = []
  for (const s of Object.values(state.vesselSlots))
    if (s.containerId) holders.push({ owner: { kind: 'vesselSlot', id: s.id }, containerId: s.containerId })
  for (const s of Object.values(state.sts))
    for (const c of s.carrying) holders.push({ owner: { kind: 'sts', id: s.id }, containerId: c })
  for (const g of Object.values(state.groundPositions))
    if (g.containerId) holders.push({ owner: { kind: 'groundPosition', id: g.id }, containerId: g.containerId })
  for (const s of Object.values(state.shcs))
    for (const c of [s.carrying, s.carryingTwin]) if (c) holders.push({ owner: { kind: 'shc', id: s.id }, containerId: c })
  for (const c of Object.values(state.landside?.gateArea?.carriers ?? {}))
    if (c.carrying) holders.push({ owner: { kind: 'shc', id: c.id }, containerId: c.carrying })
  for (const t of Object.values(state.rail?.trains ?? {}))
    for (const [id, c] of Object.entries(t.wagonBoxes)) holders.push({ owner: { kind: 'wagon', id }, containerId: c })
  for (const s of Object.values(state.rail?.stackers ?? {}))
    if (s.carrying) holders.push({ owner: { kind: 'stacker', id: s.id }, containerId: s.carrying })
  for (const p of Object.values(state.wtpPads))
    if (p.containerId) holders.push({ owner: { kind: 'wtpPad', id: p.id }, containerId: p.containerId })
  for (const a of Object.values(state.ascs))
    if (a.carrying) holders.push({ owner: { kind: 'asc', id: a.id }, containerId: a.carrying })
  for (const y of Object.values(state.yardSlots))
    if (y.containerId) holders.push({ owner: { kind: 'yardSlot', id: y.id }, containerId: y.containerId })
  for (const t of Object.values(state.trucks))
    if (t.carrying) holders.push({ owner: { kind: 'truck', id: t.id }, containerId: t.carrying })
  // boxes that left the terminal on a truck are held by "outside"
  for (const c of Object.values(state.containers))
    if (c.custody.kind === 'external') holders.push({ owner: { ...c.custody }, containerId: c.id })
  return holders
}

/** The box a ground position or WTP pad currently holds. */
function placeHolder(state: SimState, ref: CustodyRef): string | null {
  if (ref.kind === 'groundPosition') return state.groundPositions[ref.id]?.containerId ?? null
  if (ref.kind === 'wagon') return state.rail?.trains[parseWagonPlaceId(ref.id).trainId]?.wagonBoxes[ref.id] ?? null
  if (ref.kind === 'wtpPad') return state.wtpPads[ref.id]?.containerId ?? null
  return null
}


/** The containers a custody owner physically holds (the per-owner form of `custodyHolders`). */
function heldAt(state: SimState, owner: CustodyRef): string[] {
  const one = (id: string | null | undefined): string[] => (id ? [id] : [])
  switch (owner.kind) {
    case 'vesselSlot': return one(state.vesselSlots[owner.id]?.containerId)
    case 'sts': return [...(state.sts[owner.id]?.carrying ?? [])]
    case 'groundPosition': return one(state.groundPositions[owner.id]?.containerId)
    case 'shc': return [...one(state.landside?.gateArea?.carriers[owner.id]?.carrying), ...one(state.shcs[owner.id]?.carrying), ...one(state.shcs[owner.id]?.carryingTwin)]
    case 'wagon': return one(state.rail?.trains[parseWagonPlaceId(owner.id).trainId]?.wagonBoxes[owner.id])
    case 'stacker': return one(state.rail?.stackers[owner.id]?.carrying)
    case 'wtpPad': return one(state.wtpPads[owner.id]?.containerId)
    case 'asc': return one(state.ascs[owner.id]?.carrying)
    case 'yardSlot': return one(state.yardSlots[owner.id]?.containerId)
    case 'truck': return one(state.trucks[owner.id]?.carrying)
    case 'external': return []
  }
}

const parseRefKey = (key: string): CustodyRef => {
  const i = key.indexOf(':')
  return { kind: key.slice(0, i) as CustodyRef['kind'], id: key.slice(i + 1) }
}

/** The boxes standing on a hatch panel (deck slots above its rows), found by direct slot lookup. */
function deckBoxesOn(state: SimState, panel: HatchPanelState): { slot: VesselSlotState; containerId: string }[] {
  const spec = vesselClass(state.vessels[panel.vesselId].sizeClass)
  const out: { slot: VesselSlotState; containerId: string }[] = []
  for (let row = panel.rowFrom; row < panel.rowTo; row++)
    for (let tier = spec.holdTiers; tier < spec.holdTiers + spec.deckTiers; tier++)
      for (const half of [null, 'aft', 'fore'] as const) {
        const slot = state.vesselSlots[vesselSlotId(panel.vesselId, panel.bay, row, tier, half)]
        if (slot?.containerId) out.push({ slot, containerId: slot.containerId })
      }
  return out
}

/** Panels to check: those the last event named (hatch events list their panel as equipment), or every panel. */
function panelsToCheck(state: SimState, scope?: InvariantScope): HatchPanelState[] {
  if (!scope) return Object.values(state.hatchPanels)
  return [...scope.equipment].map((id) => state.hatchPanels[id]).filter((p): p is HatchPanelState => !!p)
}

/** Occupied slots covering one bay-row-tier cell of a block. */
function cellOccupants(state: SimState, blockId: string, bay: number, row: number, tier: number): YardSlotState[] {
  return (yardIndexOf(state).byColumn.get(columnKey(blockId, bay, row)) ?? []).filter((s) => s.tier === tier && s.containerId)
}

/** #234: the filled slots of the vessels to check, from the per-vessel slot index (order: vessel, then slot creation). */
function filledVesselSlots(state: SimState, scope: { vessels: ReadonlySet<string> } | undefined): VesselSlotState[] {
  const out: VesselSlotState[] = []
  for (const vesselId of Object.keys(state.vessels)) {
    if (scope && !scope.vessels.has(vesselId)) continue
    for (const s of vesselSlotsOf(state, vesselId)) if (s.containerId) out.push(s)
  }
  return out
}

/**
 * #237: does any touched vessel violate? Answered from the per-vessel occupied-cell map (numeric cell keys, kept current as
 * slots fill and clear), without building anything. When one does, the original scan runs, so the messages and their order stay what they were.
 */
function anyVesselFails(state: SimState, scope: { vessels: ReadonlySet<string> } | undefined, clean: (state: SimState, vesselId: string) => boolean): boolean {
  for (const vesselId of Object.keys(state.vessels)) {
    if (scope && !scope.vessels.has(vesselId)) continue
    if (!clean(state, vesselId)) return true
  }
  return false
}

const halvesClash = (a: 'aft' | 'fore' | null, b: 'aft' | 'fore' | null): boolean => a === null || b === null || a === b

const cellsFloatFree = (state: SimState, vesselId: string): boolean => {
  const occ = vesselOccupancyOf(state, vesselId)
  const spec = vesselClass(state.vessels[vesselId].sizeClass)
  for (const [key, list] of occ.cells) {
    // `cellOfKey` without the object: tier and row are the low two base-128 digits, and the cell below is `key - 1`
    if (isStackBase(spec, Math.floor(key / 128) % 128, key % 128)) continue
    const below = occ.cells.get(key - 1)
    for (const o of list) if (!below || !below.some((h) => halvesClash(h.half, o.half))) return false
  }
  return true
}

/** #269: `stowage.order` holds for the vessel (the same three rules as its scan, for the slot occupants of each cell; a ROB box below counts, #446). */
const cellsInOrder = (state: SimState, vesselId: string): boolean => {
  const occ = vesselOccupancyOf(state, vesselId)
  const spec = vesselClass(state.vessels[vesselId].sizeClass)
  for (const [key, list] of occ.cells) {
    if (isStackBase(spec, Math.floor(key / 128) % 128, key % 128)) continue
    const below = occ.cells.get(key - 1)
    for (const s of list) {
      if (!isSlotOccupant(s)) continue
      let count = 0
      let whole = false
      let supported = false
      if (below)
        for (const b of below) {
          count++
          if (b.half === null) whole = true
          if (b.half === null || s.half === null || b.half === s.half) supported = true
        }
      if (s.half !== null && whole) return false // a 20 ft box on a 40 ft box
      if (s.half === null && count === 1 && !whole) return false // a 40 ft box on a single 20 ft half
      if ((s.purpose === 'load' || s.purpose === 'transshipment') && !supported) return false // above an empty cell
    }
  }
  return true
}

const cellsFree = (state: SimState, vesselId: string): boolean => {
  const occ = vesselOccupancyOf(state, vesselId)
  if (occ.shared === 0) return true
  for (const list of occ.cells.values())
    for (let i = 1; i < list.length; i++) for (let j = 0; j < i; j++) if (halvesClash(list[i].half, list[j].half)) return false
  return true
}

const cellsInHull = (state: SimState, vesselId: string): boolean => {
  const occ = vesselOccupancyOf(state, vesselId)
  const spec = vesselClass(state.vessels[vesselId].sizeClass)
  for (const [key, list] of occ.cells) {
    if (!isCellUsable(spec, Math.floor(key / 128) % 128, key % 128) && list.some(isSlotOccupant)) return false
  }
  return true
}

/**
 * The slots to check: those in the given columns (deduplicated), or every slot. Read only.
 *
 * #269: the eight yard invariants ask for the same columns one after another in one incremental check, so the list
 * is kept per column set and yard index. `InvariantTracker.check` builds a new column set for every event; a caller
 * that passes its own scope must do the same after changing the state.
 */
function slotsToCheck(state: SimState, columns?: ReadonlySet<string>): readonly YardSlotState[] {
  if (!columns) return sweptYard?.of === state.yardSlots ? sweptYard.slots : Object.values(state.yardSlots)
  const index = yardIndexOf(state)
  const kept = scopedSlotsCache.get(columns)
  if (kept && kept.index === index) return kept.slots
  const set = new Set<YardSlotState>()
  for (const key of columns) for (const s of index.byColumn.get(key) ?? []) set.add(s)
  const slots = [...set]
  scopedSlotsCache.set(columns, { index, slots })
  return slots
}
/** The yard of the sweep that runs now: its checks share one list of slots and the answer of `yardIsSound`. */
let sweptYard: { of: SimState['yardSlots']; slots: readonly YardSlotState[]; sound: boolean } | null = null

/**
 * Is every box of the yard in cells of its own, with a box in the cells below and boxes of its own length in its stacks? Answered
 * with one number per stack. The checks that name the boxes run only when it is not so, when a slot lies outside its block, or when
 * the yard index they read has not kept up with the slots.
 */
function yardIsSound(state: SimState, slots: readonly YardSlotState[]): boolean {
  let indexed = 0
  for (const list of yardIndexOf(state).byBlock.values()) indexed += list.length
  if (indexed !== slots.length) return false
  const stacks = new Map<string, { cells: Int32Array; spans: Uint8Array }>()
  for (const s of slots) {
    if (!s.containerId) continue
    const block = state.yardBlocks[s.blockId]
    if (!block || s.tier < 1 || s.tier > 30 || s.row < 1 || s.row > block.rows || s.bay < 1 || s.bay + s.span - 1 > block.bays) return false
    let of = stacks.get(s.blockId)
    if (!of) stacks.set(s.blockId, (of = { cells: new Int32Array(block.bays * block.rows), spans: new Uint8Array(block.bays * block.rows) }))
    const cell = 1 << (s.tier - 1)
    for (let b = 0; b < s.span; b++) {
      const i = (s.bay - 1 + b) * block.rows + s.row - 1
      if (of.cells[i] & cell || (of.spans[i] !== 0 && of.spans[i] !== s.span)) return false
      of.cells[i] |= cell
      of.spans[i] = s.span
    }
  }
  // no gap from the ground up: the filled tiers read 1, 11, 111 and so on
  for (const { cells } of stacks.values()) for (const c of cells) if (c & (c + 1)) return false
  return true
}
/** For a check of `yardIsSound`'s subjects over the whole yard. */
const sweptSound = (state: SimState, columns: ReadonlySet<string> | undefined): boolean => !columns && sweptYard?.of === state.yardSlots && sweptYard.sound

const scopedSlotsCache = new WeakMap<ReadonlySet<string>, { index: ReturnType<typeof yardIndexOf>; slots: YardSlotState[] }>()

function slotBounds(state: SimState, columns?: ReadonlySet<string>): string[] {
  const messages: string[] = []
  for (const s of slotsToCheck(state, columns)) {
    const block = state.yardBlocks[s.blockId]
    if (!block) messages.push(`slot ${s.id} is in unknown block ${s.blockId}`)
    else if (s.bay < 1 || s.bay + s.span - 1 > block.bays || s.row < 1 || s.row > block.rows || s.tier < 1)
      messages.push(`slot ${s.id} lies outside block ${block.id} (${block.bays} bays × ${block.rows} rows)`)
  }
  return messages
}

function stackHeight(state: SimState, columns?: ReadonlySet<string>): string[] {
  const messages: string[] = []
  for (const s of slotsToCheck(state, columns)) {
    const block = state.yardBlocks[s.blockId]
    if (block && s.tier > block.tiers) messages.push(`slot ${s.id} is on tier ${s.tier}, above the tier limit ${block.tiers}`)
  }
  return messages
}

function noFloating(state: SimState, columns?: ReadonlySet<string>): string[] {
  if (sweptSound(state, columns)) return []
  const messages: string[] = []
  for (const s of slotsToCheck(state, columns)) {
    if (!s.containerId || s.tier <= 1) continue
    for (let b = 0; b < s.span; b++)
      if (cellOccupants(state, s.blockId, s.bay + b, s.row, s.tier - 1).length === 0)
        messages.push(`box ${s.containerId} in slot ${s.id} is floating: nothing below bay ${s.bay + b} on tier ${s.tier - 1}`)
  }
  return messages
}

/** Cells holding two or more boxes; `report` words the violation, or returns null when the invariant does not cover it. */
function sharedCells(
  state: SimState,
  columns: ReadonlySet<string> | undefined,
  report: (cell: string, slots: YardSlotState[], mixed: boolean) => string | null,
): string[] {
  if (sweptSound(state, columns)) return []
  const messages: string[] = []
  const seen = new Set<string>()
  for (const s of slotsToCheck(state, columns)) {
    if (!s.containerId) continue
    for (let b = 0; b < s.span; b++) {
      const cell = `${s.blockId}:${s.bay + b}-${s.row}-${s.tier}`
      if (seen.has(cell)) continue
      seen.add(cell)
      const occupants = cellOccupants(state, s.blockId, s.bay + b, s.row, s.tier)
      if (occupants.length < 2) continue
      const message = report(cell, occupants, new Set(occupants.map((o) => o.span)).size > 1)
      if (message) messages.push(message)
    }
  }
  return messages
}

const doubleOccupied = (state: SimState, columns?: ReadonlySet<string>): string[] =>
  sharedCells(state, columns, (cell, slots, mixed) => (mixed ? null : `cell ${cell} is double-occupied by ${slots.map((x) => x.id).join(', ')}`))

const mixedLengthOverlap = (state: SimState, columns?: ReadonlySet<string>): string[] =>
  sharedCells(state, columns, (cell, slots, mixed) => (mixed ? `cell ${cell}: a 40 ft box overlaps a 20 ft box (${slots.map((x) => x.id).join(', ')})` : null))

/**
 * A stack takes the length of its bottom box: every box in a stack (one row x one 20 ft bay position) has the span of
 * the box at tier 1. A 40 ft box counts in both stacks it covers.
 */
function mixedLengthStack(state: SimState, columns?: ReadonlySet<string>): string[] {
  if (sweptSound(state, columns)) return []
  const messages: string[] = []
  const index = yardIndexOf(state)
  const seen = new Set<string>()
  for (const s of slotsToCheck(state, columns))
    for (let b = 0; b < s.span; b++) {
      const key = columnKey(s.blockId, s.bay + b, s.row)
      if (seen.has(key) || (columns && !columns.has(key))) continue
      seen.add(key)
      const boxes = (index.byColumn.get(key) ?? []).filter((x) => x.containerId).sort((x, y) => x.tier - y.tier)
      const bottom = boxes[0]
      const other = bottom && boxes.find((x) => x.span !== bottom.span)
      if (bottom && other)
        messages.push(`stack ${key.replace('|', ' bay-row ')}: ${bottom.span * 20} ft box ${bottom.containerId} at the bottom, ${other.span * 20} ft box ${other.containerId} above it (${other.id})`)
    }
  return messages
}

/** R19: every reefer stands where it can be plugged in, at most REEFER_MAX_TIERS high, and nothing else stands beside a rack. */
function reeferPowered(state: SimState, config: ScenarioConfig, columns?: ReadonlySet<string>): string[] {
  const messages: string[] = []
  const blocks = blockSpecsById(config)
  for (const s of slotsToCheck(state, columns)) {
    const box = s.containerId ? state.containers[s.containerId] : undefined
    const block = blocks.get(s.blockId)
    if (!box || !block) continue
    if (block.reeferRacks > 0 && !fitsRacks(block, s.bay, s.span, box.reefer === true))
      messages.push(box.reefer ? `reefer ${box.id} at ${s.id} does not stand in line beside a rack` : `box ${box.id} at ${s.id} is no reefer and stands beside a rack`)
    if (!box.reefer) continue
    if (block.reeferRacks === 0 && !hasPlug(block, s.bay, s.row)) messages.push(`reefer ${box.id} at ${s.id} stands in row ${s.row}, which has no reefer plugs`)
    if (s.tier > REEFER_MAX_TIERS) messages.push(`reefer ${box.id} at ${s.id} is on tier ${s.tier}, above the reefer limit of ${REEFER_MAX_TIERS}`)
  }
  return messages
}

/** The custody check for the owners a set of touched boxes left or entered: each owner holds exactly the boxes recorded there. */
function custodyScoped(state: SimState, scope: InvariantScope): string[] {
  const messages: string[] = []
  for (const [key, recorded] of scope.custody) {
    const owner = parseRefKey(key)
    const held = heldAt(state, owner)
    for (const id of held) {
      const box = state.containers[id]
      if (!box) messages.push(`${key} holds unknown container ${id}`)
      else if (refKey(box.custody) !== key) messages.push(`container ${id} records custody ${refKey(box.custody)} but is held by ${key}`)
    }
    for (const id of recorded) {
      if (held.includes(id)) continue
      const other = placeHolder(state, owner)
      const why = other && other !== id ? ` (${key} is double-occupied: ${other} was set down on it)` : ''
      messages.push(`container ${id} records custody ${key} but is held by nobody${why}`)
    }
  }
  return messages
}

/** `Object.keys(record).length === 0` without building the key array. */
function isEmptyRecord(record: object): boolean {
  for (const _ in record) return false
  return true
}

type LandsideGraphOf = ReturnType<typeof landsideGraphOf>

/** Stall node positions (`x,z` keys) of a landside graph, cached per graph. */
const stallPointsCache = new WeakMap<LandsideGraphOf, Map<string, string>>()
function stallPointsOf(graph: LandsideGraphOf): Map<string, string> {
  let points = stallPointsCache.get(graph)
  if (!points) {
    points = new Map(graph.stalls.map((s) => [`${graph.nodes[graph.stallNode[s.id]].x},${graph.nodes[graph.stallNode[s.id]].z}`, s.id]))
    stallPointsCache.set(graph, points)
  }
  return points
}

/** `landside.stall-reverse-in` per installed truck trip (a trip's motion array is replaced, never changed, when a new one is planned). */
const stallReverseChecked = new WeakMap<MotionSegment[], string | null>()

/** The first leg of a truck trip that drives into a stall without the reverse mark, or backs out of one; null when none. */
function stallReverseProblem(motion: MotionSegment[], stalls: Map<string, string>): string | null {
  const firstX = motion.find((s) => s.axis === 'x')
  const firstZ = motion.find((s) => s.axis === 'z')
  if (!firstX || !firstZ) return null
  const at = { x: firstX.from, z: firstZ.from }
  for (const seg of motion) {
    if ((seg.axis !== 'x' && seg.axis !== 'z') || seg.from === seg.to) continue
    const from = stalls.get(`${at.x},${at.z}`)
    at[seg.axis] = seg.to
    const to = stalls.get(`${at.x},${at.z}`)
    if (to !== undefined && seg.reverse !== true) return `drives into stall ${to} at t=${seg.t0.toFixed(1)} s without reversing (the leg is not marked reverse)`
    if (from !== undefined && seg.reverse === true) return `reverses out of stall ${from} at t=${seg.t0.toFixed(1)} s (a truck drives out of a stall forwards)`
  }
  return null
}
type RoadZone = LandsideGraphOf['zones'][string]
/** The box around every WTP pad's lifting envelope, per lane graph: a spreader outside it is in no envelope. */
const padBoxCache = new WeakMap<ReturnType<typeof laneGraphOf>, { x0: number; x1: number; z0: number; z1: number }>()
function padEnvelopeBox(graph: ReturnType<typeof laneGraphOf>): { x0: number; x1: number; z0: number; z1: number } {
  let box = padBoxCache.get(graph)
  if (!box) {
    box = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity }
    for (const pad of graph.pads) {
      box.x0 = Math.min(box.x0, pad.x - PAD_HALF_X_M)
      box.x1 = Math.max(box.x1, pad.x + PAD_HALF_X_M)
      box.z0 = Math.min(box.z0, pad.z - PAD_HALF_Z_M)
      box.z1 = Math.max(box.z1, pad.z + PAD_HALF_Z_M)
    }
    padBoxCache.set(graph, box)
  }
  return box
}

/** Truck statuses `landside.waiting-off-road` checks. */
const WAITING_TRUCK_STATUSES: ReadonlySet<string> = new Set(['queued', 'in-lane', 'waiting-for-stall', 'holding'])

/** Z where the landside area starts (just waterside of the nearest transfer stall), per landside graph. */
const landsideStartCache = new WeakMap<LandsideGraphOf, number>()
function landsideStartZ(graph: LandsideGraphOf): number {
  let z = landsideStartCache.get(graph)
  if (z === undefined) {
    z = Math.min(...graph.stalls.map((s) => s.z)) - 1e-6
    landsideStartCache.set(graph, z)
  }
  return z
}

const roadZoneCache = new WeakMap<LandsideGraphOf, RoadZone[]>()

/**
 * TT-176: the road and junction zones of a landside graph, found once: `landside.waiting-off-road` runs after every
 * event, and scanning every zone of the graph for each waiting truck was half the run time of the peak day.
 */
function roadZonesOf(graph: LandsideGraphOf): RoadZone[] {
  let zones = roadZoneCache.get(graph)
  if (!zones) {
    zones = Object.values(graph.zones).filter((z) => z.kind === 'road' || z.kind === 'intersection')
    roadZoneCache.set(graph, zones)
  }
  return zones
}

/** Half-extent (m) of a WTP pad's lifting envelope across X and along Z. */
const PAD_HALF_X_M = 1.6
/** [A] ISO container outer lengths (m). */
const BOX_LENGTH_M = { '20': 6.058, '40': 12.192, '40HC': 12.192 } as const
const PAD_HALF_Z_M = 6.5

/**
 * TT-175: how long a truck may stand at its transfer stall with its block's ASCs idle before it counts as stranded
 * (`landside.stranded-truck`). [A]: a box waiting for an ASC that is busy is not stranded, so only real stalls reach it.
 */
export const STALL_STRAND_LIMIT_S = 1800

/**
 * TT-175: can an open job of its block start (or is it still pending a decision, an earlier job or the trucks' own
 * progress)? A stacking job whose yardAllocation said "full" cannot; neither can a retrieval that is out of rehandle
 * targets, or a truck pick held up by its own drop while the truck stands at the stall.
 */
function jobCanStart(state: SimState, job: AscJob): boolean {
  if (job.allocation === 'full') return false
  if (job.kind === 'retrieve' && job.rehandle === 'full') return false
  const truck = job.truckId === undefined ? undefined : state.trucks[job.truckId]
  if (job.kind === 'retrieve' && truck && (truck.status === 'at-stall' || truck.status === 'being-served')) return truckReadyForPick(state, job)
  return true
}

/**
 * TT-183: when the exit-slot wait of a truck whose transfers are all done began: its last leg, or the last departure through
 * its own outbound lane if that is later (a lane that keeps moving is a queue, not a blocked slot; other lanes do not count).
 */
function exitSince(state: SimState, t: TruckState): number {
  const laneMovedAt = t.outLaneId === null ? 0 : (state.landside?.lastDepartureByLane?.[t.outLaneId] ?? 0)
  return Math.max(t.interchangeDoneAt ?? t.atStallAt ?? 0, laneMovedAt)
}

/**
 * TT-183: can an open job of its block start now? These are the candidates the dispatcher offers an idle ASC
 * (`candidateJobs`, `engine/subsystems/ascDispatch.ts`), read without side effects: a cleared stack that is claimed, a
 * rehandle with a target, a retrieval whose box is on top with no rehandle of that box open (a truck pick at its stall, or
 * a pad retrieval while a pad is free). `rehandleBoxes` and `freePads` are read once per check, not per job.
 */
function jobStartable(state: SimState, job: AscJob, rehandleBoxes: ReadonlySet<string>, freePads: boolean): boolean {
  if (job.kind === undefined) return job.cleared && job.claimSeq !== null && !blockedByOlderClaim(state, job)
  if (job.kind === 'rehandle') return job.targetSlotId != null && !blockedByOlderClaim(state, job)
  if (!isRetrievable(state, job) || rehandleBoxes.has(job.containerId)) return false
  if (isTruckJob(job)) return truckReadyForPick(state, job)
  // #577: a box for a truck beside the gate comes out once the truck has a place and a landside pad is free
  if (job.landPad) return (job.trainId !== undefined || state.trucks[job.truckId ?? '']?.stallId != null) && freeLandPad(state, job.blockId)
  return freePads
}

/** #577: is a landside ground pad of the block free? */
const freeLandPad = (state: SimState, blockId: string): boolean =>
  Object.values(state.wtpPads).some((p) => p.blockId === blockId && isLandPadId(p.id) && isPlaceFree(state.wtpPads, p.id))

/** #577: the land-side carrier that stands on, or is still driving off, a pad or truck place. */
const carrierAt = (state: SimState, placeId: string) => Object.values(state.landside?.gateArea?.carriers ?? {}).find((c) => c.standingAt === placeId)

/** Since when a truck at its stall waits for a yard crane that could come: a planned stop in one of its blocks (#664) does not count. */
function waitingSince(state: SimState, t: TruckState, atStallAt: number): number {
  const stopped = state.ascOutage?.blockId
  if (stopped === undefined) return atStallAt
  const concerned = state.landside?.stalls[t.stallId ?? '']?.blockId === stopped || Object.values(state.ascJobs).some((j) => j.truckId === t.id && j.blockId === stopped)
  return concerned ? Math.max(atStallAt, heldUpUntil(state, stopped)) : atStallAt
}

/** TT-183: is an event waiting in the queue whose subjects name one of `ids` (an ASC, job, box, truck or stall of the block)? */
function pendingEventFor(state: SimState, ids: ReadonlySet<string>): boolean {
  return state.queue.some(
    (ev) =>
      (ev.subjects.containers ?? []).some((id) => ids.has(id)) ||
      (ev.subjects.equipment ?? []).some((id) => ids.has(id)) ||
      (ev.subjects.jobs ?? []).some((id) => ids.has(id)),
  )
}

/** A block that looks deadlocked (`yard.no-progress`): its claimed work, the ids that could still move it, and when its ASCs last started a job. */
interface StuckYardBlock {
  blockId: string
  claimed: AscJob[]
  open: AscJob[]
  progressAt: number
}

/**
 * TT-183: the blocks that look deadlocked, without the time limit. A block qualifies with a claimed open job, every ASC idle,
 * no decision or allocation in flight, no open job that can start, and no pending event that names its ASCs, jobs, boxes,
 * trucks or stalls. `minIdleS` keeps only the blocks that have gone that long without an ASC job start (the per-event check
 * passes the limit, so the cheap idle test runs first).
 */
export function stuckYardBlocks(state: SimState, config: ScenarioConfig, now: number, minIdleS: number): StuckYardBlock[] {
  if (state.subsystems.asc === 'off') return []
  const openByBlock = new Map<string, AscJob[]>()
  for (const j of Object.values(state.ascJobs)) {
    if (j.ascId !== null) continue
    const list = openByBlock.get(j.blockId)
    if (list) list.push(j)
    else openByBlock.set(j.blockId, [j])
  }
  const out: StuckYardBlock[] = []
  let rehandleBoxes: Set<string> | null = null
  for (const [blockId, open] of openByBlock) {
    const claimed = open.filter((j) => j.allocation === 'claimed')
    if (claimed.length === 0) continue
    // TT-185/TT-209: the wait counts from the later of the block's last job start and the moment the oldest claimed pick truck
    // passed the gate (`gateInAt`). A pick truck still in the gate queue or a lane can reach nothing yet, so it is neither stuck
    // nor does it make its block so; a block whose only claimed work is such a truck is skipped (the truck's own events follow)
    let workSince = Infinity
    for (const j of claimed) {
      if (j.truckId === undefined) {
        workSince = -Infinity
        break
      }
      const truck = state.trucks[j.truckId]
      workSince = Math.min(workSince, truck ? (truck.gateInAt ?? Infinity) : -Infinity)
    }
    if (workSince === Infinity) continue
    const progressAt = Math.max(state.yardBlocks[blockId]?.progressAt ?? 0, workSince, heldUpUntil(state, blockId)) // #664: a planned stop is no deadlock
    if (now - progressAt <= minIdleS) continue
    const ascs = Object.values(state.ascs).filter((a) => a.blockId === blockId)
    if (ascs.length === 0 || ascs.some((a) => a.status !== 'idle')) continue
    if (open.some((j) => j.allocation === 'asked' || j.allocation === 'waiting' || j.dispatch === 'asked')) continue
    rehandleBoxes ??= new Set(Object.values(state.ascJobs).filter((r) => r.kind === 'rehandle').map((r) => r.containerId))
    const freePads = laneGraphOf(config).pads.some((p) => p.blockId === blockId && isPlaceFree(state.wtpPads, p.id))
    // #577: a box whose carrier has not driven off its pad yet can be stacked in a moment
    if (open.some((j) => j.landPad && !j.cleared && carrierAt(state, j.wtpPadId))) continue
    if (open.some((j) => jobStartable(state, j, rehandleBoxes as ReadonlySet<string>, freePads))) continue
    const ids = new Set<string>(ascs.map((a) => a.id))
    for (const j of open) {
      ids.add(j.id)
      ids.add(j.containerId)
      if (j.truckId !== undefined) ids.add(j.truckId)
      if (j.stallId !== undefined) ids.add(j.stallId)
    }
    for (const st of Object.values(state.landside?.stalls ?? {})) {
      if (st.blockId !== blockId) continue
      ids.add(st.id)
      if (st.truckId) ids.add(st.truckId) // a truck holding a stall is waiting for the block too (exit or pick)
    }
    if (pendingEventFor(state, ids)) continue
    out.push({ blockId, claimed, open, progressAt })
  }
  return out
}

/**
 * TT-183: when an idle run (empty queue) may still hold a yard deadlock that has not yet waited out its limit, the sim
 * time at which it has. `engine/simulation.ts` runs the clock on to this time and checks once, so a deadlock never ends a
 * run as a quiet `idle`. Null when no block is stuck.
 */
export function yardNoProgressDeadline(state: SimState, config: ScenarioConfig): number | null {
  const stuck = stuckYardBlocks(state, config, state.now, -Infinity)
  if (stuck.length === 0) return null
  return Math.max(...stuck.map((b) => b.progressAt)) + STALL_STRAND_LIMIT_S + 1
}

/** The longest a cassette tractor may stand between its last move and the event that lets it go on (s): it lifts or sets down in less. */
const TRACTOR_IDLE_LIMIT_S = 60

/** When a cassette tractor must have gone on at the latest: `Infinity` while it is free or its cassette's trip has more to come. */
function tractorDueAt(state: SimState, tractor: CassetteTractorState): number {
  const cassette = tractor.cassetteId === null ? undefined : state.trucks[tractor.cassetteId]
  if (tractor.status === 'free' || !cassette?.tractor?.cassette) return Infinity
  if (tractor.status === 'towing' && cassette.plan.length > 0) return Infinity
  const motion = tractor.status === 'towing' ? cassette.motion : tractor.motion
  // one that is under its cassette already only lifts it
  if (tractor.status === 'coming' && motion.length === 0) return Infinity
  return Math.max(cassette.tractor.cassette.since, ...motion.map((m) => m.t1)) + TRACTOR_IDLE_LIMIT_S
}

/**
 * TT-183: the next sim time, before `horizon` (the next queued event or the run's end), at which a time-based invariant
 * reaches its limit with no event in between, or null. A truck at its stall reaches it `STALL_STRAND_LIMIT_S` after it
 * arrived there (or after its last leg, for an exit-slot wait); an idle queue (`queueEmpty`) may hold a yard deadlock.
 * Only the clock moves: nothing is scheduled, so the event log and its hash are unchanged.
 */
export function invariantDeadline(state: SimState, config: ScenarioConfig, horizon: number, queueEmpty: boolean): number | null {
  const candidates: number[] = []
  for (const t of Object.values(state.trucks)) {
    if ((t.status !== 'at-stall' && t.status !== 'being-served') || t.stallId === null || t.atStallAt === null) continue
    const since = t.legs.every((l) => l.done) ? exitSince(state, t) : waitingSince(state, t, t.atStallAt)
    candidates.push(since + STALL_STRAND_LIMIT_S + 1)
  }
  for (const t of Object.values(state.rail?.tractors ?? {})) candidates.push(tractorDueAt(state, t) + 1)
  if (queueEmpty) {
    const yard = yardNoProgressDeadline(state, config)
    if (yard !== null) candidates.push(yard)
  }
  const due = candidates.filter((t) => t > state.now && t < horizon)
  return due.length > 0 ? Math.min(...due) : null
}

export const INVARIANTS: Invariant[] = [
  {
    id: 'custody.single-owner',
    reads: ['container'],
    description:
      'Every container is held by exactly one custody owner, and that owner is the one the container records. ' +
      'This also catches a double-occupied ground position or WTP pad: a place holds one box, so the box set down second displaces the first.',
    scoped: true,
    check(state, _config, scope) {
      if (scope) return custodyScoped(state, scope)
      const messages: string[] = []
      const heldBy = new Map<string, string[]>()
      for (const h of custodyHolders(state)) {
        if (!state.containers[h.containerId]) {
          messages.push(`${refKey(h.owner)} holds unknown container ${h.containerId}`)
          continue
        }
        const list = heldBy.get(h.containerId) ?? []
        list.push(refKey(h.owner))
        heldBy.set(h.containerId, list)
      }
      for (const box of Object.values(state.containers)) {
        const owners = heldBy.get(box.id) ?? []
        const recorded = refKey(box.custody)
        if (owners.length !== 1 || owners[0] !== recorded) {
          const held = owners.length ? owners.join(', ') : 'nobody'
          const other = placeHolder(state, box.custody)
          const why = other && other !== box.id ? ` (${recorded} is double-occupied: ${other} was set down on it)` : ''
          messages.push(`container ${box.id} records custody ${recorded} but is held by ${held}${why}`)
        }
      }
      return messages
    },

  },
  {
    id: 'position.no-overlap',
    reads: ['container'],
    description:
      'Boxes in one STS ground lane never overlap: two 20s of a twin lift stand end to end on the lane\'s halves. ' +
      'A ground lane or WTP pad holds one box that takes it whole, or up to two on its halves, never both.',
    check(state) {
      const messages: string[] = []
      for (const [places, kind] of [[state.groundPositions, 'lane'], [state.wtpPads, 'pad']] as const)
        for (const id in places) {
          const box = places[id].containerId
          if (!box) continue
          const { placeId, half } = parsePlaceId(id)
          if (half === null) continue
          const whole = places[placeId].containerId
          if (whole) messages.push(`${kind} ${placeId} holds ${whole} and, on ${id}, ${box}`)
        }
      for (const id in state.groundPositions) {
        const aft = state.groundPositions[id]
        if (!aft.containerId) continue
        const { placeId, half } = parsePlaceId(id)
        if (half !== 'aft') continue
        const fore = state.groundPositions[halfPlaceId(placeId, 'fore')]
        if (!fore.containerId || aft.x === undefined || fore.x === undefined) continue
        const need = [aft.containerId, fore.containerId].reduce((sum, c) => sum + BOX_LENGTH_M[state.containers[c].size] / 2, 0)
        if (fore.x - aft.x < need) messages.push(`${aft.containerId} and ${fore.containerId} overlap on ${placeId}: centres ${(fore.x - aft.x).toFixed(3)} m apart, ${need.toFixed(3)} m needed`)
      }
      return messages
    },
  },
  {
    id: 'reservation.no-overlap',
    reads: ['reservation'],
    description: 'No two conflict-zone reservations overlap in time.',
    scoped: true,
    check(state, _config, scope) {
      // reservations only grow by `reserve` (ids ascend) and otherwise shrink or expire, so a new overlap involves a new one
      const pairs = scope ? overlappingNewReservations(state.reservations, scope.newReservationsFrom) : overlappingReservations(state.reservations)
      return pairs.map(
        ([a, b]) =>
          `zone ${a.zone}: ${a.holder} [${a.from.toFixed(3)}, ${a.to.toFixed(3)}) overlaps ${b.holder} [${b.from.toFixed(3)}, ${b.to.toFixed(3)})`,
      )
    },
  },
  {
    id: 'claim.single-holder',
    reads: ['equipment'],
    description: 'No container is claimed by two SHCs at once, and every claimed job names its SHC.',
    check(state) {
      const messages: string[] = []
      const claims = new Map<string, string[]>()
      for (const shc of Object.values(state.shcs)) {
        for (const jobId of [shc.jobId, shc.twinJobId]) {
          if (!jobId) continue
          const job = state.shcJobs[jobId]
          if (!job) {
            messages.push(`${shc.id} claims unknown job ${jobId}`)
            continue
          }
          if (job.shcId !== shc.id) messages.push(`${shc.id} claims job ${job.id}, which names ${job.shcId ?? 'no SHC'}`)
          claims.set(job.containerId, [...(claims.get(job.containerId) ?? []), shc.id])
        }
      }
      for (const [containerId, holders] of claims)
        if (holders.length > 1) messages.push(`container ${containerId} is claimed by ${holders.join(', ')}`)
      return messages
    },
  },
  {
    id: 'shc.waiting-positions',
    reads: ['equipment'],
    description:
      'A waiting SHC stands only on a queue spot it holds or on its parking spot (never on a ground position, WTP pad or active lane), and a queue spot holds one SHC.',
    check(state, config) {
      const messages: string[] = []
      const graph = laneGraphOf(config)
      const claims = state.queueClaims ?? {}
      for (const shc of Object.values(state.shcs)) {
        const node = graph.nodes[shc.nodeId]
        if (!node) continue // not on the waterside graph (landside.segregation reports it)
        const at = node.kind
        const resting = shc.plan.length === 0
        if (shc.status === 'parked' && at !== 'parking') messages.push(`${shc.id} is parked on ${shc.nodeId} (${at}), not on a parking spot`)
        const queuing = shc.status === 'queuing-for-pad' || shc.status === 'queuing-for-work' || (shc.status === 'waiting-for-pad' && shc.carrying !== null)
        if (queuing && resting && at !== 'queue') messages.push(`${shc.id} waits (${shc.status}) on ${shc.nodeId} (${at}), not on a queue spot`)
        if (at === 'queue' && claims[shc.nodeId] !== shc.id)
          messages.push(`${shc.id} stands on queue spot ${shc.nodeId}, which is held by ${claims[shc.nodeId] ?? 'nobody'}`)
      }
      for (const [spot, holder] of Object.entries(claims)) {
        if (!graph.nodes[spot] || graph.nodes[spot].kind !== 'queue') messages.push(`${holder} holds ${spot}, which is not a queue spot`)
        else if (state.shcs[holder]?.nodeId !== spot) messages.push(`${holder} holds queue spot ${spot} but is at ${state.shcs[holder]?.nodeId ?? 'unknown'}`)
      }
      return messages
    },
  },
  {
    id: 'yard.slot-bounds',
    reads: ['yardSlot'],
    description: 'Every stacked box lies inside its block: bays, rows and tiers within the block, a 40 ft box on two bays.',
    scoped: true,
    check: (state, _config, scope) => slotBounds(state, scope?.yardColumns),
  },
  {
    id: 'yard.stack-height',
    reads: ['yardSlot'],
    description: "No stack is higher than its block's tier limit.",
    scoped: true,
    check: (state, _config, scope) => stackHeight(state, scope?.yardColumns),
  },
  {
    id: 'yard.no-floating',
    reads: ['yardSlot'],
    description: 'Every box above tier 1 rests on boxes: each bay it covers has a box directly below.',
    scoped: true,
    check: (state, _config, scope) => noFloating(state, scope?.yardColumns),
  },
  {
    id: 'yard.no-double-occupied',
    reads: ['yardSlot'],
    description: 'No stack cell holds two boxes of the same length.',
    scoped: true,
    check: (state, _config, scope) => doubleOccupied(state, scope?.yardColumns),
  },
  {
    id: 'yard.no-mixed-length-overlap',
    reads: ['yardSlot'],
    description: 'A 40 ft box never overlaps a 20 ft box in the same cell.',
    scoped: true,
    check: (state, _config, scope) => mixedLengthOverlap(state, scope?.yardColumns),
  },
  {
    id: 'yard.no-mixed-length-stack',
    reads: ['yardSlot'],
    description: 'A yard stack (one row x one 20 ft bay position) holds boxes of one length only: the length of its bottom box.',
    scoped: true,
    check: (state, _config, scope) => mixedLengthStack(state, scope?.yardColumns),
  },
  {
    id: 'yard.reefer-powered',
    reads: ['yardSlot'],
    description: `Every reefer stands where its block has plugs (a powered row, or in line beside a rack) and at most ${REEFER_MAX_TIERS} tiers high; no other box stands beside a rack.`,
    scoped: true,
    check: (state, config, scope) => reeferPowered(state, config, scope?.yardColumns),
  },
  {
    id: 'asc.wtp-handover',
    reads: ['time'],
    description:
      "An ASC never enters a WTP pad's lifting envelope (spreader below travel height over the pad) while an SHC is on the pad.",
    check(state, config) {
      const messages: string[] = []
      if (isEmptyRecord(state.ascs) || isEmptyRecord(state.shcs)) return messages
      const graph = laneGraphOf(config)
      const blocks = blockSpecsById(config)
      for (const id in state.ascs) {
        const asc = state.ascs[id]
        // the hoist alone first: most ASCs are at travel height, and the other two axes are then not needed
        if (ascHoistAt(asc, state.now) >= travelHoistM(blocks.get(asc.blockId)!) - 1e-6) continue
        const pose = ascPoseAt(asc, state.now)
        // outside the box around all pad envelopes: no pad to test
        const box = padEnvelopeBox(graph)
        if (pose.x <= box.x0 || pose.x >= box.x1 || pose.z <= box.z0 || pose.z >= box.z1) continue
        for (const pad of graph.pads) {
          if (Math.abs(pose.x - pad.x) >= PAD_HALF_X_M || Math.abs(pose.z - pad.z) >= PAD_HALF_Z_M) continue
          for (const shc of Object.values(state.shcs)) {
            const at = shcPositionAt(graph, shc, state.now)
            if (Math.abs(at.x - pad.x) < PAD_HALF_X_M && Math.abs(at.z - pad.z) < PAD_HALF_Z_M)
              messages.push(`${asc.id} is in the lifting envelope of ${pad.id} (hoist ${pose.hoistY.toFixed(2)} m) while ${shc.id} is there`)
          }
        }
      }
      return messages
    },
  },
  {
    id: 'asc.no-passing',
    reads: ['equipment'],
    description:
      'The two ASCs of a block never pass or collide: the waterside ASC stays waterside of the landside ASC and their centres ' +
      'stay at least ASC_MIN_SEPARATION_M apart, now and at every breakpoint of their planned motion.',
    scoped: true,
    check(state, _config, scope) {
      const messages: string[] = []
      if (state.subsystems.asc !== 'real') return messages // instant ASCs jump: no rail to share
      if (scope) {
        // most events name no ASC: nothing to check, and nothing to build
        let named = false
        for (const id of scope.equipment)
          if (state.ascs[id]) {
            named = true
            break
          }
        if (!named) return messages
      }
      const byBlock = new Map<string, AscState[]>()
      for (const id in state.ascs) {
        const a = state.ascs[id]
        const list = byBlock.get(a.blockId)
        if (list) list.push(a)
        else byBlock.set(a.blockId, [a])
      }
      // only the blocks whose ASCs the event involved (a pair's motion plans change only in its own events)
      const touchedBlocks = scope ? new Set(Object.values(state.ascs).filter((a) => scope.equipment.has(a.id)).map((a) => a.blockId)) : null
      for (const [blockId, list] of byBlock) {
        if (list.length < 2 || (touchedBlocks && !touchedBlocks.has(blockId))) continue
        const [w, l] = [...list].sort((a, b) => ascIndexOf(a.id) - ascIndexOf(b.id))
        const times = new Set<number>([state.now])
        for (const s of [...w.motion, ...l.motion]) {
          for (const t of [s.t0, (s.t0 + s.t1) / 2, s.t1]) if (t >= state.now) times.add(t)
        }
        for (const t of [...times].sort((a, b) => a - b)) {
          const gap = ascPoseAt(l, t).z - ascPoseAt(w, t).z
          if (gap < ASC_MIN_SEPARATION_M - 1e-6) {
            messages.push(
              `${w.id} and ${l.id} of ${blockId} are ${gap.toFixed(2)} m apart at t=${t.toFixed(2)} s (minimum ${ASC_MIN_SEPARATION_M} m, waterside ASC must stay waterside)`,
            )
            break
          }
        }
      }
      return messages
    },
  },
  {
    id: 'asc.out-of-service',
    reads: ['equipment'],
    description: 'A yard crane that is out of service (#664) has no job, carries nothing and stands still from the moment it stops until it is back.',
    check(state) {
      const o = state.ascOutage
      if (!o || o.stoppedAt === null || o.repairedAt !== null) return []
      const a = state.ascs[o.ascId]
      const moves = a.motion.some((m) => m.t1 > (o.stoppedAt as number) + 1e-6)
      return a.status === 'idle' && a.jobId === null && a.carrying === null && !moves ? [] : [`${a.id} is out of service since t=${o.stoppedAt} s but is ${a.status}${a.jobId ? ` on ${a.jobId}` : ''}${moves ? ' and moves' : ''}`]
    },
  },
  {
    id: 'sts.rail-order',
    reads: ['time'],
    description:
      'STS cranes keep their rail order and never pass or overlap: neighbouring rail reservations stay stsMinSpacingM apart, ' +
      'each crane is inside its reservation, and reservations stay on the quay.',
    check(state, config) {
      const messages: string[] = []
      const eps = 1e-6
      const order = railOrder(state)
      order.forEach((s, i) => {
        const x = gantryPositionAt(s, state.now)
        if (x < s.railLo - eps || x > s.railHi + eps)
          messages.push(`${s.id} at ${x.toFixed(2)} m is outside its rail reservation ${s.railLo.toFixed(2)}–${s.railHi.toFixed(2)} m`)
        if (s.railLo < -eps || s.railHi > config.quay.lengthM + eps)
          messages.push(`${s.id} rail reservation ${s.railLo.toFixed(2)}–${s.railHi.toFixed(2)} m leaves the quay`)
        const next = order[i + 1]
        if (next && s.railHi + config.quay.stsMinSpacingM > next.railLo + eps)
          messages.push(
            `${s.id} (${s.railLo.toFixed(2)}–${s.railHi.toFixed(2)} m) and ${next.id} (${next.railLo.toFixed(2)}–${next.railHi.toFixed(2)} m) are closer than ${config.quay.stsMinSpacingM} m or out of rail order`,
          )
      })
      return messages
    },
  },
  {
    id: 'sts.rail-reachable',
    reads: ['time'],
    description:
      'A crane waiting for the rail wants a gantry X its rail index can ever reach (`railReach`: cranes never pass; #365: ' +
      'otherwise the crane and every neighbour behind it wait forever and the run goes idle with open work).',
    check(state, config) {
      // Runs after every event: nothing is allocated unless a crane waits for the rail.
      let messages: string[] | undefined
      for (const id in state.sts) {
        const s = state.sts[id]
        if (s.status !== 'waiting-for-rail' || s.railTargetX === null) continue
        const reach = railReach(config, s.railIndex)
        if (inRailReach(reach, s.railTargetX)) continue
        ;(messages ??= []).push(
          `${s.id} waits for the rail to reach ${s.railTargetX.toFixed(2)} m, outside the ${reach.lo.toFixed(2)}–${reach.hi.toFixed(2)} m its rail index leaves it${s.vesselId ? ` (vessel ${s.vesselId})` : ''}`,
        )
      }
      return messages ?? []
    },
  },
  {
    id: 'shc.clear-of-cranes',
    reads: ['equipment'],
    description:
      'An SHC never crosses the crane rails where a crane stands or gantries: at every planned crossing still to come, every ' +
      'crane is clear of it along the rail (`craneClearance.ts`).',
    check(state, config, scope) {
      if (state.subsystems.shc === 'off' || state.subsystems.quay === 'instant') return []
      const messages: string[] = []
      const graph = laneGraphOf(config)
      const cranes = Object.values(state.sts)
      const named = (id: string): boolean => !scope || scope.equipment.has(id)
      const craneNamed = cranes.some((s) => named(s.id))
      for (const shc of Object.values(state.shcs)) {
        if (!craneNamed && !named(shc.id)) continue
        for (const c of railCrossings(graph, shc, state.now)) {
          const half = craneClearHalfM(config, c.laneZ)
          for (const s of cranes) {
            if (!named(shc.id) && !named(s.id)) continue
            // the stretch of rail the crane covers while the SHC crosses
            const a = gantryPositionAt(s, Math.max(c.from, state.now))
            const b = gantryPositionAt(s, c.to)
            if (c.x > Math.min(a, b) - half + 1e-6 && c.x < Math.max(a, b) + half - 1e-6)
              messages.push(`${shc.id} crosses the rail at X ${c.x.toFixed(1)} m into ${s.id} (${a.toFixed(1)} to ${b.toFixed(1)} m), ${c.from.toFixed(1)} to ${c.to.toFixed(1)} s`)
          }
        }
      }
      return messages
    },
  },
  {
    id: 'sts.boom-working',
    reads: ['time'],
    description:
      'STS booms (#298): no hoist or trolley motion unless the boom is at its working angle, and no gantry travel ' +
      'during a boom transition. Mode off has no boom motion, so it always holds there.',
    check(state, config) {
      const messages: string[] = []
      // early exit: mode off has no boom motion, and with no boom segment planned no move can overlap one
      if (state.subsystems.boom !== 'real') return messages
      const working = stsBoom(config).workingDeg
      for (const s of Object.values(state.sts)) {
        if (!s.motion.some((m) => m.axis === 'boom') && s.boomDeg === working) continue
        const booms = s.motion.filter((m) => m.axis === 'boom' && m.t1 > m.t0)
        const angleAt = (t: number): number => boomAngleAt(booms, t, s.boomDeg ?? working)
        for (const m of s.motion) {
          if (m.axis === 'boom' || m.t1 <= m.t0 || m.from === m.to) continue
          const during = booms.find((b) => m.t0 < b.t1 && b.t0 < m.t1)
          if (m.axis === 'gantry' && during) messages.push(`${s.id} gantries during a boom transition (${during.t0.toFixed(1)}–${during.t1.toFixed(1)} s)`)
          // a move that is over (ended by now) is history: the boom may have been planned up after it
          if ((m.axis === 'hoist' || m.axis === 'trolley') && (during || (m.t1 > state.now + 1e-9 && Math.abs(angleAt((m.t0 + m.t1) / 2) - working) > 1e-9)))
            messages.push(`${s.id} ${m.axis} moves at ${m.t0.toFixed(1)} s with the boom off its working angle`)
        }
      }
      return messages
    },
  },
  {
    id: 'sts.boom-clear',
    reads: ['time'],
    description:
      'STS booms (#302, #568): a crane never stands, gantries or lowers its boom over the bridge or funnel of a vessel on the ' +
      'quay that its lowered boom cannot clear, unless the boom is fully up. Mode off never raises or lowers one: not checked.',
    check(state, config) {
      const messages: string[] = []
      if (state.subsystems.boom !== 'real') return messages
      const { stowedDeg, workingDeg } = stsBoom(config)
      const { now } = state
      for (const s of Object.values(state.sts)) {
        const booms = s.motion.filter((m) => m.axis === 'boom' && m.t1 > m.t0)
        if (booms.length === 0 && s.boomDeg === stowedDeg) continue
        // a vessel still mooring is not alongside yet: the cranes over its berth raise their booms meanwhile
        const obstacles = boomObstacles({ state, config }, s.id).filter((o) => state.vessels[o.vesselId].status !== 'mooring')
        if (obstacles.length === 0) continue
        const standsAt = (t: number) => ({ t, from: gantryPositionAt(s, t), to: gantryPositionAt(s, t) })
        const places = [standsAt(now), ...booms.filter((b) => b.t1 > now).map((b) => standsAt(b.t1))]
        for (const g of s.motion) {
          if (g.axis !== 'gantry' || g.t1 <= now) continue
          const t = Math.max(g.t0, now)
          places.push({ t, from: gantryPositionAt(s, t), to: g.to })
        }
        for (const { t, from, to } of places) {
          if (boomAngleAt(booms, t, s.boomDeg ?? workingDeg) === stowedDeg) continue
          const hit = obstacles.find((o) => Math.min(from, to) <= o.toX && Math.max(from, to) >= o.fromX)
          if (hit) messages.push(`${s.id} has its boom down over the ${hit.kind} of ${hit.vesselId} (X ${from.toFixed(1)} to ${to.toFixed(1)} m) at ${t.toFixed(1)} s`)
        }
      }
      return messages
    },
  },
  {
    id: 'sts.class-limits',
    reads: ['equipment'],
    description:
      'STS class limits (#303): no hoist segment ends above the crane\'s lift height and no trolley segment ends seaward of ' +
      'its outreach (measured from the waterside rail).',
    check(state, config) {
      const messages: string[] = []
      const eps = 1e-6
      for (const s of Object.values(state.sts)) {
        const { liftHeightM, outreachM, craneClass } = stsLimits(config, s.id)
        for (const m of s.motion) {
          if (m.axis === 'hoist' && Math.max(m.from, m.to) > liftHeightM + eps)
            messages.push(`${s.id} (${craneClass}) hoists to ${Math.max(m.from, m.to).toFixed(2)} m, above its ${liftHeightM} m lift height`)
          if (m.axis === 'trolley' && STS_WATER_RAIL_Z - Math.min(m.from, m.to) > outreachM + eps)
            messages.push(`${s.id} (${craneClass}) trolleys ${(STS_WATER_RAIL_Z - Math.min(m.from, m.to)).toFixed(2)} m out, beyond its ${outreachM} m outreach`)
        }
      }
      return messages
    },
  },
  {
    id: 'stowage.order',
    reads: ['vessel', 'container'],
    description:
      'Stowage order: a box on board never lies above an empty cell. Every filled load slot above the bottom tier of its ' +
      'section (hold floor or hatch cover) has a box directly below it, so lower tiers are loaded before upper tiers. ' +
      'A 20 ft box never sits on a 40 ft box, and a 40 ft box rests only on a 40 ft box or on two filled 20 ft halves. ' +
      'A ROB box below counts as a box (#446).',
    scoped: true,
    check(state, _config, scope) {
      const messages: string[] = []
      // nothing on a vessel the event did not touch is checked: skip the scan of every slot
      if (scope && scope.vessels.size === 0) return messages
      if (!anyVesselFails(state, scope, cellsInOrder)) return messages
      const filled = new Map<string, ('aft' | 'fore' | null)[]>()
      const loads = []
      const boxes = []
      for (const s of filledVesselSlots(state, scope)) {
        const key = `${s.vesselId}:${s.bay}:${s.row}:${s.tier}`
        filled.set(key, [...(filled.get(key) ?? []), s.half])
        boxes.push(s)
        if (s.purpose === 'load' || s.purpose === 'transshipment') loads.push(s)
      }
      // #446: a box stowed over a layered ROB layer rests on it
      for (const vessel of Object.values(state.vessels)) {
        if (scope && !scope.vessels.has(vessel.id)) continue
        for (const b of vessel.robBoxes ?? []) {
          const key = `${vessel.id}:${b.bay}:${b.row}:${b.tier}`
          filled.set(key, [...(filled.get(key) ?? []), b.half])
        }
      }
      // TT-R07: no 20 ft box on a 40 ft box; a 40 ft box only on a 40 ft box or on two 20 ft halves (cell-level, per section)
      for (const s of boxes) {
        if (isStackBase(vesselClass(state.vessels[s.vesselId].sizeClass), s.row, s.tier)) continue
        const below = filled.get(`${s.vesselId}:${s.bay}:${s.row}:${s.tier - 1}`) ?? []
        if (s.half !== null && below.includes(null))
          messages.push(`20 ft box ${s.containerId} in ${s.id} sits on a 40 ft box (bay ${s.bay} row ${s.row} tier ${s.tier - 1})`)
        else if (s.half === null && below.length === 1 && below[0] !== null)
          messages.push(`40 ft box ${s.containerId} in ${s.id} sits on a single 20 ft half (bay ${s.bay} row ${s.row} tier ${s.tier - 1})`)
      }
      for (const s of loads) {
        if (isStackBase(vesselClass(state.vessels[s.vesselId].sizeClass), s.row, s.tier)) continue
        const below = filled.get(`${s.vesselId}:${s.bay}:${s.row}:${s.tier - 1}`) ?? []
        if (!below.some((h) => h === null || s.half === null || h === s.half))
          messages.push(`box ${s.containerId} in ${s.id} lies above an empty cell (bay ${s.bay} row ${s.row} tier ${s.tier - 1})`)
      }
      return messages
    },
  },
  {
    id: 'stowage.no-floating',
    reads: ['vessel', 'container'],
    description:
      'No floating box (#174): every box on board (discharge, load, transshipment and ROB) above its stack base has a box ' +
      'directly below it in the same bay and row (a half needs a half or a whole cell below). Stack bases are the hull floor ' +
      'or hatch cover (`isStackBase`). Checked on arrival and after every vessel move.',
    scoped: true,
    check(state, _config, scope) {
      const messages: string[] = []
      // nothing on a vessel the event did not touch is checked: skip the scan of every slot
      if (scope && scope.vessels.size === 0) return messages
      if (!anyVesselFails(state, scope, cellsFloatFree)) return messages
      const occupied = new Map<string, ('aft' | 'fore' | null)[]>()
      const onBoard: { label: string; vesselId: string; bay: number; row: number; tier: number; half: 'aft' | 'fore' | null }[] = []
      for (const s of filledVesselSlots(state, scope)) {
        const key = `${s.vesselId}:${s.bay}:${s.row}:${s.tier}`
        occupied.set(key, [...(occupied.get(key) ?? []), s.half])
        onBoard.push({ label: `box ${s.containerId} in ${s.id}`, vesselId: s.vesselId, bay: s.bay, row: s.row, tier: s.tier, half: s.half })
      }
      for (const vessel of Object.values(state.vessels)) {
        if (scope && !scope.vessels.has(vessel.id)) continue
        for (const b of vessel.robBoxes ?? []) {
          const key = `${vessel.id}:${b.bay}:${b.row}:${b.tier}`
          occupied.set(key, [...(occupied.get(key) ?? []), b.half])
          onBoard.push({ label: `ROB box ${b.slotId}`, vesselId: vessel.id, bay: b.bay, row: b.row, tier: b.tier, half: b.half })
        }
      }
      for (const b of onBoard) {
        const spec = vesselClass(state.vessels[b.vesselId].sizeClass)
        if (isStackBase(spec, b.row, b.tier)) continue
        const below = occupied.get(`${b.vesselId}:${b.bay}:${b.row}:${b.tier - 1}`) ?? []
        if (!below.some((h) => h === null || b.half === null || h === b.half))
          messages.push(`${b.label} floats (bay ${b.bay} row ${b.row} tier ${b.tier}): nothing below it`)
      }
      return messages
    },
  },
  {
    id: 'stowage.cell-free',
    reads: ['vessel', 'container'],
    description:
      'Cell free (#202): a box is never loaded on board into a cell (bay, row, tier; either half for a 40, the same half for a 20) ' +
      'that already holds a box, whether a slot box or a ROB box. Two filled slots or ROB boxes never overlap in a cell.',
    scoped: true,
    check(state, _config, scope) {
      const messages: string[] = []
      // nothing on a vessel the event did not touch is checked: skip the scan of every slot
      if (scope && scope.vessels.size === 0) return messages
      if (!anyVesselFails(state, scope, cellsFree)) return messages
      const cells = new Map<string, { label: string; half: 'aft' | 'fore' | null }[]>()
      const put = (vesselId: string, bay: number, row: number, tier: number, label: string, half: 'aft' | 'fore' | null) => {
        const key = `${vesselId}:${bay}:${row}:${tier}`
        const held = cells.get(key) ?? []
        for (const h of held)
          if (h.half === null || half === null || h.half === half) messages.push(`${vesselId}: ${label} shares bay ${bay} row ${row} tier ${tier} with ${h.label}`)
        held.push({ label, half })
        cells.set(key, held)
      }
      for (const s of filledVesselSlots(state, scope)) {
        put(s.vesselId, s.bay, s.row, s.tier, `box ${s.containerId} in slot ${s.id}`, s.half)
      }
      for (const vessel of Object.values(state.vessels)) {
        if (scope && !scope.vessels.has(vessel.id)) continue
        for (const b of vessel.robBoxes ?? []) put(vessel.id, b.bay, b.row, b.tier, `ROB box in slot ${b.slotId}`, b.half)
      }
      return messages
    },
  },
  {
    id: 'rob.floor',
    reads: ['vessel', 'container'],
    description:
      'ROB floor (#446): no slot is booked and no box stowed at or below a ROB box of its stack (bay, row, hold or deck): ' +
      'discharge and load start above the layered ROB.',
    scoped: true,
    check(state, _config, scope) {
      const messages: string[] = []
      const slots: VesselSlotState[] = []
      if (scope) {
        for (const id of scope.containers) {
          const box = state.containers[id]
          if (box?.custody.kind !== 'vesselSlot') continue
          const slot = state.vesselSlots[box.custody.id]
          if (slot) slots.push(slot)
        }
      } else slots.push(...Object.values(state.vesselSlots))
      for (const slot of slots) {
        const top = robTopsOf(state.vessels[slot.vesselId]?.robBoxes).get(stackKey(slot.bay, slot.row, slot.deck))?.tier
        if (top !== undefined && slot.tier <= top)
          messages.push(`${slot.vesselId}: slot ${slot.id} (${slot.purpose}) lies at or below a ROB box of its stack (ROB top tier ${top})`)
      }
      return messages
    },
  },
  {
    id: 'rob.no-deck-over-opened-hatch',
    reads: ['vessel'],
    description:
      'No deck ROB over an opened hatch (#446): no ROB box stands on a hatch panel the call removes (restows are out of scope).',
    scoped: true,
    check(state, _config, scope) {
      const messages: string[] = []
      const vessels = scope ? [...scope.vessels] : Object.keys(state.vessels)
      for (const id of vessels) {
        const vessel = state.vessels[id]
        const deckRob = deckRobOf(vessel?.robBoxes)
        if (!vessel || deckRob.length === 0) continue
        for (const panelId of vessel.hatchPanelIds ?? []) {
          const panel = state.hatchPanels[panelId]
          if (!panel?.opens) continue
          const on = deckRob.filter((b) => b.bay === panel.bay && b.row >= panel.rowFrom && b.row < panel.rowTo)
          if (on.length > 0) messages.push(`${id}: hatch panel ${panel.id} opens this call under ${on.length} deck ROB box(es), e.g. ${on[0].slotId}`)
        }
      }
      return messages
    },
  },
  {
    id: 'bay.discharged-before-load',
    reads: ['vessel', 'container'],
    description:
      'Bay discharged before loaded (spec #443): no load or transshipment box lands in a bay (deck or hold) while that bay of ' +
      'the vessel still has a discharge box aboard, whichever STS works it.',
    scoped: true,
    check(state, _config, scope) {
      const messages: string[] = []
      const loaded: VesselSlotState[] = []
      if (scope) {
        // only a box that just landed can break the rule: a bay's discharge only ever shrinks
        for (const id of scope.containers) {
          const box = state.containers[id]
          if (box?.custody.kind !== 'vesselSlot') continue
          const slot = state.vesselSlots[box.custody.id]
          if (slot && slot.containerId === id && slot.purpose !== 'discharge') loaded.push(slot)
        }
      } else {
        for (const s of Object.values(state.vesselSlots)) if (s.containerId && s.purpose !== 'discharge') loaded.push(s)
      }
      if (loaded.length === 0) return messages
      const aboardByVessel = new Map<string, Map<number, string[]>>()
      const dischargeAboard = (vesselId: string): Map<number, string[]> => {
        let byBay = aboardByVessel.get(vesselId)
        if (!byBay) {
          byBay = new Map()
          for (const s of vesselSlotsOf(state, vesselId)) {
            if (s.purpose !== 'discharge' || !s.containerId) continue
            const held = byBay.get(s.bay)
            if (held) held.push(s.containerId)
            else byBay.set(s.bay, [s.containerId])
          }
          aboardByVessel.set(vesselId, byBay)
        }
        return byBay
      }
      for (const slot of loaded) {
        const held = dischargeAboard(slot.vesselId).get(slot.bay)
        if (!held) continue
        const named = held.slice(0, 3).join(', ') + (held.length > 3 ? ` and ${held.length - 3} more` : '')
        messages.push(
          `${slot.vesselId}: box ${slot.containerId} was loaded in ${slot.id} (bay ${slot.bay}, ${slot.deck ? 'deck' : 'hold'}) ` +
          `while bay ${slot.bay} still has ${held.length} discharge box(es) aboard: ${named}`,
        )
      }
      return messages
    },
  },
  {
    id: 'hull.profile',
    reads: ['vessel', 'container'],
    description:
      'Hull profile (spec #116): below deck the holds narrow towards the keel, so a box on board never occupies a cell ' +
      'outside the usable rows of its tier (`holdRows` of the vessel class). Planning, ROB fill and loading only use cells inside the profile.',
    scoped: true,
    check(state, _config, scope) {
      const messages: string[] = []
      // nothing on a vessel the event did not touch is checked: skip the scan of every slot
      if (scope && scope.vessels.size === 0) return messages
      if (!anyVesselFails(state, scope, cellsInHull)) return messages
      for (const s of filledVesselSlots(state, scope)) {
        const spec = vesselClass(state.vessels[s.vesselId].sizeClass)
        if (!isCellUsable(spec, s.row, s.tier))
          messages.push(`box ${s.containerId} in ${s.id} is outside the ${spec.label} hull profile (bay ${s.bay} row ${s.row} tier ${s.tier})`)
      }
      return messages
    },
  },
  {
    id: 'landside.segregation',
    reads: ['equipment'],
    description:
      'Safety segregation: external trucks only ever stand on landside road nodes and never come within the waterside network ' +
      '(landside of every block stack at all times, now and at every breakpoint of their planned motion), and SHCs only stand on ' +
      'waterside lane-graph nodes, so they never use the public gate or the landside roads.',
    scoped: true,
    check(state, config, scope) {
      const messages: string[] = []
      const trucks = Object.values(state.trucks).filter((t) => !scope || scope.equipment.has(t.id))
      const lanes = laneGraphOf(config)
      if (trucks.length > 0 && hasLandside(config)) {
        const graph = landsideGraphOf(config)
        const landsideZ = landsideStartZ(graph)
        for (const t of trucks) {
          if (!graph.nodes[t.nodeId]) {
            if (lanes.nodes[t.nodeId]) messages.push(`${t.id} is on the waterside lane graph (node ${t.nodeId})`)
            messages.push(`${t.id} is at ${t.nodeId}, which is not a landside road node`)
            continue
          }
          const times = new Set<number>([state.now])
          for (const s of t.motion) for (const at of [s.t0, s.t1]) if (at >= state.now) times.add(at)
          for (const at of [...times].sort((a, b) => a - b)) {
            const p = truckPositionAt(graph, t, at)
            if (p.z < landsideZ) {
              messages.push(`${t.id} reaches Z ${p.z.toFixed(1)} m at t=${at.toFixed(1)} s, inside the waterside area (landside starts at Z ${landsideZ.toFixed(1)} m)`)
              break
            }
          }
        }
      }
      const gateZ = hasLandside(config) ? landsideStartZ(landsideGraphOf(config)) : Infinity
      for (const id in state.shcs) {
        const shc = state.shcs[id]
        if (shc.nodeId.startsWith('ls:') || !lanes.nodes[shc.nodeId]) messages.push(`${shc.id} is at ${shc.nodeId}, which is not a waterside lane node (SHCs never use the public gate)`)
        else if (lanes.nodes[shc.nodeId].z >= gateZ) messages.push(`${shc.id} is at ${shc.nodeId}, in the landside area`)
      }
      return messages
    },
  },
  {
    id: 'landside.stall-exclusive',
    reads: ['equipment'],
    description:
      'No two trucks claim the same transfer stall (or holding position): a stall is reserved for one truck from its admission until ' +
      'it has driven clear, the stall records that truck, and the truck records the stall (TT-R16).',
    check(state) {
      const messages: string[] = []
      const ls = state.landside
      if (!ls) return messages
      // a truck that has driven out of its stall keeps `stallId` for its exit trip but no longer holds it
      const claims = (key: 'stallId' | 'holdingId') => {
        const by = new Map<string, string[]>()
        for (const t of Object.values(state.trucks)) {
          const id = t[key]
          if (id === null || (key === 'stallId' && t.status === 'routing-to-exit')) continue
          by.set(id, [...(by.get(id) ?? []), t.id])
        }
        return by
      }
      for (const [key, what, table] of [
        ['stallId', 'stall', ls.stalls],
        ['holdingId', 'holding position', ls.holding],
      ] as const) {
        for (const [id, trucks] of claims(key))
          if (trucks.length > 1) messages.push(`${what} ${id} is claimed by ${trucks.join(' and ')}`)
          else if (table[id]?.truckId !== trucks[0]) messages.push(`${trucks[0]} claims ${what} ${id}, which records ${table[id]?.truckId ?? 'nobody'}`)
        for (const entry of Object.values(table)) {
          if (entry.truckId === null) continue
          const truck = state.trucks[entry.truckId]
          if (!truck || truck[key] !== entry.id) messages.push(`${what} ${entry.id} records ${entry.truckId}, which does not claim it`)
        }
      }
      return messages
    },
  },
  {
    id: 'landside.waiting-off-road',
    reads: ['equipment', 'time'],
    description:
      'A truck that is waiting (in the gate queue, at a kiosk, in a holding position) never stands on a road or a junction: ' +
      'queued trucks stand on queue nodes, kiosk waiters on lane nodes and holding trucks on their own holding spur (TT-R16).',
    check(state, config) {
      const messages: string[] = []
      if (!hasLandside(config)) return messages
      const graph = landsideGraphOf(config)
      for (const id in state.trucks) {
        const t = state.trucks[id]
        if (!WAITING_TRUCK_STATUSES.has(t.status)) continue
        const node = graph.nodes[t.nodeId]
        if (node?.kind === 'road') messages.push(`${t.id} (${t.status}) waits on the road node ${t.nodeId}`)
        // standing still now (no planned segment under way): its position must lie outside every road and junction
        if (t.motion.some((s) => s.t0 <= state.now && state.now < s.t1)) continue
        const p = truckPositionAt(graph, t, state.now)
        if (t.status === 'holding') {
          // it keeps its holding position (its node is already the stall once the stall is assigned) until it drives out
          const h = graph.holding.find((x) => x.id === t.holdingId)
          if (!h || Math.abs(p.x - h.x) > 1e-6 || Math.abs(p.z - h.z) > 1e-6)
            messages.push(`${t.id} is holding but stands at (${p.x.toFixed(1)}, ${p.z.toFixed(1)}), not in its holding position ${t.holdingId ?? 'none'}`)
        }
        for (const zone of roadZonesOf(graph)) {
          if (p.x > zone.x0 && p.x < zone.x1 && p.z > zone.z0 && p.z < zone.z1) {
            messages.push(`${t.id} (${t.status}) stands at (${p.x.toFixed(1)}, ${p.z.toFixed(1)}) inside ${zone.kind} zone ${zone.id}`)
            break
          }
        }
      }
      return messages
    },
  },
  {
    id: 'landside.stall-reverse-in',
    reads: ['equipment'],
    description:
      'Trucks reverse into a transfer stall and drive out forwards (#455): every drive leg that ends at a stall node is marked ' +
      'reverse, and no leg that starts at a stall node is.',
    check(state, config) {
      const messages: string[] = []
      if (!hasLandside(config)) return messages
      const stalls = stallPointsOf(landsideGraphOf(config))
      for (const id in state.trucks) {
        const t = state.trucks[id]
        let found = stallReverseChecked.get(t.motion)
        if (found === undefined) {
          found = stallReverseProblem(t.motion, stalls)
          stallReverseChecked.set(t.motion, found)
        }
        if (found !== null) messages.push(`${t.id} ${found}`)
      }
      return messages
    },
  },
  {
    id: 'landside.leaves-complete',
    reads: ['equipment'],
    description: 'A truck drives out of the terminal only after all its transfers are complete: every drop and pick leg is done before it drives out of its stall (TT-R16).',
    check(state) {
      const messages: string[] = []
      for (const t of Object.values(state.trucks)) {
        if (t.status !== 'routing-to-exit') continue
        const open = t.legs.filter((l) => !l.done)
        if (open.length > 0) messages.push(`${t.id} is leaving with ${open.length} unfinished transfer(s): ${open.map((l) => `${l.kind} ${l.containerId}`).join(', ')}`)
      }
      return messages
    },
  },
  {
    id: 'landside.stranded-truck',
    reads: ['equipment', 'time'],
    description:
      `A truck that has stood at its transfer stall for more than ${STALL_STRAND_LIMIT_S} s is stranded when no ASC of its block is working ` +
      'and no open job of the block can start (TT-175): a stacking job waiting on "full" is retried when room appears, and a truck never ' +
      'holds a stall for a drop into a block without room.',
    check(state, config) {
      const messages: string[] = []
      const ls = state.landside
      if (!ls || !hasLandside(config) || state.subsystems.asc === 'off') return messages
      for (const id in state.trucks) {
        const t = state.trucks[id]
        if ((t.status !== 'at-stall' && t.status !== 'being-served') || t.stallId === null || t.atStallAt === null) continue
        // every transfer done: the truck waits for an outbound slot (its exit reservation), not for an ASC. TT-183: the exit-slot
        // wait has the same limit as the stall wait, per truck and slot (`exitSince`): trucks leaving by other lanes do not excuse it
        if (t.legs.every((l) => l.done)) {
          if (carrierAt(state, t.stallId)) continue // #577: the last carrier still drives off its trailer
          const exitWaitS = state.now - exitSince(state, t)
          if (exitWaitS > STALL_STRAND_LIMIT_S)
            messages.push(
              `${t.id} has waited ${exitWaitS.toFixed(0)} s at stall ${t.stallId} for an outbound slot (limit ${STALL_STRAND_LIMIT_S} s): ` +
                'its transfers are done, its exit reservation has not started and no truck has left through its lane',
            )
          continue
        }
        const waitedS = state.now - waitingSince(state, t, t.atStallAt)
        if (waitedS <= STALL_STRAND_LIMIT_S) continue
        const blockId = ls.stalls[t.stallId]?.blockId
        if (blockId === undefined) continue
        if (ls.gateArea) {
          // #577: beside the gate the truck waits for a carrier, and for the ASCs of the blocks its boxes come from
          if (ls.gateArea.asking || Object.values(ls.gateArea.carriers).some((c) => c.status !== 'parked')) continue
          const fetching = Object.values(state.ascJobs).filter((j) => j.truckId === t.id)
          const blocks = new Set(fetching.map((j) => j.blockId))
          if (Object.values(state.ascs).some((a) => blocks.has(a.blockId) && a.status !== 'idle')) continue
          if (Object.values(state.ascJobs).some((j) => blocks.has(j.blockId) && j.ascId === null && jobCanStart(state, j))) continue
          messages.push(`${t.id} has waited ${waitedS.toFixed(0)} s at place ${t.stallId} (limit ${STALL_STRAND_LIMIT_S} s) with every land-side carrier parked and no box that can come: ${t.legs.filter((l) => !l.done).map((l) => `${l.kind} ${l.containerId}`).join(', ')}`)
          continue
        }
        if (Object.values(state.ascs).some((a) => a.blockId === blockId && a.status !== 'idle')) continue
        const open = Object.values(state.ascJobs).filter((j) => j.blockId === blockId && j.ascId === null)
        if (open.some((j) => jobCanStart(state, j))) continue
        const jobs = open.map((j) => `${j.id} (${j.kind ?? 'stack'}, ${j.allocation})`).join(', ') || 'no open job'
        messages.push(
          `${t.id} has waited ${waitedS.toFixed(0)} s at stall ${t.stallId} (limit ${STALL_STRAND_LIMIT_S} s) with no ASC of ${blockId} working ` +
            `and no job that can start: ${jobs}`,
        )
      }
      return messages
    },
  },
  {
    id: 'landside.carriers-on-own-road',
    reads: ['equipment'],
    description:
      'Land-side shuttle carriers (#577) stay on their own road, from the landside pads of the blocks to the truck places: never on the ' +
      "trucks' roads, the waterside lanes or under each other's boxes, and a carrier and the job it works name each other.",
    check(state, config) {
      const messages: string[] = []
      const area = state.landside?.gateArea
      const graph = landCarrierGraphOf(config)
      if (!area || !graph) return messages
      for (const c of Object.values(area.carriers)) {
        if (!graph.nodes[c.nodeId]) messages.push(`${c.id} is at ${c.nodeId}, which is not on the land-side carriers' road`)
        if (c.jobId !== null && area.jobs[c.jobId]?.carrierId !== c.id) messages.push(`${c.id} works job ${c.jobId}, which names ${area.jobs[c.jobId]?.carrierId ?? 'no carrier'}`)
      }
      for (const j of Object.values(area.jobs)) if (j.carrierId !== null && area.carriers[j.carrierId]?.jobId !== j.id) messages.push(`job ${j.id} names ${j.carrierId}, which does not work it`)
      return messages
    },
  },
  {
    id: 'landside.trailer-stands-still',
    reads: ['equipment'],
    description:
      'A land-side carrier (#577) drives over a trailer only while its truck stands in its place: the carrier comes after the truck has ' +
      'backed in, and the truck pulls out after the carrier has driven clear.',
    check(state, config) {
      const messages: string[] = []
      const area = state.landside?.gateArea
      const graph = landCarrierGraphOf(config)
      if (!area || !graph) return messages
      for (const c of Object.values(area.carriers)) {
        const p = landCarrierPositionAt(graph, c, state.now)
        // over a place: past the edge of the trailer, whose tail points at the carriers' road
        const place = graph.places.find((s) => Math.abs(s.x - p.x) < 1 && s.z - p.z < CARRIER_CLEAR_M - 0.5)
        if (!place) continue
        const truck = Object.values(state.trucks).find((t) => t.stallId === place.id && t.status !== 'routing-to-exit')
        if (!truck || (truck.status !== 'at-stall' && truck.status !== 'being-served')) messages.push(`${c.id} is over place ${place.id}, where ${truck ? `${truck.id} is ${truck.status}` : 'no truck stands'}`)
      }
      return messages
    },
  },
  {
    id: 'rail.wagon-load',
    reads: ['equipment'],
    description:
      'What stands on a train (#564) follows the wagon rules at every moment: no two boxes in one place, no wagon over its weight, no ' +
      'top box over an empty place or heavier than the boxes under it, no 20 ft box on top.',
    scoped: true,
    check(state, config, scope) {
      const messages: string[] = []
      const layout = railLayoutOf(config)
      if (!state.rail || !layout) return messages
      const train = trainWagons(layout, (config.rail as RailConfig).wagons)
      for (const t of scope ? touchedTrains(state.rail.trains, scope) : Object.values(state.rail.trains)) {
        const placed = Object.entries(t.wagonBoxes).map(([id, containerId]) => ({ ...parseWagonPlaceId(id), containerId }))
        const boxes = new Map(placed.map((p) => [p.containerId, trainBoxToPlace(state.containers[p.containerId])]))
        for (const m of trainPlanProblems(train, boxes, placed)) messages.push(`${t.id}: ${m}`)
      }
      return messages
    },
  },
  {
    id: 'rail.gantry-order',
    reads: ['equipment', 'time'],
    description: `The rail gantries (#602) share one pair of rails: they keep their order along the tracks, their middles at least ${GANTRY_M} m apart.`,
    check(state, config) {
      const messages: string[] = []
      if (!config.rail?.gantries || !state.rail) return messages
      const at = Object.values(state.rail.stackers).map((g) => ({ id: g.id, x: alongAt(g, state.now) }))
      for (let i = 1; i < at.length; i++) {
        const gapM = at[i].x - at[i - 1].x
        if (gapM < GANTRY_M - 1e-6) messages.push(`${at[i - 1].id} (${at[i - 1].x.toFixed(1)} m) and ${at[i].id} (${at[i].x.toFixed(1)} m) are ${gapM.toFixed(1)} m apart`)
      }
      return messages
    },
  },
  {
    id: 'rail.gantry-clear-of-tractors',
    reads: ['equipment', 'time'],
    description: "No tractor is between or under a rail gantry's legs on the side of its road (#626): on a link there, every gantry is at least half its length and half a cassette away.",
    check(state, config) {
      const messages: string[] = []
      const layout = config.rail?.gantries ? railLayoutOf(config) : null
      if (!layout?.gantries || !state.rail?.tractors) return messages
      const graph = landsideGraphOf(config)
      const legZ = layout.trackZ + GANTRY_LEG_M
      for (const t of Object.values(state.rail.tractors)) {
        const vehicle = t.status === 'towing' ? state.trucks[t.cassetteId as string] : t
        if (!vehicle || vehicle.motion.length === 0) continue
        const at = truckPositionAt(graph, vehicle, state.now)
        // on a link with its middle near the sills; on the lane beside them (3.8 m off) it only drives past
        if (at.z > legZ + 3 || at.z < legZ - TRACTOR_HALF_M || !layout.legCrossings.some((c) => Math.abs(c.x - at.x) < 0.1)) continue
        for (const g of Object.values(state.rail.stackers)) {
          const gapM = Math.abs(alongAt(g, state.now) - at.x)
          if (gapM < GANTRY_M / 2 + CASSETTE_HALF_W_M) messages.push(`${t.id} drives through the legs of ${g.id}, ${gapM.toFixed(1)} m from its middle`)
        }
      }
      return messages
    },
  },
  {
    id: 'rail.cassette-towed',
    reads: ['equipment', 'time'],
    description:
      'A cassette (#602) cannot drive: it is on the road only with a tractor under it, a tractor has one cassette at a time, and the two name each other. ' +
      `None is forgotten: a cassette waits for a tractor only while none is free, and a tractor gets on within ${TRACTOR_IDLE_LIMIT_S} s of its last move.`,
    check(state) {
      const messages: string[] = []
      const tractors = state.rail?.tractors
      if (!tractors) return messages
      for (const t of Object.values(tractors)) {
        const cassette = t.cassetteId === null ? null : state.trucks[t.cassetteId]?.tractor?.cassette
        if (state.now > tractorDueAt(state, t)) messages.push(`${t.id} is ${t.status} with ${t.cassetteId} and has not moved for over ${TRACTOR_IDLE_LIMIT_S} s`)
        if (t.status === 'free' ? t.cassetteId !== null : cassette?.tractorId !== t.id) messages.push(`${t.id} is ${t.status} with ${t.cassetteId ?? 'no cassette'}, which names ${cassette?.tractorId ?? 'no tractor'}`)
      }
      const free = Object.values(tractors).find((t) => t.status === 'free')
      for (let i = 0; ; i++) {
        const id = cassetteId(i)
        const truck = state.trucks[id]
        const cassette = truck?.tractor?.cassette
        if (!cassette) break
        if (cassette.tractorId === null) {
          if (cassette.waitsFor !== null && free) messages.push(`${id} waits for a tractor while ${free.id} is free`)
          if (cassette.waitsFor === null && truck.status === 'waiting-for-tractor') messages.push(`${id} is waiting-for-tractor, but no tractor is asked for`)
        }
        const tractor = cassette.tractorId === null ? null : tractors[cassette.tractorId]
        if (tractor && tractor.cassetteId !== id) messages.push(`${id} names ${tractor.id}, which has ${tractor.cassetteId ?? 'no cassette'}`)
        if ((truck.status === 'routing-to-stall' || truck.status === 'routing-to-track') && tractor?.status !== 'towing') messages.push(`${id} is ${truck.status} without a tractor under it`)
      }
      return messages
    },
  },
  {
    id: 'yard.no-progress',
    reads: ['equipment', 'time'],
    description:
      `A block that holds a claimed job, with all its ASCs idle, has made no ASC progress for more than ${STALL_STRAND_LIMIT_S} s, ` +
      'and no pending event can start any of its jobs, is deadlocked (TT-183). A job in flight (an asked decision or a pending ' +
      'allocation) or a pending event of its block, its ASCs, boxes, trucks or stalls is not: the block is still moving.',
    check(state, config) {
      const messages: string[] = []
      for (const b of stuckYardBlocks(state, config, state.now, STALL_STRAND_LIMIT_S)) {
        const idleS = state.now - b.progressAt
        const sample = b.claimed
          .slice(0, 3)
          .map((j) => `${j.id} ${j.containerId}${j.kind === undefined ? '' : ` (${j.kind})`}`)
          .join(', ')
        messages.push(
          `${b.blockId} has ${b.claimed.length} claimed job(s) (${sample}) and ${b.open.length - b.claimed.length} other open, ` +
            `no ASC working for ${idleS.toFixed(0)} s (limit ${STALL_STRAND_LIMIT_S} s), and no job can start or event pending`,
        )
      }
      return messages
    },
  },
  {
    id: 'hatch.no-removal-with-boxes-on-top',
    reads: ['equipment'],
    description:
      'A hatch panel is only lifted off once the boxes stowed on it are gone: a panel that is lifted or in laydown has no discharge box on it.',
    scoped: true,
    check(state, _config, scope) {
      const messages: string[] = []
      for (const p of panelsToCheck(state, scope)) {
        if (p.status !== 'lifted' && p.status !== 'in-laydown') continue
        const boxes = deckBoxesOn(state, p).filter((b) => b.slot.purpose === 'discharge')
        if (boxes.length > 0)
          messages.push(`hatch panel ${p.id} was lifted with ${boxes.length} box(es) on top (${boxes[0].containerId} in ${boxes[0].slot.id})`)
      }
      return messages
    },
  },
  {
    id: 'hatch.no-lift-before-lashing-release',
    reads: ['equipment'],
    description:
      'A hatch panel is lifted only after its lashing was released: a lifted, laid-down or replaced panel has a lashing release at or before its lift.',
    scoped: true,
    check(state, _config, scope) {
      const messages: string[] = []
      for (const p of panelsToCheck(state, scope)) {
        if (p.status !== 'lifted' && p.status !== 'in-laydown' && p.status !== 'replaced') continue
        if (p.lashingReleasedAt === null || p.liftedAt === null || p.lashingReleasedAt > p.liftedAt)
          messages.push(
            `hatch panel ${p.id} is ${p.status} but its lashing was not released before the lift (released ${p.lashingReleasedAt}, lifted ${p.liftedAt})`,
          )
      }
      return messages
    },
  },
  {
    id: 'hatch.no-hold-access-through-closed-hatch',
    reads: ['equipment'],
    description:
      'No hold access through a closed hatch: an STS spreader never goes below the hatch plane over a panel that is secured, unsecured or ' +
      'replaced (positions are the end of the planned motion).',
    scoped: true,
    check(state, _config, scope) {
      const messages: string[] = []
      for (const sts of Object.values(state.sts)) {
        if (!sts.vesselId || (scope && !scope.equipment.has(sts.id))) continue
        const vessel = state.vessels[sts.vesselId]
        if (!vessel.hatchPanelIds) continue
        const spec = vesselClass(vessel.sizeClass)
        for (const bay of sts.bays) {
          for (let i = 0; i < spec.hatch.panels; i++) {
            const p = state.hatchPanels[hatchPanelId(vessel.id, bay, i)]
            if (!p || p.status === 'lifted' || p.status === 'in-laydown') continue
            const over = Math.abs(sts.gantryX - p.home.x) <= p.lengthM / 2 && Math.abs(sts.trolleyZ - p.home.z) <= p.widthM / 2
            if (over && sts.hoistY < p.home.y - 0.25)
              messages.push(
                `${sts.id} reaches into the hold of bay ${bay} through the ${p.status} hatch panel ${p.id} (hoist ${sts.hoistY.toFixed(2)} m, hatch ${p.home.y} m)`,
              )
          }
        }
      }
      return messages
    },
  },
  {
    id: 'hatch.no-deck-load-on-missing-hatch',
    reads: ['container'],
    description: 'A box is loaded on deck only onto a hatch panel that is in place and secured.',
    scoped: true,
    check(state, _config, scope) {
      const messages: string[] = []
      const boxes = scope ? scope.containers : Object.values(state.vesselSlots).map((s) => s.containerId ?? '')
      for (const id of boxes) {
        const box = id ? state.containers[id] : undefined
        if (box?.custody.kind !== 'vesselSlot') continue
        const slot = state.vesselSlots[box.custody.id]
        if (!slot?.deck || (slot.purpose !== 'load' && slot.purpose !== 'transshipment')) continue
        const spec = vesselClass(state.vessels[slot.vesselId].sizeClass)
        const panel = state.hatchPanels[hatchPanelId(slot.vesselId, slot.bay, hatchPanelOfRow(spec, slot.row))]
        if (panel && panel.status !== 'secured') messages.push(`box ${id} was loaded in ${slot.id} onto the ${panel.status} hatch panel ${panel.id}`)
      }
      return messages
    },
  },
  {
    id: 'hatch.replace-own-hatch',
    reads: ['equipment'],
    description:
      'A hatch panel is only ever set back on its own hatch (same vessel, bay and place across the beam), where it lies at its home position.',
    scoped: true,
    check(state, _config, scope) {
      const messages: string[] = []
      for (const p of panelsToCheck(state, scope)) {
        const on = p.placedOn
        if (on && (on.vesselId !== p.vesselId || on.bay !== p.bay || on.index !== p.index))
          messages.push(`hatch panel ${p.id} was set on hatch ${on.vesselId} bay ${on.bay} panel ${on.index}, not its own`)
        if ((p.status === 'replaced' || p.status === 'secured') && (p.pos.x !== p.home.x || p.pos.z !== p.home.z || p.pos.y !== p.home.y))
          messages.push(`hatch panel ${p.id} is ${p.status} away from its home position`)
      }
      return messages
    },
  },
  {
    id: 'hatch.laydown-stack-limit',
    reads: ['equipment'],
    description: "A quay laydown bay holds at most the vessel class's `laydownStackLimit` panels (default 3), all of one hatch.",
    check(state, config) {
      const messages: string[] = []
      for (const site of Object.values(state.hatchLaydown)) {
        if (site.panelIds.length === 0) continue
        const first = state.hatchPanels[site.panelIds[0]]
        const limit = hatchSettings(config, state.vessels[first.vesselId].sizeClass).laydownStackLimit
        if (site.panelIds.length > limit) messages.push(`laydown bay ${site.id} holds ${site.panelIds.length} panels, over the limit of ${limit}`)
        const mixed = site.panelIds.map((id) => state.hatchPanels[id]).find((p) => p.vesselId !== first.vesselId || p.bay !== first.bay)
        if (mixed) messages.push(`laydown bay ${site.id} mixes panels of hatches ${first.id} and ${mixed.id}`)
      }
      return messages
    },
  },
  {
    id: 'hatch.no-departure-open',
    reads: ['vessel'],
    description: 'A vessel does not leave (work complete, unmooring, departed) with a hatch panel off, unsecured or not yet secured.',
    scoped: true,
    check(state, _config, scope) {
      const messages: string[] = []
      for (const v of Object.values(state.vessels)) {
        if (!v.hatchPanelIds || (v.status !== 'unmooring' && v.status !== 'departed')) continue
        if (scope && !scope.vessels.has(v.id)) continue
        const open = v.hatchPanelIds.map((id) => state.hatchPanels[id]).filter((p) => p.status !== 'secured')
        if (open.length > 0) messages.push(`${v.id} is ${v.status} with ${open.length} hatch panel(s) not secured (${open[0].id} is ${open[0].status})`)
      }
      return messages
    },
  },
  {
    id: 'hatch.lashing-teams',
    reads: ['equipment', 'vessel'],
    description:
      "With `hatch.lashingTeams` a vessel's lashing teams are never more than that, none idles while a panel waits, none outlasts its work, no panel has two tasks, the queue is oldest first, and a vessel that leaves has none left.",
    check(state, config) {
      const teams = config.hatch?.lashingTeams
      const messages: string[] = []
      if (teams === undefined || !state.lashing) return messages
      for (const [id, { active, queue }] of Object.entries(state.lashing)) {
        if (active.length > teams) messages.push(`${id} has ${active.length} lashing teams at work, over the limit of ${teams}`)
        if (queue.length > 0 && active.length < teams) messages.push(`${id} has ${queue.length} panel(s) waiting with ${active.length} of ${teams} lashing teams at work`)
        const late = active.find((t) => t.startedAt === null || t.startedAt + t.durationS < state.now)
        if (late) messages.push(`a lashing team is still on the ${late.work} of ${late.panelId}, which was over`)
        const panels = [...active, ...queue].map((t) => t.panelId)
        if (new Set(panels).size < panels.length) messages.push(`${id} has two lashing tasks on one panel (${panels.join(', ')})`)
        if (queue.some((t, i) => i > 0 && t.eligibleAt < queue[i - 1].eligibleAt)) messages.push(`${id}'s lashing queue is not oldest first`)
        const { status } = state.vessels[id]
        if (panels.length > 0 && (status === 'unmooring' || status === 'departed')) messages.push(`${id} is ${status} with lashing work left on ${panels.join(', ')}`)
      }
      return messages
    },
  },
  {
    id: 'berth.no-overlap',
    reads: ['vessel'],
    description: 'Vessels on the quay (mooring, berthed, unmooring) lie within the quay and keep berthGapM apart.',
    check(state, config) {
      const messages: string[] = []
      const eps = 1e-6
      const onQuay = Object.values(state.vessels)
        .filter((v) => v.berthX !== null && (v.status === 'mooring' || v.status === 'berthed' || v.status === 'unmooring'))
        .map((v) => ({ id: v.id, from: v.berthX as number, to: (v.berthX as number) + vesselClass(v.sizeClass).loaM }))
        .sort((a, b) => a.from - b.from)
      onQuay.forEach((v, i) => {
        if (v.from < -eps || v.to > config.quay.lengthM + eps) messages.push(`${v.id} (${v.from}–${v.to} m) is off the quay`)
        const next = onQuay[i + 1]
        if (next && v.to + config.quay.berthGapM > next.from + eps)
          messages.push(`${v.id} (${v.from}–${v.to} m) and ${next.id} (${next.from}–${next.to} m) are closer than ${config.quay.berthGapM} m`)
      })
      return messages
    },
  },
]

export function checkInvariants(state: SimState, config: ScenarioConfig): InvariantViolation[] {
  const violations: InvariantViolation[] = []
  const slots = Object.values(state.yardSlots)
  sweptYard = { of: state.yardSlots, slots, sound: yardIsSound(state, slots) }
  try {
    for (const inv of INVARIANTS) for (const message of inv.check(state, config)) violations.push({ invariant: inv.id, message })
  } finally {
    sweptYard = null
  }
  return violations
}

/**
 * Event types that change no state an invariant reads (#226): `DecisionRequested` only calls the handler and records
 * bookkeeping in `state.decisions`; the asking subsystem acts on the reply at `DecisionResolved`, which is checked. These
 * events are not checked one by one (the check count falls); the next checked event, the periodic sweep and the closing
 * sweep still see any change, and the time deadline check (`invariantDeadline`) is unaffected. Every other event type is
 * checked, scoped by its subjects (see `InvariantTracker.check`).
 */
export const STATE_NEUTRAL_EVENTS: ReadonlySet<string> = new Set(['DecisionRequested'])

/** Events between full sweeps unless the host says otherwise; the last event of a run is always swept. */
export const DEFAULT_SWEEP_EVERY = 1000

const yardColumnsOf = (state: SimState, custody: CustodyRef | undefined): string[] => {
  if (custody?.kind !== 'yardSlot') return []
  const s = state.yardSlots[custody.id]
  if (!s) return []
  const keys: string[] = []
  for (let b = 0; b < s.span; b++) keys.push(columnKey(s.blockId, s.bay + b, s.row))
  return keys
}

/**
 * Incremental invariant checking for one simulation. It remembers, per container, the custody owner and yard columns it
 * was last seen in, so a box that left a place still marks that place (and the box above it) for checking. The memory is
 * derived and self-correcting; the first check after construction or `reset()` is a full sweep.
 */
export class InvariantTracker {
  private primed = false
  private keyOf = new Map<string, string>()
  private recordedAt = new Map<string, Set<string>>()
  private columnsOf = new Map<string, string[]>()
  /** Checks run so far: full sweeps (the priming check counts as one) and incremental checks. */
  private nextReservationId = 0
  readonly stats = { sweeps: 0, incremental: 0 }

  /** Forget everything (the state was replaced); the next check is a full sweep. */
  reset(): void {
    this.primed = false
    this.keyOf.clear()
    this.recordedAt.clear()
    this.columnsOf.clear()
  }

  private record(id: string, key: string | undefined): void {
    const old = this.keyOf.get(id)
    if (old !== undefined) this.recordedAt.get(old)?.delete(id)
    if (key === undefined) {
      this.keyOf.delete(id)
      return
    }
    this.keyOf.set(id, key)
    let set = this.recordedAt.get(key)
    if (!set) this.recordedAt.set(key, (set = new Set()))
    set.add(id)
  }

  /** Every invariant over the whole state; also rebuilds what the incremental checks remember. */
  sweep(state: SimState, config: ScenarioConfig): InvariantViolation[] {
    this.reset()
    for (const box of Object.values(state.containers)) {
      this.record(box.id, refKey(box.custody))
      const cols = yardColumnsOf(state, box.custody)
      if (cols.length) this.columnsOf.set(box.id, cols)
    }
    this.primed = true
    this.nextReservationId = state.nextReservationId
    this.stats.sweeps++
    return checkInvariants(state, config)
  }

  /** The invariants the event can affect, against what it touched. */
  check(state: SimState, config: ScenarioConfig, ev: Pick<EngineEvent, 'subjects'>): InvariantViolation[] {
    if (!this.primed) return this.sweep(state, config)
    this.stats.incremental++
    const touched = new Set<InvariantKind>(['reservation', 'time'])
    const containers = ev.subjects.containers ?? []
    if (containers.length) {
      touched.add('container')
      touched.add('yardSlot')
    }
    if (ev.subjects.vessels?.length) touched.add('vessel')
    if (ev.subjects.equipment?.length || ev.subjects.jobs?.length) touched.add('equipment')

    const yardColumns = new Set<string>()
    const custody = new Map<string, Set<string>>()
    const markKey = (key: string | undefined): void => {
      if (key !== undefined && !key.startsWith('external:')) custody.set(key, new Set())
    }
    for (const id of containers) {
      markKey(this.keyOf.get(id))
      for (const c of this.columnsOf.get(id) ?? []) yardColumns.add(c)
      const box = state.containers[id]
      const key = box ? refKey(box.custody) : undefined
      this.record(id, key)
      markKey(key)
      const cols = box ? yardColumnsOf(state, box.custody) : []
      for (const c of cols) yardColumns.add(c)
      if (cols.length) this.columnsOf.set(id, cols)
      else this.columnsOf.delete(id)
    }
    // the boxes recorded at each touched owner; an entry that no longer records that owner is stale and moves to its real one
    for (const [key, recorded] of custody) {
      for (const id of [...(this.recordedAt.get(key) ?? [])]) {
        const box = state.containers[id]
        const actual = box ? refKey(box.custody) : undefined
        if (actual === key) recorded.add(id)
        else this.record(id, actual)
      }
    }

    const equipment = new Set([...(ev.subjects.equipment ?? []), ...(ev.subjects.jobs ?? [])])
    const vessels = new Set(ev.subjects.vessels ?? [])
    for (const key of custody.keys()) {
      const owner = parseRefKey(key)
      if (owner.kind === 'vesselSlot') {
        const slot = state.vesselSlots[owner.id]
        if (slot) vessels.add(slot.vesselId)
      }
    }
    const scope: InvariantScope = { containers, yardColumns, custody, equipment, vessels, newReservationsFrom: this.nextReservationId }
    this.nextReservationId = state.nextReservationId
    const violations: InvariantViolation[] = []
    for (const inv of INVARIANTS) {
      if (!inv.reads.some((k) => touched.has(k))) continue
      const messages = inv.check(state, config, inv.scoped ? scope : undefined)
      for (const message of messages) violations.push({ invariant: inv.id, message })
    }
    return violations
  }
}
