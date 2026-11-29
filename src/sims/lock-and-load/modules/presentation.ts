/**
 * Lock & Load presentation: pure view logic over the engine state (no DOM, timers or Three.js). The Vue HUD shows
 * exactly what `present` returns.
 */
import type { LevelData, LevelResult, Medal, ScoreState, ShiftState } from '../types/engine'
import { guideTarget, jobSize, landingTier, lockOption, TRUCK_CLEAR } from './engine'
import { CHASSIS_TOP, ROW_LABELS, tierLabel, TRUCK_X } from './geometry'
import type { LevelBest, Settlement } from './saves'
import { MEDAL_ORDER } from './scoring'
import { LEVELS } from './levels'
import { formatTime, S } from './strings'

export interface HudView {
  levelBadge: string
  levelName: string
  timer: string
  /** The medal to chase (`Target · Gold 0:04.5`) before the first box; after a box, its split. */
  medalTarget: string
  /** After a box: the split against the personal best's split for that box (`−0.9`, good when not slower). */
  splitDelta: { text: string; good: boolean } | null
  /** The run's clean streak and Perfect chain (the music builds on the streak). */
  cleanStreak: number
  perfectChain: number
  /** `Perfect ×3` from a chain of 2, else `Clean ×4` from a streak of 2, else null. */
  streakChip: string | null
  /** The wallet as the counter shows it: saved coins plus this run's net coins, never below zero. */
  coins: number
  coinsLabel: string
  /** The latest awards floating up from the box (`key` changes for each new one), shown for `FLOAT_S`. */
  awardFloat: { key: number; lines: string[]; negative: boolean; perfect: boolean; coins: number } | null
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

const HINTS: Record<number, string> = { 1: S.hintLevel1, 2: S.hintLevel2, 3: S.hintLevel3, 4: S.hintLevel4, 5: S.hintLevel5 }
/** The hot-box timer turns urgent below this (s). */
export const HOT_LOW_S = 6

/** The real labels of a cell in bay 14: row index (0..5) and tier index (0 is deck tier 82). */
export function cellLabel(row: number, tier: number): { row: string; tier: string } {
  return { row: ROW_LABELS[row]!, tier: tierLabel(tier) }
}
/** How long a reward float shows (s of sim time). */
export const FLOAT_S = 1.2

/** What the player has saved for this level, and the wallet before this run. */
export interface Progress {
  best: LevelBest | null
  coins: number
}
const NO_PROGRESS: Progress = { best: null, coins: 0 }

const medalWord = (m: Medal) => S.medalName[m]
/** A medal's target time (Bronze has none: it is any finish, so it reads as Silver's). */
const medalTime = (level: LevelData, m: Medal) => level.medals[m === 'bronze' ? 'silver' : m]

/** The medal to chase next: Gold on a first try, else the one above the best (Silver at least, Master at most). */
export function nextMedal(best: Medal | null): Medal {
  if (!best) return 'gold'
  return MEDAL_ORDER[Math.min(3, Math.max(1, MEDAL_ORDER.indexOf(best) + 1))]!
}

export function medalTargetText(level: LevelData, best: Medal | null): string {
  const m = nextMedal(best)
  return S.medalTarget(medalWord(m), formatTime(medalTime(level, m)))
}

/** The HUD split after box `n` (1-based) at `time`, against the personal best's split for that box. */
export function splitText(n: number, time: number, best: LevelBest | null): { text: string; delta: { text: string; good: boolean } | null } {
  const prev = best?.splits[n - 1]
  return {
    text: S.split(n, formatTime(time)),
    delta: prev === undefined ? null : { text: S.splitDelta(time - prev), good: time <= prev },
  }
}

export function streakChip(score: ScoreState): string | null {
  if (score.perfectChain >= 2) return S.chipPerfect(score.perfectChain)
  if (score.cleanStreak >= 2) return S.chipClean(score.cleanStreak)
  return null
}

function awardFloat(state: ShiftState): HudView['awardFloat'] {
  const sc = state.score
  if (sc.awardAt === null || state.time - sc.awardAt > FLOAT_S || !sc.lastAwards.length) return null
  const lines: string[] = []
  let total = 0
  let perfect = false
  for (const a of sc.lastAwards) {
    total += a.amount
    if (a.kind === 'perfect') {
      perfect = true
      lines.push(S.floatPerfect(Number(a.detail)))
    }
  }
  const claim = sc.lastAwards.find((a) => a.kind === 'claims')
  lines.push(claim ? `${S.floatCoins(claim.amount)} ${claim.amount <= -20 ? S.floatClaim.hard : S.floatClaim.contact}` : S.floatCoins(total))
  for (const a of sc.lastAwards) if (a.kind === 'bonus' && a.detail) lines.push(`${S.bonusName[a.detail]} ${S.floatCoins(a.amount)}`)
  return { key: sc.awardAt, lines, negative: total < 0, perfect, coins: total }
}

/** How long the swing hint shows (s of sim time). */
export const SWING_HINT_S = 2.8

export function targetCellLabel(state: ShiftState, level: LevelData): { row: string; tier: string } | null {
  const job = level.jobs[state.jobIndex]
  if (!job || job.from === 'deck') return null
  return { row: ROW_LABELS[job.target]!, tier: tierLabel(landingTier(state, job.target, jobSize(job), job.end ?? null)) }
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
  return { from: 'truck', to: cellLabel(job.target, landingTier(state, job.target, jobSize(job), job.end ?? null)) }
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

export function present(state: ShiftState, level: LevelData, progress: Progress = NO_PROGRESS): HudView {
  const option = lockOption(state, level)
  const job = level.jobs[state.jobIndex]
  let dropLabel: string | null = null
  const guide = state.load && job && !state.rest ? guideTarget(state, level) : null
  if (guide) dropLabel = `↓ ${Math.max(0, state.bottomY - guide.surface).toFixed(1)} m`
  const splits = state.score.splits
  const split = splits.length ? splitText(splits.length, splits[splits.length - 1]!, progress.best) : null
  const coins = Math.max(0, progress.coins + state.score.coins)
  return {
    levelBadge: `L${level.n}`,
    levelName: level.name,
    timer: formatTime(state.levelTime),
    medalTarget: split ? split.text : medalTargetText(level, progress.best?.medal ?? null),
    splitDelta: split?.delta ?? null,
    cleanStreak: state.score.cleanStreak,
    perfectChain: state.score.perfectChain,
    streakChip: streakChip(state.score),
    coins,
    coinsLabel: coins.toLocaleString('en-GB'),
    awardFloat: awardFloat(state),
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

/** The results screen. */
export interface ResultsView {
  heading: string
  medal: Medal
  medalName: string
  /** Stars on the medal: Bronze 1 to Master 4. */
  stars: number
  time: string
  delta: { text: string; slow: boolean }
  next: string
  stats: { label: string; value: string }[]
  breakdown: { label: string; amount: string }[]
  total: string
  /** The personal best for this level was set with steady hands on (shown as an Assisted tag). */
  assisted: boolean
}

const signed = (n: number) => `${n >= 0 ? '+' : '\u2212'}${Math.abs(n)}`

/** The results screen for a finished run: medal, time, PB delta, next medal target, stats and the coin breakdown
 * (rows that earned nothing are left out). `settlement` is null for a demo run, which saves and pays nothing. */
export function presentResults(
  result: LevelResult,
  score: ScoreState,
  settlement: Settlement | null,
  level: LevelData,
  demo = false,
): ResultsView {
  const prev = settlement?.previous ?? null
  const delta = settlement?.delta ?? null
  const rank = MEDAL_ORDER.indexOf(result.medal)
  const bestRank = Math.max(rank, prev ? MEDAL_ORDER.indexOf(prev.medal) : -1)
  const nm = MEDAL_ORDER[Math.min(3, bestRank + 1)]!
  const medalCoins = settlement?.medalCoins ?? 0
  const e = score.earned
  const rows: [string, number][] = [
    [S.earnMoves, e.moves],
    [S.earnStreak, e.streak],
    [S.earnPerfect, e.perfect],
    [S.earnBonus, e.bonus],
    [S.earnClaims, e.claims],
    [S.earnMedal(medalWord(result.medal)), medalCoins],
  ]
  return {
    heading: S.resultHeading(level.n, level.name, demo),
    medal: result.medal,
    medalName: medalWord(result.medal),
    stars: rank + 1,
    time: formatTime(result.time),
    delta:
      delta === null || !prev
        ? { text: S.resultFirstRun, slow: false }
        : delta < 0
          ? { text: S.resultNewBest(S.splitDelta(delta)), slow: false }
          : { text: S.resultSlower(formatTime(prev.time), `+${delta.toFixed(1)}`), slow: true },
    next: rank === 3 ? S.resultTop : S.resultNext(medalWord(nm), formatTime(medalTime(level, nm)), nm === 'gold' || nm === 'master'),
    stats: [
      { label: S.statBoxes, value: String(score.splits.length) },
      { label: S.statPerfects, value: String(result.perfects) },
      { label: S.statContacts, value: String(result.contacts) },
      { label: S.statBestStreak, value: `×${score.bestStreak}` },
    ],
    breakdown: rows.filter(([, n]) => n !== 0).map(([label, n]) => ({ label, amount: signed(n) })),
    total: signed(score.coins + medalCoins),
    assisted: settlement?.save.levels[String(result.level)]?.assisted ?? false,
  }
}
