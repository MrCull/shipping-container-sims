/**
 * The days London Gateway can run. Unlike TTI it mostly serves its own country, by road and rail. Published yearly and daily figures
 * are in #602; ship calls, boxes a call and the share that changes ship are not published, so they are assumed [A]. Pure.
 */
import { nextRandom } from '../../engine/rng'
import type { ContainerSize, PortRotation, VesselConfig, VesselSizeClass, Weights } from '../../scenario/types'
import { vesselName } from '../../scenario/vesselNames'
import type { OperatingDay } from '../types'
import { LG_TRAINS } from './railTerminal'

/** [A] Weights of the lines. Gemini (Maersk, Hapag-Lloyd) calls with AE1, AE3 and AE5 (Maersk, February 2026). */
export const LG_LINE_WEIGHTS: Weights<string> = { Maersk: 28, 'Hapag-Lloyd': 26, 'CMA CGM': 14, ONE: 12, MSC: 6, COSCO: 5, Evergreen: 4, HMM: 3, ZIM: 1, 'Yang Ming': 1 }

/** [V] 23 % of the boxes are 20 ft (Department for Transport, 2025, London Gateway and Tilbury together). [A] How the 40 ft ones split. */
const SIZE_MIX: Weights<ContainerSize> = { '20': 0.23, '40': 0.2, '40HC': 0.57 }
/** [V] 3 % of the boxes in and 43 % of those out are empty (the same table). */
const EMPTY_IN = 0.03
const EMPTY_OUT = 0.43
/** [A] No figure is published. */
const CHANGE_SHIP = 0.1
/** [A] Share of the full boxes that are reefers. */
const REEFER_SHARE = 0.08

/** [A] The Asia to Europe loop of the ships here, in short. */
const ROTATION: PortRotation = { terminal: 'GBLGP', ports: ['GBLGP', 'NLRTM', 'DEHAM', 'CNSHA', 'CNNGB', 'SGSIN', 'MAPTM'] }

interface Call {
  line: string
  size: VesselSizeClass
  /** Arrival, hours after the start of the run. */
  atH: number
  boxesIn: number
  boxesOut: number
  /**
   * [A] Quay cranes at most. In the picture 16 were shared out 5, 3, 4 and 4 over four ships, the largest 5. Here a fifth crane stands
   * waiting for its neighbours: the largest ship of the normal day, alone at the quay, was done in 22.7 h with four and 26.8 h with five.
   */
  cranes: number
}

function shipsOf(calls: readonly Call[], scale: number, seed: number): VesselConfig[] {
  let state = seed
  const rng = () => {
    const [value, next] = nextRandom(state)
    state = next
    return value
  }
  return calls.map((c, i) => {
    const discharge = Math.round(c.boxesIn * scale)
    const out = Math.round(c.boxesOut * scale)
    const empties = Math.round(out * EMPTY_OUT)
    const small = Math.round(empties * SIZE_MIX['20']!)
    const transshipment = Math.round((out - empties) * CHANGE_SHIP)
    return {
      id: `V${String(i + 1).padStart(3, '0')}`,
      name: vesselName(c.line, rng),
      line: c.line,
      arrivalS: Math.round(c.atH * 3600),
      sizeClass: c.size,
      discharge,
      dischargeTransshipment: Math.round(discharge * CHANGE_SHIP),
      load: out - empties - transshipment,
      transshipment,
      empties: [{ size: '40HC', line: c.line, count: empties - small }, { size: '20', line: c.line, count: small }],
      maxSts: c.cranes,
    }
  })
}

/** [A] Four ships, as many as alongside in the picture (there 400, 395, 375 and 265 m; here 400, 366, 294 and 180 m), about 4,500 boxes: an average day by the 2025 figures is 4,600. */
const NORMAL_CALLS: Call[] = [
  { line: 'Maersk', size: 'ulcv', atH: 0, boxesIn: 1150, boxesOut: 950, cranes: 4 },
  { line: 'Hapag-Lloyd', size: 'neo-panamax', atH: 1.5, boxesIn: 700, boxesOut: 600, cranes: 4 },
  { line: 'CMA CGM', size: 'panamax', atH: 3, boxesIn: 380, boxesOut: 350, cranes: 4 },
  { line: 'ONE', size: 'feedermax', atH: 5, boxesIn: 180, boxesOut: 190, cranes: 3 },
]

/** [A] Four large ships within an hour, which fill the quay, and a fifth that waits for a berth. */
const PEAK_CALLS: Call[] = [
  { line: 'Hapag-Lloyd', size: 'ulcv', atH: 0, boxesIn: 1500, boxesOut: 1200, cranes: 4 },
  { line: 'Maersk', size: 'ulcv', atH: 0.25, boxesIn: 1300, boxesOut: 1100, cranes: 4 },
  { line: 'ONE', size: 'neo-panamax', atH: 0.5, boxesIn: 850, boxesOut: 700, cranes: 4 },
  { line: 'CMA CGM', size: 'panamax', atH: 0.75, boxesIn: 450, boxesOut: 400, cranes: 4 },
  { line: 'Maersk', size: 'neo-panamax', atH: 1, boxesIn: 700, boxesOut: 600, cranes: 4 },
]

/** Trucks an hour from midnight: [V] around 1,800 a day, most from 04:00 to 07:00 and 12:00 to 18:00, open day and night. [A] The shape. */
export const LG_TRUCKS_PER_HOUR = [45, 40, 40, 60, 110, 120, 115, 85, 70, 70, 72, 80, 105, 110, 110, 108, 105, 100, 72, 55, 45, 38, 35, 40]

const COMMON = {
  startClockS: 8 * 3600,
  truckProfile: LG_TRUCKS_PER_HOUR,
  reeferShare: REEFER_SHARE,
  emptyShare: EMPTY_IN,
  sizeMix: SIZE_MIX,
  lines: LG_LINE_WEIGHTS,
  portRotation: ROTATION,
  trains: LG_TRAINS,
}
/** [A] Boxes of the empties' stock, of the sizes and lines the ships take. */
const emptyStock = (count: number, lines: Weights<string>) => ({ count, maxAgeS: 7 * 86400, sizeMix: { '20': 0.25, '40HC': 0.75 } as Weights<ContainerSize>, lines })

export const LG_NORMAL_DAY: OperatingDay = {
  ...COMMON,
  seed: 2026,
  ships: (movesScale = 1) => shipsOf(NORMAL_CALLS, movesScale, 17),
  truckScale: 1,
  yardStart: { mode: 'prefilled', targetPct: 50, mix: { import: 55, export: 30, transshipment: 15 } },
  emptyPool: emptyStock(2200, { Maersk: 42, 'Hapag-Lloyd': 28, 'CMA CGM': 18, ONE: 12 }),
}

export const LG_PEAK_DAY: OperatingDay = {
  ...COMMON,
  seed: 99,
  ships: (movesScale = 1) => shipsOf(PEAK_CALLS, movesScale, 23),
  truckScale: 1.4,
  yardStart: { mode: 'prefilled', targetPct: 65, mix: { import: 55, export: 30, transshipment: 15 } },
  emptyPool: emptyStock(3600, { Maersk: 42, 'Hapag-Lloyd': 28, ONE: 18, 'CMA CGM': 12 }),
}
