/**
 * Lock & Load level data. Bay 14, rows by index (see `ROW_LABELS`). Loading follows the stow sequence: tier by
 * tier, alternating either side of the centreline (rows 01, 02, 03, 04, 05, 06), so each level's start bay is the
 * first `n` cells of the sequence and its loading jobs target the cells that come next; discharge jobs take the
 * loaded cells off in reverse (`dischargeJob`).
 */
import type { Job, LevelData } from '../types/engine'
import { BOX_H, CHASSIS_TOP, DECK_Y, ROW_X, TRUCK_X } from './geometry'

/** Row indices in stowage order: 01, 02, 03, 04, 05, 06. */
export const STOW_ORDER: readonly number[] = [3, 2, 4, 1, 5, 0]

/** The `k`-th cell of the stow sequence (0-based): its row index and tier index (0 is tier 82). */
export function stowCell(k: number): { row: number; tier: number } {
  return { row: STOW_ORDER[k % STOW_ORDER.length]!, tier: Math.floor(k / STOW_ORDER.length) }
}

/** A bay with the first `n` cells of the stow sequence loaded on deck. */
export function bayFrom(n: number): number[] {
  const bay = [0, 0, 0, 0, 0, 0]
  for (let k = 0; k < n; k++) bay[stowCell(k).row]!++
  return bay
}

/** The `i`-th discharge job (0-based) from a bay of `loaded` cells: discharge is the stow sequence in reverse, so
 * the last cell loaded comes off first (top tier first). */
export function dischargeJob(loaded: number, i: number, kind: Job['kind']): Job {
  const { row, tier } = stowCell(loaded - 1 - i)
  return { from: 'deck', kind, target: row, tier }
}

/** Medal times from the reference time B (s): Master 0.85 B, Gold 1.1 B, Silver 1.6 B, each rounded to the
 * nearest `MEDAL_STEP` seconds. A unit test re-runs the autopilot and fails when B drifts from `reference`. */
export const MEDAL_FACTORS = { master: 0.85, gold: 1.1, silver: 1.6 } as const
export const MEDAL_STEP = 0.5
export function medalsFrom(b: number): LevelData['medals'] {
  const r = (f: number) => Math.round((f * b) / MEDAL_STEP) * MEDAL_STEP
  return { master: r(MEDAL_FACTORS.master), gold: r(MEDAL_FACTORS.gold), silver: r(MEDAL_FACTORS.silver) }
}

export const LEVELS: readonly LevelData[] = [
  {
    n: 1,
    name: 'First Touch',
    hoistOnly: true,
    bay: bayFrom(2),
    jobs: [{ from: 'attached', kind: 'reefer', target: 4, start: { x: ROW_X[4]!, bottom: DECK_Y + 6.5 } }],
    reference: 4.1,
    medals: medalsFrom(4.1),
  },
  {
    n: 2,
    name: 'Across the Quay',
    hoistOnly: false,
    bay: bayFrom(3),
    jobs: [
      { from: 'attached', kind: 'std', target: STOW_ORDER[3]!, start: { x: TRUCK_X, bottom: CHASSIS_TOP + BOX_H + 3 } },
    ],
    reference: 21.2,
    medals: medalsFrom(21.2),
  },
  {
    n: 3,
    name: 'Pick It Up',
    hoistOnly: false,
    bay: bayFrom(4),
    jobs: [
      { from: 'truck', kind: 'std', target: stowCell(4).row },
      { from: 'truck', kind: 'hot', target: stowCell(5).row, hot: 22 },
    ],
    reference: 65,
    medals: medalsFrom(65),
  },
  {
    n: 4,
    name: 'Coming Ashore',
    hoistOnly: false,
    bay: bayFrom(8),
    jobs: [dischargeJob(8, 0, 'std'), dischargeJob(8, 1, 'hazard')],
    reference: 57.6,
    medals: medalsFrom(57.6),
  },
  {
    // LL12: 20 ft and 40 ft from trucks. Two 20 ft boxes fill the next stow cell end to end (fore, then aft); the
    // spreader telescopes to 20 ft before the first pick and back to 40 ft for the last box.
    n: 5,
    name: 'Twenty, Twenty, Forty',
    hoistOnly: false,
    bay: bayFrom(4),
    jobs: [
      { from: 'truck', kind: 'std', target: stowCell(4).row, size: 20, end: 'fore' },
      { from: 'truck', kind: 'reefer', target: stowCell(4).row, size: 20, end: 'aft' },
      { from: 'truck', kind: 'std', target: stowCell(5).row },
    ],
    reference: 104.9,
    medals: medalsFrom(104.9),
  },
]

export function levelByNumber(n: number): LevelData {
  return LEVELS.find((l) => l.n === n) ?? LEVELS[0]!
}
