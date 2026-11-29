/**
 * Lock & Load presentation: pure view logic over the engine state (no DOM, timers or Three.js). The Vue HUD shows
 * exactly what `present` returns.
 */
import type { LevelData, Medal, ShiftState } from '../types/engine'
import { guideTarget, lockOption, TRUCK_CLEAR } from './engine'
import { CHASSIS_TOP, ROW_LABELS, tierLabel, TRUCK_X } from './geometry'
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

const HINTS: Record<number, string> = { 1: S.hintLevel1, 2: S.hintLevel2, 3: S.hintLevel3, 4: S.hintLevel4 }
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
  if (!job || job.from === 'deck') return null
  return { row: ROW_LABELS[job.target]!, tier: tierLabel(state.bay[job.target]!) }
}

/** One end of the current move on the bay plan: a cell's real labels, or the truck lane. */
export type MoveEnd = { row: string; tier: string } | 'truck'

/** The bay-plan cells of the current move: where the box comes from and where it goes (loading: truck or spreader
 * to a cell; discharge: the box's deck cell to the truck), or null when the level is done. */
export function moveCells(state: ShiftState, level: LevelData): { from: MoveEnd; to: MoveEnd } | null {
  const job = level.jobs[state.jobIndex]
  if (state.done || !job) return null
  if (job.from === 'deck') {
    const tier = state.load ? (job.tier ?? state.bay[job.target]!) : (job.tier ?? state.bay[job.target]! - 1)
    return { from: cellLabel(job.target, tier), to: 'truck' }
  }
  return { from: 'truck', to: cellLabel(job.target, state.bay[job.target]!) }
}

export function objectiveFor(state: ShiftState, level: LevelData): string {
  if (state.done) return S.objectiveComplete
  const cell = targetCellLabel(state, level)
  const job = level.jobs[state.jobIndex]
  if (state.twistlock?.action === 'lock') return S.objectiveLocking
  if (job?.from === 'deck') return dischargeObjective(state, level)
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

/** Discharge: down onto the deck box, lock on, carry it to the waiting truck, unlock on the chassis. */
function dischargeObjective(state: ShiftState, level: LevelData): string {
  const option = lockOption(state, level)
  if (option === 'lock') return S.objectiveLockOn
  if (option === 'unlock' || state.twistlock?.action === 'unlock') return S.objectiveUnlock
  if (state.rest && !state.rest.seated && state.rest.kind !== 'ground') return S.objectiveOffTarget
  if (!state.load) {
    // Just unlocked on the truck: lift clear so it can drive off.
    if (state.rest?.kind === 'truck') return S.objectiveLiftClear
    const cells = moveCells(state, level)
    return cells && cells.from !== 'truck' ? S.objectivePickFrom(cells.from.row, cells.from.tier) : ''
  }
  if (state.rest?.kind === 'stack' || state.rest?.kind === 'deck') return S.objectiveOffTarget
  return guideTarget(state, level) ? S.objectiveToTruck : S.objectiveWaitTruck
}

export function present(state: ShiftState, level: LevelData): HudView {
  const option = lockOption(state, level)
  const job = level.jobs[state.jobIndex]
  let dropLabel: string | null = null
  const guide = state.load && job && !state.rest ? guideTarget(state, level) : null
  if (guide) dropLabel = `↓ ${Math.max(0, state.bottomY - guide.surface).toFixed(1)} m`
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
