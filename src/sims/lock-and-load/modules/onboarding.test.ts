import { describe, expect, it } from 'vitest'
import type { Shift } from '../types/engine'
import { createShift, LOCK_TIME, STEP_S } from './engine'
import { LEVELS } from './levels'
import { learn, thumbHint, type Control } from './onboarding'

function run(shift: Shift, seconds: number, trolley = 0, hoist = 0): void {
  shift.dispatch({ type: 'input', trolley, hoist })
  for (let i = 0; i < Math.round(seconds / STEP_S); i++) shift.tick(STEP_S)
}

describe('thumb hints', () => {
  it('level 1 shows the hoist hint until the hoist is used, then the Unlock hint once seated, gone once unlocked', () => {
    const L1 = LEVELS[0]!
    const shift = createShift(L1)
    let learned: ReadonlySet<Control> = new Set()
    expect(thumbHint(L1, shift.state, learned)).toMatchObject({ control: 'hoist', gesture: 'down' })
    run(shift, 0.1, 0, -0.5)
    learned = learn(learned, shift.state)
    // Unlock's hint waits for the Unlock button.
    expect(thumbHint(L1, shift.state, learned)).toBeNull()
    shift.dispatch({ type: 'input', trolley: 0, hoist: -0.12 })
    for (let i = 0; i < 4800 && !shift.state.rest; i++) shift.tick(STEP_S)
    run(shift, 0.1)
    expect(thumbHint(L1, shift.state, learned)).toMatchObject({ control: 'unlock', gesture: 'tap' })
    expect(shift.dispatch({ type: 'lock' }).ok).toBe(true)
    learned = learn(learned, shift.state)
    expect(learned.has('unlock')).toBe(true)
    run(shift, LOCK_TIME + 0.05)
    expect(thumbHint(L1, shift.state, learned)).toBeNull()
  })

  it('level 2 shows the trolley hint, then the travel flick, each gone once done', () => {
    const shift = createShift(LEVELS[1]!)
    let learned: ReadonlySet<Control> = new Set()
    expect(thumbHint(LEVELS[1]!, shift.state, learned)?.control).toBe('trolley')
    run(shift, 0.1, 0.5, 0)
    learned = learn(learned, shift.state)
    expect(thumbHint(LEVELS[1]!, shift.state, learned)).toMatchObject({ control: 'flick', gesture: 'flick' })
    // Lowering is not the flick.
    run(shift, 0.1, 0, -0.5)
    learned = learn(learned, shift.state)
    expect(thumbHint(LEVELS[1]!, shift.state, learned)?.control).toBe('flick')
    run(shift, 0.05)
    shift.dispatch({ type: 'auto', target: 'travel' })
    learned = learn(learned, shift.state)
    expect(thumbHint(LEVELS[1]!, shift.state, learned)).toBeNull()
  })

  it('level 3 shows the Lock hint only while Lock can be pressed, and clears once locked', () => {
    const L3 = LEVELS[2]!
    const shift = createShift(L3)
    let learned: ReadonlySet<Control> = new Set()
    expect(thumbHint(L3, shift.state, learned)).toBeNull()
    shift.dispatch({ type: 'input', trolley: 0, hoist: -0.3 })
    for (let i = 0; i < 2400 && !shift.state.rest; i++) shift.tick(STEP_S)
    run(shift, 0.1)
    expect(thumbHint(L3, shift.state, learned)).toMatchObject({ control: 'lock', gesture: 'tap' })
    expect(shift.dispatch({ type: 'lock' }).ok).toBe(true)
    learned = learn(learned, shift.state)
    run(shift, LOCK_TIME + 0.05)
    expect(thumbHint(L3, shift.state, learned)).toBeNull()
  })

  it('level 4 introduces nothing new; no hint shows while paused', () => {
    expect(thumbHint(LEVELS[3]!, createShift(LEVELS[3]!).state, new Set())).toBeNull()
    const shift = createShift(LEVELS[0]!)
    shift.dispatch({ type: 'pause', paused: true })
    expect(thumbHint(LEVELS[0]!, shift.state, new Set())).toBeNull()
  })

  it('learn returns the same set when nothing new was done', () => {
    const shift = createShift(LEVELS[0]!)
    const learned = new Set<Control>()
    expect(learn(learned, shift.state)).toBe(learned)
  })
})
