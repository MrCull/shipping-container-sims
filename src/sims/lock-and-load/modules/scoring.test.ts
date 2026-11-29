import { describe, expect, it } from 'vitest'
import type { BoxKind, LevelData, Shift, ShiftEvent } from '../types/engine'
import { createShift, medalFor, STEP_S } from './engine'
import { DECK_Y, ROW_X } from './geometry'
import { LEVELS } from './levels'
import { bestMedal, createScore, medalPayout, scoreEvent } from './scoring'

const move = (kind: BoxKind, clean: boolean, perfect = false, hotOnTime?: boolean): ShiftEvent => ({
  type: 'moveComplete',
  t: 1,
  move: 1,
  clean,
  perfect,
  kind,
  ...(hotOnTime === undefined ? {} : { hotOnTime }),
})

/** Folds events in order and returns the score. */
function fold(events: ShiftEvent[]) {
  const s = createScore()
  events.forEach((e, i) => scoreEvent(s, { ...e, t: i }, i))
  return s
}

describe('coins (spec #402 scoring)', () => {
  it('pays 10 a move and 2 x the clean streak for each clean move', () => {
    const s = fold([move('std', true), move('std', true), move('std', true)])
    expect(s.earned.moves).toBe(30)
    expect(s.earned.streak).toBe(2 + 4 + 6)
    expect(s.cleanStreak).toBe(3)
    expect(s.coins).toBe(42)
  })

  it('breaks the clean streak on a contact, a drag or a hard impact, and charges each claim', () => {
    const s = fold([
      move('std', true),
      move('std', true),
      { type: 'contact', t: 0, speed: 1 },
      move('std', false),
      { type: 'drag', t: 0 },
      { type: 'hardImpact', t: 0, speed: 3 },
    ])
    expect(s.cleanStreak).toBe(0)
    expect(s.bestStreak).toBe(2)
    expect(s.earned.claims).toBe(-5 - 5 - 20)
    expect(s.earned.streak).toBe(2 + 4)
  })

  it('pays 15 x the Perfect chain; the chain grows with Perfects and breaks on a contact or a plain move', () => {
    const s = fold([
      { type: 'perfect', t: 0, chain: 1 },
      move('std', true, true),
      { type: 'perfect', t: 0, chain: 2 },
      move('std', true, true),
    ])
    expect(s.perfectChain).toBe(2)
    expect(s.earned.perfect).toBe(15 + 30)
    scoreEvent(s, { type: 'contact', t: 9, speed: 1 }, 9)
    expect(s.perfectChain).toBe(0)
    const p = fold([{ type: 'perfect', t: 0, chain: 1 }, move('std', true, true), move('std', true)])
    expect(p.perfectChain).toBe(0)
  })

  it('pays a soft clean reefer landing (below 0.55 m/s) 50, and nothing when hard or with contact', () => {
    const soft = fold([{ type: 'landed', t: 0, speed: 0.5, offset: 0, seated: true }, move('reefer', true)])
    expect(soft.earned.bonus).toBe(50)
    const firm = fold([{ type: 'landed', t: 0, speed: 0.6, offset: 0, seated: true }, move('reefer', true)])
    expect(firm.earned.bonus).toBe(0)
    const bumped = fold([{ type: 'landed', t: 0, speed: 0.3, offset: 0, seated: true }, move('reefer', false)])
    expect(bumped.earned.bonus).toBe(0)
  })

  it('pays a hazardous box with no contact 50, and a hot box in time 80', () => {
    expect(fold([move('hazard', true)]).earned.bonus).toBe(50)
    expect(fold([move('hazard', false)]).earned.bonus).toBe(0)
    expect(fold([move('hot', true, false, true)]).earned.bonus).toBe(80)
    expect(fold([move('hot', true, false, false)]).earned.bonus).toBe(0)
  })

  it('records a split at the level time of each move and groups a step\'s awards', () => {
    const s = createScore()
    scoreEvent(s, { type: 'perfect', t: 1, chain: 1 }, 1.5)
    scoreEvent(s, move('std', true, true), 1.5)
    expect(s.splits).toEqual([1.5])
    expect(s.lastAwards.map((a) => a.kind)).toEqual(['perfect', 'moves', 'streak'])
    scoreEvent(s, { ...move('std', true), t: 2 }, 3.25)
    expect(s.lastAwards.map((a) => a.kind)).toEqual(['moves', 'streak'])
    expect(s.splits).toEqual([1.5, 3.25])
  })
})

describe('medals', () => {
  const m = { master: 10, gold: 20, silver: 30 }
  it('needs no contact for Gold and Master and caps a hard impact at Bronze', () => {
    expect(medalFor(5, 0, 0, m)).toBe('master')
    expect(medalFor(5, 1, 0, m)).toBe('silver')
    expect(medalFor(15, 0, 0, m)).toBe('gold')
    expect(medalFor(5, 1, 1, m)).toBe('bronze')
    expect(medalFor(31, 0, 0, m)).toBe('bronze')
  })

  it('pays a first medal its worth and an improvement only the difference', () => {
    expect(medalPayout(null, 'bronze')).toBe(20)
    expect(medalPayout(null, 'gold')).toBe(120)
    expect(medalPayout('bronze', 'gold')).toBe(100)
    expect(medalPayout('gold', 'master')).toBe(130)
    expect(medalPayout('gold', 'gold')).toBe(0)
    expect(medalPayout('master', 'silver')).toBe(0)
    expect(bestMedal('gold', 'silver')).toBe('gold')
    expect(bestMedal(null, 'silver')).toBe('silver')
  })
})

describe('score through the engine', () => {
  function lowerAndUnlock(level: LevelData): Shift {
    const shift = createShift(level)
    shift.dispatch({ type: 'input', trolley: 0, hoist: -0.12 })
    for (let i = 0; i < 2400 && !shift.state.rest; i++) shift.tick(STEP_S)
    shift.dispatch({ type: 'input', trolley: 0, hoist: 0 })
    for (let i = 0; i < 12; i++) shift.tick(STEP_S)
    shift.dispatch({ type: 'lock' })
    for (let i = 0; i < 60; i++) shift.tick(STEP_S)
    return shift
  }

  it('scores a soft, centred reefer landing on level 1 as a Perfect, a clean move and a soft reefer', () => {
    const shift = lowerAndUnlock(LEVELS[0]!)
    const s = shift.state.score
    expect(shift.state.done).toBe(true)
    expect(s.earned).toEqual({ moves: 10, streak: 2, perfect: 15, bonus: 50, claims: 0 })
    expect(s.cleanStreak).toBe(1)
    expect(s.perfectChain).toBe(1)
    expect(s.splits).toEqual([shift.state.result!.time])
  })

  it('charges a claim and breaks the streak when the box lands off its cell', () => {
    const l1 = LEVELS[0]!
    const off: LevelData = {
      ...l1,
      jobs: [{ from: 'attached', kind: 'reefer', target: 4, start: { x: ROW_X[4]! + 0.6, bottom: DECK_Y + 6.5 } }],
    }
    const shift = createShift(off)
    shift.dispatch({ type: 'input', trolley: 0, hoist: -1 })
    for (let i = 0; i < 2400 && !shift.state.rest; i++) shift.tick(STEP_S)
    expect(shift.state.contacts).toBeGreaterThan(0)
    expect(shift.state.score.earned.claims).toBeLessThan(0)
    expect(shift.state.score.cleanStreak).toBe(0)
  })
})
