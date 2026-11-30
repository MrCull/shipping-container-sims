/**
 * Lock & Load scoring (LL7): a pure fold over the engine's events. The engine applies `scoreEvent` to `state.score`
 * as it emits each event, so the score is part of the engine state and replays with it. Coins earned in a run are
 * here; the wallet, personal bests and first-medal payouts are in `saves.ts`.
 */
import type { Medal, ScoreState, ShiftEvent } from '../types/engine'

export const COIN_MOVE = 10
/** Times the clean streak, per clean move. */
export const COIN_STREAK = 2
/** Times the Perfect chain, per Perfect. */
export const COIN_PERFECT = 15
export const COIN_REEFER_SOFT = 50
export const COIN_HAZARD_CLEAN = 50
export const COIN_HOT_ON_TIME = 80
export const CLAIM_CONTACT = -5
export const CLAIM_DRAG = -5
export const CLAIM_HARD = -20
/** A reefer landing slower than this (m/s), with no contact in the move, is soft. */
export const REEFER_SOFT_SPEED = 0.55
/** What each medal is worth the first time it is won; improving a medal pays the difference. */
export const MEDAL_COINS: Record<Medal, number> = { bronze: 20, silver: 50, gold: 120, master: 250 }
export const MEDAL_ORDER: readonly Medal[] = ['bronze', 'silver', 'gold', 'master']

/** One coin award, for the HUD's flying rewards and the results breakdown. */
export interface Award {
  kind: keyof ScoreState['earned']
  amount: number
  /** A Perfect's chain, or the bonus box kind. */
  detail?: string
}

export function createScore(): ScoreState {
  return {
    coins: 0,
    earned: { moves: 0, streak: 0, perfect: 0, bonus: 0, claims: 0 },
    cleanStreak: 0,
    bestStreak: 0,
    perfectChain: 0,
    splits: [],
    lastAwards: [],
    awardAt: null,
    lastLandingSpeed: null,
  }
}

function award(score: ScoreState, a: Award, out: Award[]): void {
  score.earned[a.kind] += a.amount
  score.coins += a.amount
  out.push(a)
}

function breakStreak(score: ScoreState): void {
  score.cleanStreak = 0
  score.perfectChain = 0
}

/**
 * Applies one engine event to the score in place and returns the awards it paid. `levelTime` is the level timer
 * when the event fired (a move's split).
 */
export function scoreEvent(score: ScoreState, e: ShiftEvent, levelTime: number): Award[] {
  const out: Award[] = []
  switch (e.type) {
    case 'lock':
      score.lastLandingSpeed = null
      break
    case 'landed':
      score.lastLandingSpeed = e.speed
      break
    case 'contact':
      award(score, { kind: 'claims', amount: CLAIM_CONTACT }, out)
      breakStreak(score)
      break
    case 'drag':
      award(score, { kind: 'claims', amount: CLAIM_DRAG }, out)
      breakStreak(score)
      break
    case 'hardImpact':
      award(score, { kind: 'claims', amount: CLAIM_HARD }, out)
      breakStreak(score)
      break
    case 'perfect':
      score.perfectChain = e.chain
      award(score, { kind: 'perfect', amount: COIN_PERFECT * e.chain, detail: String(e.chain) }, out)
      break
    case 'moveComplete': {
      award(score, { kind: 'moves', amount: COIN_MOVE }, out)
      if (e.clean) {
        score.cleanStreak++
        score.bestStreak = Math.max(score.bestStreak, score.cleanStreak)
        award(score, { kind: 'streak', amount: COIN_STREAK * score.cleanStreak }, out)
      } else score.cleanStreak = 0
      if (!e.perfect) score.perfectChain = 0
      const soft = score.lastLandingSpeed !== null && score.lastLandingSpeed < REEFER_SOFT_SPEED
      if (e.kind === 'reefer' && e.clean && soft) award(score, { kind: 'bonus', amount: COIN_REEFER_SOFT, detail: 'reefer' }, out)
      if (e.kind === 'hazard' && e.clean) award(score, { kind: 'bonus', amount: COIN_HAZARD_CLEAN, detail: 'hazard' }, out)
      if (e.kind === 'hot' && e.hotOnTime) award(score, { kind: 'bonus', amount: COIN_HOT_ON_TIME, detail: 'hot' }, out)
      score.splits.push(levelTime)
      score.lastLandingSpeed = null
      break
    }
    default:
      break
  }
  if (out.length) {
    // A Perfect's awards are followed in the same step by its move's: keep them together.
    score.lastAwards = score.awardAt === e.t ? [...score.lastAwards, ...out] : out
    score.awardAt = e.t
  }
  return out
}

/** Coins for winning `medal` when the best so far is `previous`: the first time pays its worth, an improvement pays
 * the difference, the same or a lower medal pays nothing. */
export function medalPayout(previous: Medal | null, medal: Medal): number {
  const before = previous ? MEDAL_COINS[previous] : 0
  return Math.max(0, MEDAL_COINS[medal] - before)
}

/** The better of two medals (null counts as none). */
export function bestMedal(a: Medal | null, b: Medal | null): Medal | null {
  if (!a) return b
  if (!b) return a
  return MEDAL_ORDER.indexOf(a) >= MEDAL_ORDER.indexOf(b) ? a : b
}
