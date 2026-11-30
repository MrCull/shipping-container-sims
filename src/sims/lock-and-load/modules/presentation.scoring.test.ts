import { describe, expect, it } from 'vitest'
import type { LevelResult, ScoreState } from '../types/engine'
import { createShift, STEP_S } from './engine'
import { LEVELS } from './levels'
import { medalTargetText, present, presentResults, splitText, streakChip } from './presentation'
import { emptySave, settleLevel, type LevelBest } from './saves'
import { createScore } from './scoring'

const L1 = LEVELS[0]!
const best: LevelBest = { time: 4.0, medal: 'silver', splits: [4.0], profileVersion: 1, upgrades: [], assisted: false }
const run = { splits: [] as number[], profileVersion: 1, upgrades: [] as string[] }

describe('scoring HUD (LL7)', () => {
  it('medal target before the first box: Gold first, then the medal above the best', () => {
    expect(medalTargetText(L1, null)).toBe('Target · Gold 0:04.5')
    expect(medalTargetText(L1, 'bronze')).toBe('Target · Silver 0:06.5')
    expect(medalTargetText(L1, 'silver')).toBe('Target · Gold 0:04.5')
    expect(medalTargetText(L1, 'master')).toBe('Target · Master 0:03.5')
    expect(present(createShift(L1).state, L1, { best, coins: 0 }).medalTarget).toBe('Target · Gold 0:04.5')
  })

  it('split after a box against the best split for that box', () => {
    expect(splitText(1, 3.1, best)).toEqual({ text: 'Box 1 · 0:03.1', delta: { text: '−0.9', good: true } })
    expect(splitText(1, 5.2, best).delta).toEqual({ text: '+1.2', good: false })
    expect(splitText(2, 9, best).delta).toBeNull()
  })

  it('shows the split, the streak numbers, the counter and the reward float after a Perfect landing', () => {
    const shift = createShift(L1)
    shift.dispatch({ type: 'input', trolley: 0, hoist: -0.12 })
    for (let i = 0; i < 2400 && !shift.state.rest; i++) shift.tick(STEP_S)
    shift.dispatch({ type: 'input', trolley: 0, hoist: 0 })
    for (let i = 0; i < 12; i++) shift.tick(STEP_S)
    shift.dispatch({ type: 'lock' })
    for (let i = 0; i < 60; i++) shift.tick(STEP_S)
    const v = present(shift.state, L1, { best, coins: 1000 })
    expect(v.medalTarget).toMatch(/^Box 1 · 0:\d\d\.\d$/)
    expect(v.splitDelta).not.toBeNull()
    expect(v.cleanStreak).toBe(1)
    expect(v.perfectChain).toBe(1)
    expect(v.streakChip).toBeNull()
    expect(v.coins).toBe(1000 + 77)
    expect(v.coinsLabel).toBe('1,077')
    expect(v.awardFloat?.lines).toEqual(['PERFECT', '+77', 'Soft reefer landing +50'])
    expect(v.awardFloat?.perfect).toBe(true)
  })

  it('streak chip: the Perfect chain over the clean streak, from 2', () => {
    const sc = createScore()
    expect(streakChip({ ...sc, cleanStreak: 1 })).toBeNull()
    expect(streakChip({ ...sc, cleanStreak: 3 })).toBe('Clean ×3')
    expect(streakChip({ ...sc, cleanStreak: 3, perfectChain: 2 })).toBe('Perfect ×2')
  })

  it('a claim floats as a negative line', () => {
    const shift = createShift(L1)
    const st = shift.state
    st.score.lastAwards = [{ kind: 'claims', amount: -20 }]
    st.score.awardAt = st.time
    expect(present(st, L1).awardFloat).toMatchObject({ lines: ['−20 damage'], negative: true })
  })
})

describe('results screen (LL7)', () => {
  const score: ScoreState = {
    ...createScore(),
    earned: { moves: 30, streak: 12, perfect: 0, bonus: 50, claims: 0 },
    coins: 92,
    bestStreak: 3,
    splits: [1, 2, 3],
  }
  const result: LevelResult = { level: 1, time: 4.2, medal: 'gold', contacts: 0, hardImpacts: 0, perfects: 1 }

  it('first run: medal, time, next target, stats and the coin breakdown with the first-medal coins', () => {
    const v = presentResults(result, score, settleLevel(emptySave(), result, run), L1)
    expect(v).toMatchObject({
      heading: 'Level 1 · First Touch',
      medalName: 'Gold',
      stars: 3,
      time: '0:04.2',
      delta: { text: 'First run', slow: false },
      next: 'Next: Master 0:03.5, no contact',
      total: '+212',
    })
    expect(v.stats).toEqual([
      { label: 'Boxes', value: '3' },
      { label: 'Perfect', value: '1' },
      { label: 'Contacts', value: '0' },
      { label: 'Best streak', value: '×3' },
    ])
    expect(v.breakdown).toEqual([
      { label: 'Moves', amount: '+30' },
      { label: 'Clean streak', amount: '+12' },
      { label: 'Box bonuses', amount: '+50' },
      { label: 'First Gold', amount: '+120' },
    ])
  })

  it('PB delta slower and faster, and the top medal line', () => {
    const saved = settleLevel(emptySave(), { ...result, time: 4.0, medal: 'master' }, run).save
    const slower = presentResults(result, score, settleLevel(saved, result, run), L1)
    expect(slower.delta).toEqual({ text: 'PB 0:04.0 · +0.2 s', slow: true })
    expect(slower.next).toBe('Next: Master 0:03.5, no contact')
    const top = { ...result, medal: 'master' as const }
    expect(presentResults(top, score, settleLevel(saved, top, run), L1).next).toBe('Master. That is as good as it gets.')
    const fast = { ...result, time: 3.6 }
    expect(presentResults(fast, score, settleLevel(saved, fast, run), L1).delta).toEqual({
      text: 'New PB · −0.4 s',
      slow: false,
    })
  })

  it('a demo run pays no medal coins and lists claims as negative', () => {
    const claims: ScoreState = { ...score, coins: -25, earned: { moves: 0, streak: 0, perfect: 0, bonus: 0, claims: -25 } }
    const v = presentResults({ ...result, medal: 'silver' }, claims, null, L1, true)
    expect(v.heading).toBe('Expert demo · Level 1 · First Touch')
    expect(v.breakdown).toEqual([{ label: 'Claims', amount: '−25' }])
    expect(v.total).toBe('−25')
    expect(v.next).toBe('Next: Gold 0:04.5, no contact')
  })
})
