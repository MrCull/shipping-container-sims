/**
 * Yardshift screen content (#386): intro, result, fail, level picker rows and the undo button.
 */
import { describe, expect, it } from 'vitest'
import { createShift, MAX_STEP_MS } from './engine'
import { LEVELS, TUTORIAL, truckSecondsFrom } from './levels'
import { emptyProgress, recordCompletion } from './progress'
import {
  entryPlan,
  failView,
  introView,
  isNewBest,
  opensIntro,
  pickerRows,
  READY_MS,
  readyLabel,
  resultReveal,
  resultView,
  REVEAL_MS,
  STAR_FIRST_MS,
  STAR_GAP_MS,
  undoView,
} from './screens'
import type { LevelDef } from '../types/engine'

const open: LevelDef = {
  ...TUTORIAL,
  stacks: [[1], [2], []],
  count: 2,
  capacity: 3,
  maxRehandles: 2,
  shiftSeconds: 30,
  truckSeconds: truckSecondsFrom(10),
  arrivals: [],
  bonusIds: [],
  bonusWindowSeconds: 0,
}

describe('screens', () => {
  it('intro names level, objective, target, max, shift and tip', () => {
    expect(introView(TUTORIAL, 1)).toEqual({
      title: '1. ' + TUTORIAL.name,
      objective: `Load ${TUTORIAL.count} containers in order.`,
      target: `★★★ 1 rehandle · Max ${TUTORIAL.maxRehandles}`,
      shift: `${TUTORIAL.shiftSeconds}s shift`,
      tip: TUTORIAL.tip,
    })
  })

  it('result shows actual and minimum rehandles, score, best combo, bonuses and time earned', () => {
    const shift = createShift(open)
    shift.dispatch({ type: 'rehandle', from: 1, to: 2 })
    shift.dispatch({ type: 'collect' })
    shift.dispatch({ type: 'collect' })
    const r = resultView(shift.state, 0, LEVELS.length)
    expect(r.stars).toBe(2)
    expect(r.verdict).toBe('Shift complete')
    expect(r.rehandles).toBe('1 rehandle · minimum 0')
    expect(r.score).toBe(`${shift.state.score} points`)
    expect(r.combo).toBe('Best combo ×2')
    expect(r.bonuses).toBe('0 star bonuses collected')
    expect(r.timeEarned).toBe('+1.5s shift time earned') // 0.35 + 0.35 + 0.8 combo
    expect(r.hasNext).toBe(true)
    expect(resultView({ ...shift.state, level: LEVELS.at(-1)! }, 0, LEVELS.length).hasNext).toBe(false)
  })

  it('fail screen gives a clear reason for a timeout', () => {
    const shift = createShift({ ...open, shiftSeconds: 1 })
    for (let t = 0; t < 2000; t += MAX_STEP_MS) shift.tick(MAX_STEP_MS)
    expect(failView(shift.state)).toEqual({
      title: 'Time’s up',
      reason: 'Shift time ran down before the yard was clear.',
      left: '2 containers left · 0 points',
      canUndo: false,
    })
  })

  it('fail screen offers undo after a blocked yard', () => {
    const shift = createShift({ ...open, stacks: [[1, 3], [2], []], count: 3, capacity: 2, maxRehandles: 1 })
    shift.dispatch({ type: 'rehandle', from: 1, to: 2 })
    const f = failView(shift.state)
    expect(f.title).toBe('Yard blocked')
    expect(f.canUndo).toBe(true)
  })

  it('picker rows show best stars, best score and locks', () => {
    const p = recordCompletion(emptyProgress(), 1, 2, 480, LEVELS.length)
    const rows = pickerRows(LEVELS, p, false)
    expect(rows[0]).toMatchObject({ number: 1, locked: false, stars: '★★☆', best: 'Best 480' })
    expect(rows[1]).toMatchObject({ locked: false, stars: '', best: 'Not played' })
    expect(rows[2]).toMatchObject({ locked: true, best: 'Locked' })
    expect(pickerRows(LEVELS, p, true).every((r) => !r.locked)).toBe(true)
  })

  it('undo button shows why it is disabled', () => {
    const shift = createShift(open)
    expect(undoView(shift.state)).toEqual({ enabled: false, label: 'Undo (1)', reason: 'Nothing to undo yet.' })
    shift.dispatch({ type: 'collect' })
    expect(undoView(shift.state).enabled).toBe(true)
    expect(undoView({ ...shift.state, shiftMs: 3000 }).reason).toBe('Undo needs more than 3s of shift.')
    shift.dispatch({ type: 'undo' })
    expect(undoView(shift.state)).toMatchObject({ enabled: false, label: 'Undo (0)', reason: 'Undo already used this shift.' })
  })
})

describe('entry flow (owner round 6)', () => {
  const unlockedTo = (n: number) => ({ ...emptyProgress(), unlocked: n })

  it('only level 1 unlocked: straight to the level 1 intro, no choice', () => {
    expect(entryPlan(emptyProgress(), LEVELS, false)).toEqual({ level: 1, choice: null })
  })

  it('highest unlocked N above 1: a choice between continuing at N and starting from level 1, with level N under it', () => {
    expect(entryPlan(unlockedTo(4), LEVELS, false)).toEqual({
      level: 4,
      choice: {
        title: 'Welcome back',
        detail: `Your furthest shift: 4. ${LEVELS[3]!.name}`,
        continueLevel: 4,
        continueLabel: 'Continue at level 4',
        restartLabel: 'Start from level 1',
      },
    })
  })

  it('progress beyond the last level offers the last level', () => {
    expect(entryPlan(unlockedTo(99), LEVELS, false).choice?.continueLevel).toBe(LEVELS.length)
  })

  it('?unlock=all: no choice, level 1', () => {
    expect(entryPlan(unlockedTo(4), LEVELS, true)).toEqual({ level: 1, choice: null })
  })
})

describe('one screen between shifts (owner round 8)', () => {
  it('only the first level of a visit and a level picked from the picker open the intro', () => {
    expect(opensIntro('entry')).toBe(true)
    expect(opensIntro('picker')).toBe(true)
    expect(opensIntro('next')).toBe(false)
    expect(opensIntro('retry')).toBe(false)
  })

  it('the result folds in the next level: its name, three-star target and tip', () => {
    const shift = createShift(LEVELS[0]!)
    const r = resultView(shift.state, 1, LEVELS.length, { level: LEVELS[1]!, minRehandles: 3 })
    expect(r.next).toEqual({ title: `Next: 2. ${LEVELS[1]!.name}`, target: '★★★ 3 rehandles · Max 7', tip: LEVELS[1]!.tip })
    expect(resultView(shift.state, 1, LEVELS.length).next).toBeNull()
  })

  it('NEW BEST only when a level played before beats its best score or stars', () => {
    expect(isNewBest(undefined, 3, 500)).toBe(false)
    expect(isNewBest({ stars: 2, score: 600 }, 3, 500)).toBe(true)
    expect(isNewBest({ stars: 3, score: 400 }, 2, 500)).toBe(true)
    expect(isNewBest({ stars: 3, score: 500 }, 3, 500)).toBe(false)
    expect(resultView(createShift(LEVELS[0]!).state, 1, LEVELS.length, null, true).newBest).toBe(true)
  })

  it('the ready cue counts 3, 2, 1, Go inside READY_MS (at most 1 s)', () => {
    expect(READY_MS).toBeLessThanOrEqual(1000)
    expect(readyLabel(READY_MS)).toBe('3')
    expect(readyLabel(READY_MS * 0.6)).toBe('2')
    expect(readyLabel(READY_MS * 0.4)).toBe('1')
    expect(readyLabel(READY_MS * 0.1)).toBe('Go')
    expect(readyLabel(0)).toBe('')
  })

  it('the result reveal pops stars one by one and counts the score up, then holds the final state', () => {
    expect(resultReveal(0, 3, 900)).toEqual({ stars: 0, score: 0, done: false })
    const mid = resultReveal(STAR_FIRST_MS + STAR_GAP_MS + 1, 3, 900)
    expect(mid.stars).toBe(2)
    expect(mid.score).toBeGreaterThan(0)
    expect(mid.score).toBeLessThan(900)
    expect(resultReveal(REVEAL_MS, 3, 900)).toEqual({ stars: 3, score: 900, done: true })
    expect(resultReveal(REVEAL_MS, 1, 120)).toEqual({ stars: 1, score: 120, done: true })
    // Skipped (a tap) or reduced motion: the final state at once.
    expect(resultReveal(Infinity, 2, 300)).toEqual({ stars: 2, score: 300, done: true })
  })
})
