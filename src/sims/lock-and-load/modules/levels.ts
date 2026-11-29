/**
 * Lock & Load level data. Bay 14, rows by index (see `ROW_LABELS`). Loading follows the stow sequence: tier by
 * tier, alternating either side of the centreline (rows 01, 02, 03, 04, 05, 06), so each level's start bay is the
 * first `n` cells of the sequence and its loading jobs target the cells that come next; discharge jobs take the
 * loaded cells off in reverse (`dischargeJob`).
 */
import type { Job, LevelData, Twenty } from '../types/engine'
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

/** The 20 ft boxes of a bay of 20s with the first `n` stow cells loaded: each cell holds a fore and an aft box. */
export function twentiesFrom(n: number): Twenty[] {
  const out: Twenty[] = []
  for (let k = 0; k < n; k++) {
    const { row, tier } = stowCell(k)
    out.push({ row, tier, end: 'fore' }, { row, tier, end: 'aft' })
  }
  return out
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
    // LL12: a bay of 20s. Every loaded cell of bay 14 holds two 20 ft boxes end to end (fore bay 13, aft bay 15), and
    // four 20 ft boxes come by truck to fill Row 05 and Row 06, fore then aft. No 20 ft box sits beside a 40 ft one
    // (rare on a real ship); the spreader telescopes to 20 ft before the first pick and stays there.
    n: 5,
    name: 'Bay of Twenties',
    hoistOnly: false,
    bay: bayFrom(4),
    twenties: twentiesFrom(4),
    jobs: [
      { from: 'truck', kind: 'std', target: stowCell(4).row, size: 20, end: 'fore' },
      { from: 'truck', kind: 'reefer', target: stowCell(4).row, size: 20, end: 'aft' },
      { from: 'truck', kind: 'std', target: stowCell(5).row, size: 20, end: 'fore' },
      { from: 'truck', kind: 'std', target: stowCell(5).row, size: 20, end: 'aft' },
    ],
    reference: 148.5,
    medals: medalsFrom(148.5),
  },
]

export function levelByNumber(n: number): LevelData {
  return LEVELS.find((l) => l.n === n) ?? LEVELS[0]!
}
