/**
 * Lock & Load presentation: pure view logic over the engine state (no DOM, timers or Three.js). The Vue HUD shows
 * exactly what `present` returns.
 */
import type { LevelData, Medal, ShiftState } from '../types/engine'
import { lockOption, TRUCK_CLEAR } from './engine'
import { BOX_H, CHASSIS_TOP, DECK_Y, ROW_LABELS, tierLabel, TRUCK_X } from './geometry'
import { LEVELS } from './levels'
import { formatTime, S } from './strings'

export interface HudView {
  levelBadge: string
  levelName: string
  timer: string
  medalTarget: string
  objective: string
  /** The level's first-control hint, shown until the first input. */
  hint: string | null
  /** The Lock/Unlock button: shown only when the action is legal now. */
  lockButton: { action: 'lock' | 'unlock'; label: string } | null
  /** Height of the box underside above its landing cell, e.g. `↓ 6.5 m`, or null when not carrying. */
  dropLabel: string | null
  result: { medal: Medal; medalName: string; time: string } | null
  /** The one-time "lift higher" hint, shown for `SWING_HINT_S` after the load first swings far on a long rope. */
  swingHint: string | null
  /** The automatic hoist move in progress (`Travel height`, `Approach height`), or null. */
  autoLabel: string | null
  paused: boolean
  /** A next level exists (the result card offers it). */
  hasNext: boolean
  /** The hot-box timer shown above a carried hot box (`low` under `HOT_LOW_S`), or null. */
  hotTimer: { label: string; low: boolean } | null
}

const HINTS: Record<number, string> = { 1: S.hintLevel1, 2: S.hintLevel2, 3: S.hintLevel3 }
/** The hot-box timer turns urgent below this (s). */
export const HOT_LOW_S = 6

/** The real labels of a cell in bay 14: row index (0..5) and tier index (0 is deck tier 82). */
export function cellLabel(row: number, tier: number): { row: string; tier: string } {
  return { row: ROW_LABELS[row]!, tier: tierLabel(tier) }
}
/** How long the swing hint shows (s of sim time). */
export const SWING_HINT_S = 2.8

export function targetCellLabel(state: ShiftState, level: LevelData): { row: string; tier: string } | null {
  const job = level.jobs[state.jobIndex]
  if (!job) return null
  return { row: ROW_LABELS[job.target]!, tier: tierLabel(state.bay[job.target]!) }
}

export function objectiveFor(state: ShiftState, level: LevelData): string {
  if (state.done) return S.objectiveComplete
  const cell = targetCellLabel(state, level)
  const job = level.jobs[state.jobIndex]
  if (state.twistlock?.action === 'lock') return S.objectiveLocking
  if (!state.load && job?.from === 'truck') {
    if (state.truck.phase !== 'parked' || !state.truck.box) return S.objectiveNextTruck
    if (lockOption(state, level) === 'lock') return S.objectiveLockOn
    if (state.rest && !state.rest.seated && state.rest.kind !== 'ground') return S.objectiveOffTarget
    return S.objectivePickUp
  }
  if (state.load && state.bottomY < CHASSIS_TOP + TRUCK_CLEAR && Math.abs(state.loadX - TRUCK_X) < 3) return S.objectiveLiftClear
  if (state.load && state.rest && state.rest.kind !== 'ground') {
    if (lockOption(state, level) === 'unlock' || state.twistlock?.action === 'unlock') return S.objectiveUnlock
    if (!state.rest.seated || state.rest.row !== level.jobs[state.jobIndex]?.target) return S.objectiveOffTarget
  }
  return cell ? S.objectiveLower(cell.row, cell.tier) : ''
}

export function present(state: ShiftState, level: LevelData): HudView {
  const option = lockOption(state, level)
  const job = level.jobs[state.jobIndex]
  let dropLabel: string | null = null
  if (state.load && job && !state.rest) {
    const surface = DECK_Y + state.bay[job.target]! * BOX_H
    dropLabel = `↓ ${Math.max(0, state.bottomY - surface).toFixed(1)} m`
  }
  return {
    levelBadge: `L${level.n}`,
    levelName: level.name,
    timer: formatTime(state.levelTime),
    medalTarget: S.medalTarget(S.medalName.gold, formatTime(level.medals.gold)),
    objective: objectiveFor(state, level),
    hint: !state.running && !state.done ? (HINTS[level.n] ?? null) : null,
    lockButton: option ? { action: option, label: option === 'lock' ? S.lock : S.unlock } : null,
    dropLabel,
    swingHint: state.swingHintAt !== null && state.time - state.swingHintAt < SWING_HINT_S ? S.hintSwing : null,
    autoLabel: state.auto ? (state.auto.target === 'travel' ? S.autoTravel : S.autoApproach) : null,
    paused: state.paused,
    hasNext: LEVELS.some((l) => l.n === level.n + 1),
    hotTimer:
      state.load?.kind === 'hot' && state.hotLeft !== null
        ? {
            label: state.hotLeft > 0 ? S.hotTimer(state.hotLeft.toFixed(1)) : S.hotMissed,
            low: state.hotLeft < HOT_LOW_S,
          }
        : null,
    result: state.result
      ? { medal: state.result.medal, medalName: S.medalName[state.result.medal], time: formatTime(state.result.time) }
      : null,
  }
}
