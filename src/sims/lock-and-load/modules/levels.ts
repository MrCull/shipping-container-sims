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

export const LEVELS: readonly LevelData[] = [
  {
    n: 1,
    name: 'First Touch',
    hoistOnly: true,
    bay: bayFrom(2),
    jobs: [{ from: 'attached', kind: 'reefer', target: 4, start: { x: ROW_X[4]!, bottom: DECK_Y + 6.5 } }],
    medals: { master: 3.5, gold: 4.5, silver: 6.6 },
  },
  {
    n: 2,
    name: 'Across the Quay',
    hoistOnly: false,
    bay: bayFrom(3),
    jobs: [
      { from: 'attached', kind: 'std', target: STOW_ORDER[3]!, start: { x: TRUCK_X, bottom: CHASSIS_TOP + BOX_H + 3 } },
    ],
    medals: { master: 19, gold: 25, silver: 36 },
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
    medals: { master: 46, gold: 60, silver: 86 },
  },
  {
    n: 4,
    name: 'Coming Ashore',
    hoistOnly: false,
    bay: bayFrom(8),
    jobs: [dischargeJob(8, 0, 'std'), dischargeJob(8, 1, 'hazard')],
    medals: { master: 46, gold: 60, silver: 86 },
  },
]

export function levelByNumber(n: number): LevelData {
  return LEVELS.find((l) => l.n === n) ?? LEVELS[0]!
}
