/**
 * The rail pad (#564, `rail`): the track beside the row of ground places, the wagons and their places, and the lane of the
 * reach stackers between the two. Pure and deterministic.
 *
 * Plan view, Z grows landside:
 *
 *   ►─────────────────────────────►   eastbound lane of the shuttle carriers (`landCarrierGraph.ts`)
 *          ▭ ▭ ▭ ▭ ▭ ▭ ▭ ▭ ▭ ▭       the row: ground places `RL<n>`, boxes along the track
 *          ───────◊────────◊───       the reach stackers' lane, each keeps to its own section
 *   ══════▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬════►   the track: a train comes in from the east and leaves the same way
 *
 * With terminal tractors (`rail.carriers`, #600) the row is not on the ground: its places are the bays where the tractors' trailers
 * stand (`LandsideGraph.track`), and the stackers lift between trailer and wagon.
 *
 * With rail gantries (`rail.gantries`, #602) the row and all the tracks lie under them, and trains use every track. The places of the row
 * are the stands of the cassettes (`cassetteYard.ts`), also on the engine's flat map.
 *
 * A wagon has decks (one, or two on a well wagon) and each deck has 20 ft lengths. Loading, drawing and the rules read the
 * wagon type, so a double-stacked train is no special case.
 */
import type { ContainerSize, RailConfig, ScenarioConfig, WagonType } from '../scenario/types'
import { CONTAINER_HEIGHT_M } from '../scenario/vesselClasses'
import { trackPoint, yardPoint, cassettesOf, gantryYardOf, LANE_A_M, type GantryYard, type LegCrossing } from './cassetteYard'
import { landCarrierGraphOf, type LandPadLayout } from './landCarrierGraph'
import { BAY_WAY_M, buildLandsideGraph, hasLandside, landsideGraphOf, railTractorsOf, ROAD_HALF_WIDTH_M, TRACTOR_BAY_PITCH_M, type LandsideGraph } from './landsideGraph'

export interface WagonSpec {
  /** Coupler to coupler (m). */
  pitchM: number
  /** 20 ft lengths per deck, bottom first. */
  deckSlots: number[]
  /** Height of the bottom deck above the rail (m). */
  floorM: number
  /** Most cargo and boxes a wagon carries (kg). */
  maxKg: number
}

/** [R] lengths and load limits of common wagons (`knowledge-base/dk_ops__rail_container_trains.md`): a 60 ft flat wagon, and one well of a joined well car. */
export const WAGONS: Record<WagonType, WagonSpec> = {
  'flat-60': { pitchM: 19.64, deckSlots: [3], floorM: 1.16, maxKg: 61_000 },
  'well-40': { pitchM: 16.2, deckSlots: [2, 2], floorM: 0.36, maxKg: 54_400 },
}

/** Length of a 20 ft slot with its gap (m). */
const SLOT_M = 6.1
/** [A] From the row to the stackers' lane and from there to the track (m): a stacker turns between the two. */
const REACH_M = 9.5

/** [M] From one track to the next (m): 5 to 6 m at the rail terminal beside TTI. */
const TRACK_PITCH_M = 5.5

/** The top of the rails above the ground (m). */
export const RAIL_TOP_M = 0.2
/** [A] How far a stacker's arm goes out from its travel position (m), and the height it carries a box at, clear of the boxes in the row (m). */
export const REACH_OUT_M = 3.6
export const STACKER_TRAVEL_M = 3.4

/** [A] A rail gantry's trolley at the start (m landside of the first track), and the height it carries a box at, clear of loaded wagons and cassettes (m). */
export const GANTRY_REST_M = 8
export const GANTRY_TRAVEL_M = 5.4
/** [M] A rail gantry along the track (m), and so how far apart the middles of two neighbours stay at least, with a metre to spare. */
export const GANTRY_M = 20
export const GANTRY_PITCH_M = GANTRY_M + 1
/** [M] The middle of a gantry's legs on the side of the tractors' road (m landside of the first track). */
export const GANTRY_LEG_M = -27.3
/** A gantry's sill is this near to a link of the tractors' road when a tractor cannot pass (m, middle to middle): half a gantry, half a cassette with its box, and a metre to spare. */
export const LEG_CLEAR_M = GANTRY_M / 2 + 2.5

/** Where a box stands on a train: `slot` is its first 20 ft length (0 based). */
export interface WagonPlace {
  wagon: number
  deck: number
  slot: number
}

export const slotsOf = (size: ContainerSize): number => (size === '20' ? 1 : 2)

/** `<train>-W<wagon>-<first slot>`, on the upper deck `T<first slot>`. */
export const wagonPlaceId = (trainId: string, p: WagonPlace): string => `${trainId}-W${String(p.wagon + 1).padStart(2, '0')}-${p.deck > 0 ? 'T' : ''}${p.slot + 1}`

const parsed = new Map<string, Readonly<{ trainId: string } & WagonPlace>>()

export function parseWagonPlaceId(id: string): Readonly<{ trainId: string } & WagonPlace> {
  let place = parsed.get(id)
  if (!place) {
    const m = /^(.+)-W(\d+)-(T?)(\d)$/.exec(id)
    if (!m) throw new Error(`Not a wagon place: ${id}`)
    place = { trainId: m[1], wagon: Number(m[2]) - 1, deck: m[3] ? 1 : 0, slot: Number(m[4]) - 1 }
    parsed.set(id, place)
  }
  return place
}

/** Height of the underside of the box on a wagon place (m): the floor, or the boxes under it. */
export function wagonBaseY(layout: Pick<RailLayout, 'spec'>, wagonBoxes: Readonly<Record<string, string>>, placeId: string, sizeOf: (containerId: string) => ContainerSize): number {
  const { trainId, wagon, deck } = parseWagonPlaceId(placeId)
  const floor = RAIL_TOP_M + layout.spec.floorM
  if (deck === 0) return floor
  const under = [0, 1].flatMap((slot) => wagonBoxes[wagonPlaceId(trainId, { wagon, deck: 0, slot })] ?? [])
  return floor + Math.max(0, ...under.map((id) => CONTAINER_HEIGHT_M[sizeOf(id)]))
}

export interface RailLayout {
  /** The stackers' lane and the track (z), and where the first wagon's near end stands (x). */
  laneZ: number
  trackZ: number
  /** Every track (z), the trains' own first. */
  tracksZ: number[]
  rowZ: number
  trainX0: number
  /** Length of a train's wagons (m). */
  trainM: number
  spec: WagonSpec
  /** Section borders (x) between neighbouring stackers. */
  borders: number[]
  /** The places of the row, per section. */
  rowOf: LandPadLayout[][]
  /** The row's places are trailers in their bays (#600) or cassettes on their stands (#602), not places on the ground. */
  rowIsVehicles: boolean
  /** With rail gantries (#602): the terminal's place and angle. Null with reach stackers. */
  gantries: GantryYard | null
  /** Where tractors drive through between the gantries' legs (#626). */
  legCrossings: LegCrossing[]
}

/** No train arrives earlier than this after the start (s): its boxes need time to come out of the stacks. */
export const FIRST_TRAIN_S = 1800

/** [A] A train's locomotive with its coupling (m): it stands at the end the train came from. */
export const LOCOMOTIVE_M = 25
/** [A] The trucks' way out is closed from when a train is this near to it until it is this far past (m); a standing train keeps as clear of it. */
export const CROSSING_CLEAR_M = 10
/** [A] The first wagon stands at least this far from the middle of the nearest gate lane trucks come in by (m). */
const GATE_CLEAR_M = 10
/** [A] From the middle of the last track to the edge of a road beside it at least (m). */
export const TRACK_CLEAR_M = 5

const rowIsVehiclesOf = (config: ScenarioConfig): boolean => railTractorsOf(config) !== null || cassettesOf(config) !== null

const cache = new WeakMap<ScenarioConfig, RailLayout | null>()

export function railLayoutOf(config: ScenarioConfig): RailLayout | null {
  let l = cache.get(config)
  if (l === undefined) cache.set(config, (l = build(config, rowIsVehiclesOf(config) && hasLandside(config) ? landsideGraphOf(config) : null)))
  return l
}

/** `graph`: the landside graph where tractors run the boxes, else null. */
function build(config: ScenarioConfig, graph: LandsideGraph | null): RailLayout | null {
  const rail = config.rail
  const rowIsVehicles = rowIsVehiclesOf(config)
  const track = graph?.track
  const row = rowIsVehicles ? track?.bays : landCarrierGraphOf(config)?.row
  if (!rail || !row || row.length === 0) return null
  const spec = WAGONS[rail.wagonType]
  const trainM = rail.wagons * spec.pitchM
  const mid = (row[0].x + row[row.length - 1].x) / 2
  const rowZ = row[0].z
  const gantries = gantryYardOf(config)
  if (gantries) {
    // the borders lie between two wagons, so that no box is on the wrong side of one
    const trainX0 = mid - trainM / 2
    const borders = Array.from({ length: rail.stackers - 1 }, (_, k) => trainX0 + Math.round(((k + 1) * rail.wagons) / rail.stackers) * spec.pitchM)
    const rowOf = Array.from({ length: rail.stackers }, (_, s) => row.filter((p) => borders.filter((b) => p.x > b).length === s))
    const tracksZ = gantries.tracksAtM.map((m) => gantries.z + m)
    return { laneZ: rowZ, trackZ: tracksZ[0], tracksZ, rowZ, trainX0, trainM, spec, borders, rowOf, rowIsVehicles, gantries, legCrossings: track?.legCrossings ?? [] }
  }
  // one section per stacker, as many wagons as places: the borders lie between two places of the row
  const borders = Array.from({ length: rail.stackers - 1 }, (_, k) => {
    const i = Math.round(((k + 1) * row.length) / rail.stackers)
    return (row[i - 1].x + row[i].x) / 2
  })
  const rowOf = Array.from({ length: rail.stackers }, (_, s) => row.filter((p) => borders.filter((b) => p.x > b).length === s))
  const trackZ = rowZ + 2 * REACH_M
  const tracksZ = Array.from({ length: rail.tracks ?? 1 }, (_, k) => trackZ + k * TRACK_PITCH_M)
  // beside its row, but with its locomotive clear of the trucks' way out across the track
  const wayOutX = track ? Math.min(...graph!.outLanes.map((l) => l.x)) : Infinity
  const trainX0 = Math.min(mid - trainM / 2, wayOutX - CROSSING_CLEAR_M - LOCOMOTIVE_M - trainM)
  return { laneZ: rowZ + REACH_M, trackZ, tracksZ, rowZ, trainX0, trainM, spec, borders, rowOf, rowIsVehicles, gantries: null, legCrossings: [] }
}

/** The tracks trains use: all of them under rail gantries, else the one beside the stackers. */
export const workedTracks = (layout: RailLayout): number => (layout.gantries ? layout.tracksZ.length : 1)

/** The track a train stands on (z). */
export const trackOf = (layout: RailLayout, train: { track?: number | null }): number => layout.tracksZ[train.track ?? 0]

/** Centre of a box of `size` on a wagon place, along the track (x), for a train standing at its place. */
export function wagonPlaceX(layout: RailLayout, p: WagonPlace, size: ContainerSize): number {
  const slots = layout.spec.deckSlots[p.deck]
  const middle = layout.trainX0 + (p.wagon + 0.5) * layout.spec.pitchM
  return middle + (p.slot + slotsOf(size) / 2 - slots / 2) * SLOT_M
}

/** The section (stacker) a wagon belongs to: the one the middle of the wagon lies in. */
export function sectionOfX(layout: RailLayout, x: number): number {
  return layout.borders.filter((b) => x > b).length
}

export const wagonSection = (layout: RailLayout, wagon: number): number => sectionOfX(layout, layout.trainX0 + (wagon + 0.5) * layout.spec.pitchM)

/** Where the stacker of a section waits (x). */
export function sectionMiddle(layout: RailLayout, section: number): number {
  const own = layout.rowOf[section]
  const middle = (own[0].x + own[own.length - 1].x) / 2
  return layout.gantries ? gantryRest(layout, section, middle) ?? middle : middle
}

/** The place nearest to `x` where a gantry of a section can stand for any time: clear of its neighbours' sections and of every way of the tractors. Null when it has none. */
export function gantryRest({ borders, legCrossings }: RailLayout, section: number, x: number): number | null {
  const lo = section > 0 ? borders[section - 1] + GANTRY_PITCH_M : -Infinity
  const hi = section < borders.length ? borders[section] - GANTRY_PITCH_M : Infinity
  const places = [Math.min(hi, Math.max(lo, x)), ...legCrossings.flatMap((c) => [c.x - LEG_CLEAR_M, c.x + LEG_CLEAR_M])]
  const clear = places.filter((p) => p >= lo && p <= hi && legCrossings.every((c) => Math.abs(p - c.x) >= LEG_CLEAR_M - 1e-6))
  return clear.length > 0 ? clear.reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a)) : null
}

/** [A] defaults of `RailConfig`. */
export function railDefaults(rail: RailConfig) {
  return {
    days: rail.days ?? 3,
    liftsPerHour: rail.liftsPerHour ?? 13,
    listClosesS: rail.listClosesS ?? 7200,
    readyS: rail.readyS ?? 7200,
    placingS: rail.placingS ?? 1200,
    checksS: rail.checksS ?? 1200,
    connectorS: rail.connectorS ?? 60,
  }
}

/** Where the trucks' way out crosses the track (#600): the zones a train takes for itself while it passes, and between which x they lie. Null when nothing crosses. */
export function railCrossingOf(layout: RailLayout, graph: LandsideGraph): { zones: string[]; x0: number; x1: number } | null {
  if (!graph.track || layout.gantries) return null
  const wayOutX = Math.min(...graph.outLanes.map((l) => l.x))
  const over = graph.edges.filter((e) => {
    const [a, b] = [graph.nodes[e.from], graph.nodes[e.to]]
    return e.axis === 'z' && e.zone !== null && a.x >= wayOutX && (a.z - layout.trackZ) * (b.z - layout.trackZ) <= 0
  })
  if (over.length === 0) return null
  const xs = over.map((e) => graph.nodes[e.from].x)
  return { zones: [...new Set(over.map((e) => e.zone as string))], x0: Math.min(...xs), x1: Math.max(...xs) }
}

/** [A] Between the edge of the truck road and that of the tractors' road at least (m). */
const ROADS_APART_M = 1

/** How far the rail terminal lies landside of the trucks' outbound road at the least (m), middle to middle, at its angle: its waterside lane, and the ends of the first track. */
function truckRoadGapM(graph: LandsideGraph, layout: RailLayout): number {
  const yard = layout.gantries as GantryYard
  const [from, to] = [graph.track!.offX, graph.yardEndX as number]
  const steps = Math.max(1, Math.ceil(Math.abs(to - from) / 10))
  const edge = [
    ...Array.from({ length: steps + 1 }, (_, i) => yardPoint(yard, from + ((to - from) * i) / steps, yard.z + LANE_A_M)),
    ...[layout.trainX0, layout.trainX0 + layout.trainM].map((x) => trackPoint(yard, x, layout.trackZ)),
  ]
  const road = graph.edges.filter((e) => e.axis === 'x' && e.from.startsWith('ls:RO@') && e.to.startsWith('ls:RO@')).map((e) => [graph.nodes[e.from], graph.nodes[e.to]])
  return Math.min(...edge.flatMap((p) => road.filter(([a, b]) => Math.min(a.x, b.x) <= p.x && p.x <= Math.max(a.x, b.x)).map(([a]) => p.z - a.z)))
}

/** What does not fit where a rail terminal with gantries stands (#602): behind the blocks, along its row of stands. */
function yardFitProblems(config: ScenarioConfig): string[] {
  if (!config.rail?.gantries || !hasLandside(config)) return []
  const graph = buildLandsideGraph(config)
  const layout = build(config, graph)
  if (!layout?.gantries) return []
  const out: string[] = []
  const overM = 2 * ROAD_HALF_WIDTH_M + ROADS_APART_M - truckRoadGapM(graph, layout)
  if (overM > 0) out.push(`the blocks are ${Math.ceil(overM)} m too long: the truck road behind them would lie on the road of the rail terminal. Use fewer bays, a smaller angle of the tracks or no trains`)
  const short = layout.rowOf.findIndex((row) => row.length < 3)
  if (short >= 0) out.push(`rail gantry ${short + 1} has fewer than three cassette stands beside its part of a train: use more cassettes, fewer gantries or shorter trains`)
  const shut = layout.rowOf.findIndex((row, section) => row.length >= 3 && gantryRest(layout, section, row[0].x) === null)
  if (shut >= 0) out.push(`rail gantry ${shut + 1} has no place to wait clear of the tractors' road: use fewer gantries or longer trains`)
  return out
}

/** What does not fit between the gate and the trucks' way out when tractors run a train's boxes (#600): their bays, the train. A shorter yard has less room. */
export function railFitProblems(config: ScenarioConfig): string[] {
  if (cassettesOf(config)) return yardFitProblems(config)
  const tractors = railTractorsOf(config)
  if (!tractors || !config.rail || !hasLandside(config)) return []
  // not the cached graph: the caller may still change the config it checks
  const graph = buildLandsideGraph(config)
  const { track } = graph
  if (!track) return []
  const out: string[] = []
  const laneM = track.offX - track.onX
  const mostTractors = Math.floor((laneM - 2 * BAY_WAY_M) / TRACTOR_BAY_PITCH_M) + 1
  if (tractors.count > mostTractors) out.push(`the yard is too short for the bays of ${tractors.count} tractors, it has room for ${Math.max(0, mostTractors)}: add blocks or switch the trains off`)
  const layout = build(config, graph) as RailLayout
  const { trainX0, trainM, tracksZ } = layout
  const served = new Set(Array.from({ length: config.rail.wagons }, (_, k) => wagonSection(layout, k)))
  if (out.length === 0 && served.size < config.rail.stackers) out.push(`a train of ${config.rail.wagons} wagons is too short for ${config.rail.stackers} reach stackers with ${tractors.count} tractors: ${config.rail.stackers - served.size} of them would have no wagon beside it`)
  const roadZ = Math.min(graph.exitRoad?.z ?? Infinity, graph.access?.z ?? Infinity) - ROAD_HALF_WIDTH_M
  const overM = Math.max(...tracksZ) + TRACK_CLEAR_M - roadZ
  if (overM > 0) out.push(`the blocks are ${Math.ceil(overM)} m too long: the tracks behind them would lie on the trucks' way out. Use fewer bays or switch the trains off`)
  const gateX = Math.max(...graph.inLanes.map((l) => l.x), graph.oogX ?? -Infinity) + GATE_CLEAR_M
  if (trainX0 < gateX) out.push(`the yard is ${Math.ceil(gateX - trainX0)} m too short for a train of ${config.rail.wagons} wagons (${Math.round(trainM)} m): add blocks or switch the trains off`)
  return out
}
