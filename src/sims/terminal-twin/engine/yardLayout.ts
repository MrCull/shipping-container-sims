/**
 * Yard block geometry and slot ids (TT-06). Pure.
 *
 * A block lies perpendicular to the quay. Plan view (Z grows landside):
 *
 *   WTP pads (z = wtpZ)  →  stack bays 1…N along Z  →  transfer stalls (TT-13)
 *   8 rows (or `YardConfig.rows`) across X, centred on the block's X. The ASC gantry runs along Z on
 *   rails either side, its trolley spans the rows (and the WTP pads), its hoist
 *   lowers the spreader into a stack.
 *
 * Slots are 20 ft cells `<block>:<bay>-<row>-<tier>` (bay, row and tier 1-based,
 * bay zero-padded to 2). A 40 ft box occupies two bays and is named by its
 * lower-numbered one (its anchor).
 */
import type { BlockConfig, ContainerSize, ScenarioConfig } from '../scenario/types'
import { CONTAINER_HEIGHT_M } from '../scenario/vesselClasses'
import { apronLayout, lastPadRowZ } from './laneGraph'

/** Rows across a block unless the terminal has other blocks (`YardConfig.rows`): what the 25.4 m ASC span takes. */
export const BLOCK_ROWS = 8
/** Between the rails of a yard crane over blocks of `BLOCK_ROWS` rows (m). */
export const ASC_SPAN_M = 25.4
/** [A] What a yard crane is wider per extra row (m): 30.6 m over ten rows, measured about 30 m at London Gateway (#602). */
const ASC_SPAN_PER_ROW_M = 2.6
/** Rows across the blocks of a terminal. */
export const yardRows = (config: Pick<ScenarioConfig, 'yard'>): number => config.yard?.rows ?? BLOCK_ROWS
/** How much wider than the usual crane the yard crane of a block with this many rows is (m). */
export const extraSpanM = (rows: number): number => (rows - BLOCK_ROWS) * ASC_SPAN_PER_ROW_M
/** Between the rails of the yard crane over a block (m). */
export const ascSpanM = (rows: number): number => ASC_SPAN_M + extraSpanM(rows)
/** Truck places side by side that fit under the yard crane at a block's landside end. */
export const maxTransferStalls = (rows: number): number => Math.floor(ascSpanM(rows) / STALL_PITCH_M)
export const ROW_PITCH_M = 2.9
/** [A] One 20 ft bay (box 6.06 m + gap). */
export const BAY_PITCH_M = 6.7
/**
 * [A] High-cube box height: the basis of the ASC travel clearance (`travelHoistM`) only. A yard box rests on
 * the box below it, so its height comes from the stack (`yardBaseY`, `yardBaseHeights`, `yardSlotBaseY`), not a tier grid.
 */
export const TIER_PITCH_M = 2.896
/** Gap between the WTP strip and the first bay (m). */
export const FIRST_BAY_GAP_M = 8
export const DEFAULT_BLOCK_BAYS = 20
export const DEFAULT_BLOCK_TIERS = 5
export const DEFAULT_WTP_PADS = 5
export const DEFAULT_TRANSFER_STALLS = 5
/** Reefers stack at most this many tiers high (R19; the plug racks and the reefer stacking rule of the TOS). */
export const REEFER_MAX_TIERS = 4
/** [V] Room a reefer rack takes between two bays (m): 4.0 to 4.3 m between the boxes beside it on the aerial photo of TTI, 4.6 m with this. */
export const RACK_GAP_M = BAY_PITCH_M / 2
/** 20 ft bays one rack serves: a 40 ft bay on either side of it. */
export const BAYS_PER_RACK = 4
/** Travel clearance of the spreader above the top tier (m). */
const TRAVEL_CLEARANCE_M = 0.6

/** [A] ASC portal length along the rail (m). */
export const ASC_LENGTH_M = 8
/** [A] Safe clearance kept between two ASCs on one rail (m). */
export const ASC_SAFE_GAP_M = 4
/** Minimum distance between two ASC centres (m): length + safe gap. */
export const ASC_MIN_SEPARATION_M = ASC_LENGTH_M + ASC_SAFE_GAP_M
/** Rail reservation granularity along Z (m): half a bay. */
export const RAIL_SEGMENT_M = BAY_PITCH_M / 2
/** The rail extends this far past the WTP pads and the last bay (m): room for a crane to stand clear. */
export const RAIL_MARGIN_M = 16
/** Reservation end of a parked crane (s): effectively never. */
export const PARK_UNTIL_S = 1e9

export interface BlockSpec {
  id: string
  x: number
  bays: number
  rows: number
  tiers: number
  wtpPads: number
  transferStalls: number
  /** Rows with reefer plugs (R19), ascending; empty when the block has none. */
  poweredRows: number[]
  /** Reefer racks at the truck end (`BlockConfig.reeferRacks`); 0 = none. */
  reeferRacks: number
  /** Z of the WTP pad centres; with more rows, of the row nearest the quay. */
  wtpZ: number
  /** Z of the row of WTP pads nearest the stacks. */
  lastPadZ: number
  /** Z of the centre of bay 1. */
  firstBayZ: number
  /** Reserved stacks (#184), same indexing as `stackIndex`; empty when the block has no reserve. */
  reserved: boolean[]
}

/**
 * The reserved stacks of a block (#184): about `round(share * stacks)` of them, spread evenly over the block so every part
 * of it (and every row) keeps some room. They come in pairs of neighbouring bays in one row, so a 40 ft blocker has two
 * free stacks to go to as well as a 20 ft one (single scattered stacks never took a 40 ft box: the peak day's B03 held 36
 * free stacks and no room for the 40 ft boxes above a load). A block of one bay has no pairs and gets single stacks.
 * Empty for a share of 0.
 */
export function reservedStacksOf(bays: number, rows: number, share: number): boolean[] {
  const total = bays * rows
  const count = Math.min(total, Math.round(share * total))
  if (count <= 0) return []
  const out = new Array<boolean>(total).fill(false)
  const pairBays = Math.floor(bays / 2)
  if (pairBays === 0) {
    for (let k = 0; k < count; k++) out[Math.floor(((k + 0.5) * total) / count)] = true
    return out
  }
  const anchors = pairBays * rows
  const pairs = Math.min(anchors, Math.max(1, Math.round(count / 2)))
  for (let k = 0; k < pairs; k++) {
    const a = Math.floor(((k + 0.5) * anchors) / pairs)
    const i = Math.floor(a / rows) * 2 * rows + (a % rows)
    out[i] = true
    out[i + rows] = true
  }
  return out
}

/** What tells where a block keeps its reefers: racks at its truck end, or powered rows. */
export interface ReeferPlaces {
  bays: number
  reeferRacks?: number
  poweredRows?: number[]
}

/** The first bay of the reefer places beside the racks, which run to the truck end; past the last bay when the block has no racks. */
export const firstRackBay = (b: Pick<ReeferPlaces, 'bays' | 'reeferRacks'>): number => b.bays - BAYS_PER_RACK * (b.reeferRacks ?? 0) + 1

/** Can a reefer be plugged in at this stack? */
export const hasPlug = (b: ReeferPlaces, bay: number, row: number): boolean => (b.reeferRacks ? bay >= firstRackBay(b) : b.poweredRows?.includes(row) === true)

/**
 * May a box `span` bays long stand from `bay` on, as far as the racks go? Only reefers stand beside a rack, and a 40 ft box
 * lines up with it: none stands across a rack or half beside one. Powered rows are no matter of this rule.
 */
export function fitsRacks(b: Pick<ReeferPlaces, 'bays' | 'reeferRacks'>, bay: number, span: 1 | 2, reefer: boolean): boolean {
  if (!b.reeferRacks) return true
  const first = firstRackBay(b)
  if (!reefer) return bay + span - 1 < first
  return bay >= first && (span === 1 || (bay - first) % 2 === 0)
}

/** A reefer's cooling unit faces its rack: towards the quay for a box on the truck side of the rack. */
export const facesQuay = (b: Pick<ReeferPlaces, 'bays' | 'reeferRacks'>, bay: number): boolean => bay >= firstRackBay(b) && (bay - firstRackBay(b)) % BAYS_PER_RACK >= BAYS_PER_RACK / 2

/** The highest tier of a stack: beside a rack reefers stand `REEFER_MAX_TIERS` high. */
export const tierLimit = (b: Pick<ReeferPlaces, 'bays' | 'reeferRacks'> & { tiers: number }, bay: number): number =>
  bay >= firstRackBay(b) ? Math.min(REEFER_MAX_TIERS, b.tiers) : b.tiers

/** Places of the block (20 ft cells). */
export function blockCells(b: Pick<ReeferPlaces, 'bays' | 'reeferRacks'> & { rows: number; tiers: number }): number {
  let cells = 0
  for (let bay = 1; bay <= b.bays; bay++) cells += b.rows * tierLimit(b, bay)
  return cells
}

/**
 * Share of the places a box could take that are in use. In a block with racks that is a part of it: the places beside them for a
 * reefer, the others for any other box. Without this the few reefers make a block with many racks look empty, and every plain box goes there.
 */
export function fillFor(b: Pick<ReeferPlaces, 'bays' | 'reeferRacks'> & { rows: number; tiers: number; heights: readonly number[] }, reefer: boolean): number {
  const split = (firstRackBay(b) - 1) * b.rows
  const [from, to] = !b.reeferRacks ? [0, b.heights.length] : reefer ? [split, b.heights.length] : [0, split]
  const tiers = b.reeferRacks && reefer ? Math.min(REEFER_MAX_TIERS, b.tiers) : b.tiers
  let used = 0
  for (let i = from; i < to; i++) used += Math.min(tiers, b.heights[i])
  return used / Math.max(1, (to - from) * tiers)
}

/** `reservedStacksOf` for a block with racks: the share of the places beside them and of the others each, in pairs that line up with the racks. */
function reservedOf(bays: number, rows: number, racks: number, share: number): boolean[] {
  const key = `${bays}|${rows}|${racks}|${share}`
  let out = reservedCache.get(key)
  if (!out) {
    const beside = BAYS_PER_RACK * racks
    const part = (n: number) => (n > 0 ? Object.assign(new Array<boolean>(n * rows).fill(false), reservedStacksOf(n, rows, share)) : [])
    out = racks === 0 || share <= 0 ? reservedStacksOf(bays, rows, share) : [...part(bays - beside), ...part(beside)]
    reservedCache.set(key, out)
  }
  return out.slice()
}
/** `blockSpecs` is asked for many times an event and a terminal has few shapes of block. */
const reservedCache = new Map<string, boolean[]>()

export function blockSpec(config: ScenarioConfig, block: BlockConfig): BlockSpec {
  const apron = apronLayout(config)
  const { wtpZ } = apron
  const lastPadZ = lastPadRowZ(apron)
  const bays = block.bays ?? DEFAULT_BLOCK_BAYS
  const rows = yardRows(config)
  const reeferRacks = block.reeferRacks ?? 0
  return {
    id: block.id,
    x: block.x,
    bays,
    rows,
    tiers: block.tiers ?? DEFAULT_BLOCK_TIERS,
    wtpPads: block.wtpPads,
    transferStalls: block.transferStalls ?? DEFAULT_TRANSFER_STALLS,
    poweredRows: [...new Set(block.poweredRows ?? [])].sort((a, b) => a - b),
    reeferRacks,
    wtpZ,
    lastPadZ,
    firstBayZ: lastPadZ + FIRST_BAY_GAP_M + BAY_PITCH_M / 2,
    reserved: reservedOf(bays, rows, reeferRacks, config.yard?.reserveShare ?? 0),
  }
}

export function blockSpecs(config: ScenarioConfig): BlockSpec[] {
  return (config.yard?.blocks ?? []).map((b) => blockSpec(config, b))
}

const specsCache = new WeakMap<ScenarioConfig, ReadonlyMap<string, BlockSpec>>()
/** Block specs by id, in the order of the config and built once for it: for the engine, whose config does not change during a run. */
export function blockSpecsById(config: ScenarioConfig): ReadonlyMap<string, BlockSpec> {
  let specs = specsCache.get(config)
  if (!specs) specsCache.set(config, (specs = new Map(blockSpecs(config).map((b) => [b.id, b]))))
  return specs
}

export const boxSpan = (size: ContainerSize): 1 | 2 => (size === '20' ? 1 : 2)

export function yardSlotId(blockId: string, bay: number, row: number, tier: number): string {
  return `${blockId}:${String(bay).padStart(2, '0')}-${row}-${tier}`
}

export interface YardCell {
  blockId: string
  bay: number
  row: number
  tier: number
}

export function parseYardSlotId(id: string): YardCell {
  const m = /^(.+):(\d+)-(\d+)-(\d+)$/.exec(id)
  if (!m) throw new Error(`Malformed yard slot id "${id}" (expected <block>:<bay>-<row>-<tier>)`)
  return { blockId: m[1], bay: Number(m[2]), row: Number(m[3]), tier: Number(m[4]) }
}

/** X of a row's centre line. */
export const rowX = (block: Pick<BlockSpec, 'x' | 'rows'>, row: number): number => block.x + (row - (block.rows + 1) / 2) * ROW_PITCH_M
/** What a place along the block depends on. */
export type BayLine = Pick<YardStacks, 'firstBayZ' | 'bays' | 'reeferRacks'>
/** Racks between the quay and a bay. */
const racksBefore = (block: BayLine, bay: number): number => {
  const racks = block.reeferRacks ?? 0
  return Math.min(racks, Math.max(0, racks - Math.floor((block.bays + 2 - bay) / BAYS_PER_RACK)))
}
/** Z of a bay's centre. */
export const bayZ = (block: BayLine, bay: number): number => block.firstBayZ + (bay - 1) * BAY_PITCH_M + racksBefore(block, bay) * RACK_GAP_M
/** Z of the truck end of the stacks. */
export const stacksEndZ = (block: BayLine): number => bayZ(block, block.bays) + BAY_PITCH_M / 2
/** Z of the middle of each rack, the one nearest the quay first. */
export const rackZs = (block: BayLine): number[] =>
  Array.from({ length: block.reeferRacks ?? 0 }, (_, i) => bayZ(block, firstRackBay(block) + i * BAYS_PER_RACK + 1) + (BAY_PITCH_M + RACK_GAP_M) / 2)
/** The bay whose place along the block holds `z`; a rack counts to the bay before it. */
export function bayAtZ(block: BayLine, z: number): number {
  let bay = 1
  while (bay < block.bays && bayZ(block, bay + 1) - BAY_PITCH_M / 2 <= z) bay++
  return bay
}
/** Z of the centre of a box spanning `span` bays from `bay`. */
export const slotZ = (block: BayLine, bay: number, span: 1 | 2): number =>
  bayZ(block, bay) + ((span - 1) * BAY_PITCH_M) / 2
/**
 * Bottom of a yard box (#267): the top of the taller column under it, each column given as the heights of the boxes
 * below, tier 1 first (0 on tier 1 or empty columns). A 40 ft box covers two columns and rests on the taller one.
 * Exact when every box below covers the same columns as its neighbours in the stack; staggered 40s compose through
 * the box tops (`yardBaseHeights`, and `yardSlotBaseY` in the engine).
 */
export function yardBaseY(columnsBelow: readonly (readonly number[])[]): number {
  let base = 0
  for (const column of columnsBelow) {
    let top = 0
    for (const h of column) top += h
    if (top > base) base = top
  }
  return base
}

/**
 * Bottom height of every placed yard box (#267), from the placements alone (the scene model's initial yard): boxes
 * are taken tier by tier, each rests on the highest box top in the columns it covers, and its own top then covers
 * those columns. Throws on a box with an empty column under it.
 */
export function yardBaseHeights(placements: readonly { slotId: string; size: ContainerSize }[]): Map<string, number> {
  const cells = placements.map((p) => ({ slotId: p.slotId, size: p.size, cell: parseYardSlotId(p.slotId) }))
  cells.sort((a, b) => a.cell.tier - b.cell.tier)
  const tops = new Map<string, { tier: number; top: number }>()
  const out = new Map<string, number>()
  for (const { slotId, size, cell } of cells) {
    const covered = cellsOf(cell, boxSpan(size)).map((c) => `${c.blockId}|${c.bay}-${c.row}`)
    let base = 0
    for (const key of covered) {
      if (cell.tier === 1) break
      const below = tops.get(key)
      if (!below || below.tier !== cell.tier - 1) throw new Error(`Yard box ${slotId} has no box under it in column ${key}`)
      if (below.top > base) base = below.top
    }
    out.set(slotId, base)
    const top = base + CONTAINER_HEIGHT_M[size]
    for (const key of covered) tops.set(key, { tier: cell.tier, top })
  }
  return out
}
/** Spreader (box bottom) height for travel over the stacks. */
export const travelHoistM = (block: Pick<BlockSpec, 'tiers'>): number => block.tiers * TIER_PITCH_M + TRAVEL_CLEARANCE_M

/** Index into a block's flat per-stack arrays. */
export const stackIndex = (block: Pick<BlockSpec, 'rows'>, bay: number, row: number): number => (bay - 1) * block.rows + (row - 1)

/** Cells a box occupies: its anchor and, for a 40 ft box, the next bay. */
export function cellsOf(anchor: YardCell, span: 1 | 2): YardCell[] {
  return span === 1 ? [anchor] : [anchor, { ...anchor, bay: anchor.bay + 1 }]
}

export interface YardCandidate {
  slotId: string
  bay: number
  row: number
  tier: number
  span: 1 | 2
  x: number
  z: number
  /** Plan distance from the WTP pad (m). */
  distanceM: number
  /** Vessel of the box directly below (null on tier 1). */
  belowVesselId: string | null
  /** Vessels of the top boxes in this candidate's bay(s). */
  bayVesselIds: string[]
}

/** The block as a strategy sees it (the stack part of `YardAllocationRequest`). */
export interface YardStacks {
  blockId: string
  bays: number
  rows: number
  tiers: number
  size: ContainerSize
  blockX: number
  firstBayZ: number
  wtpX: number
  wtpZ: number
  /** Stack heights (claimed boxes included), bay-major: index (bay-1)*rows + (row-1). */
  heights: number[]
  /** Vessel of each stack's top box (null if empty), same indexing. */
  topVessels: (string | null)[]
  /**
   * Length of each stack, same indexing: the span of its bottom box (1 = 20 ft, 2 = a 40 ft box, which locks both
   * of its stacks), 0 = empty. Derived from the stack contents (`stackSpansOf`), never stored: a stack takes the
   * length of its bottom box until it is empty again.
   */
  stackSpans: number[]
  /** The box being placed is a reefer (R19): it goes only to `poweredRows`, below tier `REEFER_MAX_TIERS` + 1. */
  reefer?: boolean
  /** Rows with reefer plugs (R19); absent or empty = none. */
  poweredRows?: number[]
  /** Reefer racks at the truck end: only reefers stand beside them, and reefers only there. Absent = none. */
  reeferRacks?: number
  /** Reserved stacks (#184), same indexing as `heights`: no placement may use them. Absent = none. Rehandle requests never carry it. */
  reservedStacks?: boolean[]
}

/** The request field a placement needs for the yard reserve: spread it into a `YardStacks` (nothing is added without a reserve). */
export function reserveFields(block: Pick<BlockSpec, 'reserved'>): Pick<YardStacks, 'reservedStacks'> {
  return block.reserved.length > 0 ? { reservedStacks: block.reserved.slice() } : {}
}

/** The request fields a reefer-aware placement needs: spread them into a `YardStacks` (nothing is added without reefers, racks or powered rows). */
export function reeferFields(block: Pick<BlockSpec, 'poweredRows' | 'reeferRacks'>, reefer: boolean | undefined): Pick<YardStacks, 'reefer' | 'poweredRows' | 'reeferRacks'> {
  return { ...(reefer ? { reefer: true } : {}), ...(block.reeferRacks > 0 ? { reeferRacks: block.reeferRacks } : {}), ...(block.poweredRows.length > 0 ? { poweredRows: block.poweredRows.slice() } : {}) }
}

/**
 * Every slot a box of `stacks.size` can legally take: on top of a stack below the tier limit that holds boxes of
 * the same length or nothing; a 40 ft box needs two neighbouring stacks that are both empty or both 40-locked, of
 * equal height.
 */
export function candidateSlots(stacks: YardStacks): YardCandidate[] {
  const span = boxSpan(stacks.size)
  const out: YardCandidate[] = []
  // what a slot shares with its row or its bay is worked out once: the pre-fill asks for every slot of a block, box after box (#618)
  const xs = Array.from({ length: stacks.rows }, (_, r) => rowX({ x: stacks.blockX, rows: stacks.rows }, r + 1))
  const bayVessels = (bay: number): string[] => {
    const found: string[] = []
    for (let i = (bay - 1) * stacks.rows; i < (bay - 1 + span) * stacks.rows; i++) {
      const v = stacks.topVessels[i]
      if (v && !found.includes(v)) found.push(v)
    }
    return found.sort()
  }
  for (let bay = 1; bay + span - 1 <= stacks.bays; bay++) {
    if (!fitsRacks(stacks, bay, span, stacks.reefer === true)) continue
    let vessels: string[] | null = null
    const z = slotZ(stacks, bay, span)
    for (let row = 1; row <= stacks.rows; row++) {
      const i = (bay - 1) * stacks.rows + (row - 1)
      const h = stacks.heights[i]
      if (h >= stacks.tiers) continue
      if (stacks.reservedStacks && (stacks.reservedStacks[i] || (span === 2 && stacks.reservedStacks[i + stacks.rows]))) continue
      // a reefer needs a plug and goes at most REEFER_MAX_TIERS high
      if (stacks.reefer && (h >= REEFER_MAX_TIERS || !hasPlug(stacks, bay, row))) continue
      if (span === 2 && stacks.heights[i + stacks.rows] !== h) continue
      // a stack takes the length of its bottom box: only that length goes on it until it is empty
      if (stacks.stackSpans[i] !== 0 && stacks.stackSpans[i] !== span) continue
      if (span === 2 && stacks.stackSpans[i + stacks.rows] !== stacks.stackSpans[i]) continue
      const x = xs[row - 1]
      out.push({
        slotId: yardSlotId(stacks.blockId, bay, row, h + 1),
        bay,
        row,
        tier: h + 1,
        span,
        x,
        z,
        distanceM: Math.round((Math.abs(x - stacks.wtpX) + Math.abs(z - stacks.wtpZ)) * 1000) / 1000,
        belowVesselId: h > 0 ? stacks.topVessels[i] : null,
        bayVesselIds: (vessels ??= bayVessels(bay)),
      })
    }
  }
  return out
}

/** Z where the block's ASC rail starts / ends (waterside / landside limit of a crane centre). */
export const railStartZ = (block: Pick<BlockSpec, 'wtpZ'>): number => block.wtpZ - RAIL_MARGIN_M
export const railEndZ = (block: BayLine): number => bayZ(block, block.bays) + RAIL_MARGIN_M

/** Rail segment (zone) ids covering the Z interval [lo, hi] (a crane footprint is inflated by half the minimum separation). */
export function railSegmentIds(block: Pick<BlockSpec, 'id' | 'wtpZ'>, lo: number, hi: number): string[] {
  const origin = block.wtpZ - RAIL_MARGIN_M - ASC_MIN_SEPARATION_M
  const first = Math.max(0, Math.floor((lo - ASC_MIN_SEPARATION_M / 2 - origin) / RAIL_SEGMENT_M + 1e-9))
  const last = Math.max(first, Math.ceil((hi + ASC_MIN_SEPARATION_M / 2 - origin) / RAIL_SEGMENT_M - 1e-9) - 1)
  const ids: string[] = []
  for (let k = first; k <= last; k++) ids.push(`${block.id}:R${k}`)
  return ids
}

/** Z interval [from, to) of the rail segment with index `k`. */
export function railSegmentSpan(block: Pick<BlockSpec, 'wtpZ'>, k: number): [number, number] {
  const origin = block.wtpZ - RAIL_MARGIN_M - ASC_MIN_SEPARATION_M
  return [origin + k * RAIL_SEGMENT_M, origin + (k + 1) * RAIL_SEGMENT_M]
}

/** Z where ASC number `index` of a twin block stands at the start (1 = at the WTP pads, 2 = at the landside end). */
export function ascStartZ(block: BlockSpec, index: number): number {
  return index === 1 ? block.wtpZ : Math.max(bayZ(block, block.bays), block.wtpZ + ASC_MIN_SEPARATION_M + RAIL_SEGMENT_M + 1)
}

/**
 * [A] Pitch of the transfer stalls across a block (m). An ASC serving a truck stands over the stalls, so five of them must
 * fit between its legs (about 12.0 m from the centre line at the inner face): at 4.5 m the outer trucks, mirrors included
 * (1.55 m half width), clear the legs by about 1.5 m and each other by 1.4 m. At 5.5 m the legs went through them.
 */
export const STALL_PITCH_M = 4.5
/** [A] Length of a transfer stall along Z (m): a 40 ft box on a chassis. */
export const STALL_LENGTH_M = 13
/** Z of the transfer stall centres: the box on the chassis stands within the rail margin past the last bay. */
export const transferStallZ = (block: BayLine): number => bayZ(block, block.bays) + 15

export function transferStallId(blockId: string, index: number): string {
  return `${blockId}-TS${index + 1}`
}

export interface TransferStallLayout {
  id: string
  blockId: string
  index: number
  x: number
  z: number
}

/** Transfer stalls of a block, centred across it (trucks stand along Z, cab towards the stacks). */
export function transferStallLayout(block: BlockSpec): TransferStallLayout[] {
  return Array.from({ length: block.transferStalls }, (_, k) => ({
    id: transferStallId(block.id, k),
    blockId: block.id,
    index: k,
    x: Math.round((block.x + (k - (block.transferStalls - 1) / 2) * STALL_PITCH_M) * 1000) / 1000,
    z: Math.round(transferStallZ(block) * 1000) / 1000,
  }))
}

/** [A] Height of the box bottom on a truck chassis (m). */
export const TRUCK_DECK_M = 1.3
