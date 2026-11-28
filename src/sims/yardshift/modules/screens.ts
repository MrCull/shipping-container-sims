/**
 * Yardshift screen content (#386), pure TS: the level intro, result and fail screens, the level picker rows and the
 * undo button. Vue modals render these strings and nothing else.
 */
import { undoRejection, UNDO_SHIFT_MS } from './engine'
import { isUnlocked, type LevelBest, type Progress } from './progress'
import { WIDE_PX } from './screenLayout'
import { starsFor, type Stars } from './stars'
import type { LevelDef, ShiftState } from '../types/engine'

export interface IntroView {
  title: string
  objective: string
  target: string
  shift: string
  tip: string
}

export interface ResultView {
  title: string
  stars: Stars
  verdict: string
  rehandles: string
  score: string
  combo: string
  bonuses: string
  timeEarned: string
  /** "Next shift" when a later level exists. */
  hasNext: boolean
  /** The next level's name, three-star target and tip (owner round 8: the result is the only stop between shifts). */
  next: NextPreview | null
  /** A "NEW BEST" badge: a level played before beat its best score or stars. */
  newBest: boolean
}

/** What the intro gave, folded into the result screen. */
export interface NextPreview {
  title: string
  target: string
  tip: string
}

/**
 * How a level starts (owner round 8): `entry` (the first level of a visit), `picker` (a level picked from the level
 * picker), `next` (the result screen's "Next shift") or `retry` ("Retry", "Try again", Restart).
 */
export type LevelStart = 'entry' | 'picker' | 'next' | 'retry'

export interface FailView {
  title: string
  reason: string
  left: string
  /** "Undo last move" is offered after a blocked failure while the undo is still available. */
  canUndo: boolean
}

export interface PickerRow {
  number: number
  name: string
  locked: boolean
  stars: string
  best: string
}

/** The start choice on entering Yardshift with progress past level 1 (owner round 6). */
export interface StartChoiceView {
  title: string
  detail: string
  continueLevel: number
  continueLabel: string
  restartLabel: string
}

/** What entering Yardshift opens: the level loaded under the first screen, and the start choice or null (its intro). */
export interface EntryPlan {
  level: number
  choice: StartChoiceView | null
}

export interface UndoView {
  enabled: boolean
  label: string
  /** Why undo is unavailable (empty when enabled). */
  reason: string
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

function starText(stars: number): string {
  return '★'.repeat(stars) + '☆'.repeat(3 - stars)
}

/**
 * Every star target and the rehandle limit on one short line (owner round 9): three stars at the minimum, two at one
 * more, and the limit read as "fail above N" (one star covers the rest).
 */
export function starTargets(minRehandles: number, maxRehandles: number): string {
  return `★★★ ${plural(minRehandles, 'rehandle', 'rehandles')} · ★★ ${minRehandles + 1} · fail above ${maxRehandles}`
}

export function introView(level: LevelDef, minRehandles: number): IntroView {
  return {
    title: `${level.number}. ${level.name}`,
    objective: `Load ${level.count} containers in order.`,
    target: starTargets(minRehandles, level.maxRehandles),
    shift: `${level.shiftSeconds}s shift`,
    tip: level.tip,
  }
}

export function resultView(
  state: ShiftState,
  minRehandles: number,
  levelCount: number,
  nextLevel: { level: LevelDef; minRehandles: number } | null = null,
  newBest = false,
): ResultView {
  const stars = starsFor(state.rehandles, minRehandles)
  const preview = nextLevel ? introView(nextLevel.level, nextLevel.minRehandles) : null
  return {
    title: 'YARD CLEARED',
    stars,
    verdict: stars === 3 ? 'Optimal clearance!' : 'Shift complete',
    rehandles: `${plural(state.rehandles, 'rehandle', 'rehandles')} · minimum ${minRehandles}`,
    score: `${state.score} points`,
    combo: `Best combo ×${state.bestCombo}`,
    // Owner round 9: short lines, no single-word orphan; the bonus is "Bonus" everywhere.
    bonuses: plural(state.golds, 'bonus', 'bonuses'),
    timeEarned: `+${(state.earnedMs / 1000).toFixed(1)}s earned`,
    hasNext: state.level.number < levelCount,
    next: preview ? { title: `Next: ${preview.title}`, target: preview.target, tip: preview.tip } : null,
    newBest,
  }
}

/** Only the first level of a visit and a level picked from the picker open the intro; the rest start at once. */
export function opensIntro(start: LevelStart): boolean {
  return start === 'entry' || start === 'picker'
}

/** A completed shift beats a best kept from an earlier completion (a first completion is not a "new best"). */
export function isNewBest(previous: LevelBest | undefined, stars: number, score: number): boolean {
  if (!previous || previous.score === null) return false
  return stars > previous.stars || score > previous.score
}

/**
 * The ready cue after a screen closes (clocks frozen, owner round 9): two beats, "Ready" then "Go", half each, each
 * with a tick (`readyTickCue`). A tap made during it is buffered and applied when play starts.
 */
export const READY_MS = 1200

/** The ready cue's beat with `msLeft` to go: 1 ("Ready"), 2 ("Go"), or 0 when it is over. */
export function readyBeat(msLeft: number): 0 | 1 | 2 {
  if (!(msLeft > 0)) return 0
  return msLeft > READY_MS / 2 ? 1 : 2
}

/** The ready cue's text with `msLeft` of it to go, or empty when it is over. */
export function readyLabel(msLeft: number): string {
  return ['', 'Ready', 'Go'][readyBeat(msLeft)]!
}

/**
 * The result card waits this long after `completed` (owner round 9; the clocks have stopped), so the last collect's
 * burst, the truck driving off and the final flourish play first and the star chimes do not overlap them.
 */
export const RESULT_DELAY_MS = 1200

export type Screen = 'start' | 'intro' | 'pause' | 'levels' | 'result' | 'fail'

/** The screen over the yard: an overlay first, then the result (once its delay is over) or the fail screen. */
export function screenFor(overlay: Screen | null, status: ShiftState['status'], resultHoldMs: number): Screen | null {
  if (overlay) return overlay
  if (status === 'complete') return resultHoldMs > 0 ? null : 'result'
  if (status === 'failed') return 'fail'
  return null
}

/** Restart asks for a second tap within this window (owner round 9). */
export const RESTART_CONFIRM_MS = 2000

/** The Restart button's label while `armedMs` of its confirmation window is left. */
export function restartLabel(armedMs: number): string {
  return armedMs > 0 ? 'Tap again to restart' : 'Restart'
}

/** The desktop key legend (owner round 9), on wide screens only (`WIDE_PX`), else null. */
export function keyLegend(width: number): string | null {
  return width >= WIDE_PX ? '1-9 stacks · C collect · R receipt · U undo · Esc pause' : null
}

/** Result screen juice timing (render only): the first star pops at `STAR_FIRST_MS`, the next every `STAR_GAP_MS`. */
export const STAR_FIRST_MS = 250
export const STAR_GAP_MS = 300
/** The score counts up from 0 over this long. */
export const SCORE_COUNT_MS = 700
/** The whole reveal is over by then (three stars and the count). */
export const REVEAL_MS = Math.max(SCORE_COUNT_MS, STAR_FIRST_MS + 2 * STAR_GAP_MS + 200)

/**
 * The result reveal `elapsedMs` after the screen opened: stars shown so far, the score counted up so far (ease out)
 * and whether it is over. A tap or reduced motion passes `Infinity` for the final state at once.
 */
export function resultReveal(elapsedMs: number, stars: number, score: number): { stars: number; score: number; done: boolean } {
  if (elapsedMs >= REVEAL_MS) return { stars, score, done: true }
  const shown = elapsedMs < STAR_FIRST_MS ? 0 : Math.min(stars, 1 + Math.floor((elapsedMs - STAR_FIRST_MS) / STAR_GAP_MS))
  const t = Math.min(1, Math.max(0, elapsedMs / SCORE_COUNT_MS))
  return { stars: shown, score: Math.round(score * (1 - (1 - t) ** 3)), done: false }
}

export function failView(state: ShiftState): FailView {
  const blocked = state.failure?.reason === 'blocked'
  const left = state.level.count - state.collected
  return {
    title: blocked ? 'Yard blocked' : 'Time’s up',
    reason: state.failure?.message ?? '',
    left: `${plural(left, 'container', 'containers')} left · ${state.score} points`,
    canUndo: blocked && undoRejection(state) === null,
  }
}

export function pickerRows(levels: readonly LevelDef[], progress: Progress, unlockAll: boolean): PickerRow[] {
  return levels.map((level) => {
    const best = progress.levels[level.number]
    const locked = !isUnlocked(progress, level.number, unlockAll)
    return {
      number: level.number,
      name: level.name,
      locked,
      stars: best && best.stars > 0 ? starText(best.stars) : '',
      best: locked ? 'Locked' : best?.score != null ? `Best ${best.score}` : 'Not played',
    }
  })
}

/**
 * Entering Yardshift (owner round 6): with only level 1 unlocked, or with the `?unlock=all` dev flag, level 1's intro;
 * otherwise level N (the highest unlocked) under a choice of "Start from level 1" (first and primary, owner round 7)
 * or "Continue at level N".
 */
export function entryPlan(progress: Progress, levels: readonly LevelDef[], unlockAll: boolean): EntryPlan {
  const n = Math.min(levels.length, progress.unlocked)
  if (unlockAll || n <= 1) return { level: 1, choice: null }
  return {
    level: n,
    choice: {
      title: 'Welcome back',
      detail: `Your furthest shift: ${n}. ${levels[n - 1]!.name}`,
      continueLevel: n,
      continueLabel: `Continue at level ${n}`,
      restartLabel: 'Start from level 1',
    },
  }
}

export function undoView(state: ShiftState): UndoView {
  const r = undoRejection(state)
  const label = `Undo (${state.undosLeft})`
  if (!r) return { enabled: true, label, reason: '' }
  const reason =
    r.reason === 'undo-low-time'
      ? `Undo needs more than ${UNDO_SHIFT_MS / 1000}s of shift.`
      : r.reason === 'crane-busy' || r.reason === 'shift-over'
        ? ''
        : r.message
  return { enabled: false, label, reason }
}
