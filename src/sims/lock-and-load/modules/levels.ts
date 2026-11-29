/** Lock & Load level data. Bay 14, rows by index (see `ROW_LABELS`); loading order alternates about the centreline. */
import type { LevelData } from '../types/engine'
import { BOX_H, CHASSIS_TOP, DECK_Y, ROW_X, TRUCK_X } from './geometry'

/** Row indices in stowage order: 01, 02, 03, 04, 05, 06. */
export const STOW_ORDER: readonly number[] = [3, 2, 4, 1, 5, 0]

/** A bay with the first `n` cells of the stow order loaded on deck (one tier). */
export function bayFrom(n: number): number[] {
  const bay = [0, 0, 0, 0, 0, 0]
  for (const i of STOW_ORDER.slice(0, n)) bay[i] = 1
  return bay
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
]

export function levelByNumber(n: number): LevelData {
  return LEVELS.find((l) => l.n === n) ?? LEVELS[0]!
}
