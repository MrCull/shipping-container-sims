import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Shift } from '../types/engine'
import { createShift, STEP_S } from './engine'
import { ROW_X } from './geometry'
import { LEVELS } from './levels'
import { present } from './presentation'

const L1 = LEVELS[0]!

function run(shift: Shift, seconds: number, hoist = 0): void {
  shift.dispatch({ type: 'input', trolley: 0, hoist })
  for (let i = 0; i < Math.round(seconds / STEP_S); i++) shift.tick(STEP_S)
}
function lowerToRest(shift: Shift): void {
  shift.dispatch({ type: 'input', trolley: 0, hoist: -0.3 })
  for (let i = 0; i < 2400 && !shift.state.rest; i++) shift.tick(STEP_S)
  run(shift, 0.1)
}

describe('presentation', () => {
  it('hanging: lower onto the target cell, the hint, no Lock/Unlock button', () => {
    const shift = createShift(L1)
    const v = present(shift.state, L1)
    expect(v.objective).toBe('Lower onto Row 03 · Tier 82')
    expect(v.hint).toMatch(/lower the reefer/)
    expect(v.lockButton).toBeNull()
    expect(v.timer).toBe('0:00.0')
    expect(v.medalTarget).toBe('Target · Gold 0:04.5')
    expect(v.dropLabel).toBe('↓ 6.5 m')
    expect(v.levelBadge).toBe('L1')
  })

  it('seated in the target cell: Unlock shows; off the cell it does not', () => {
    const seated = createShift(L1)
    lowerToRest(seated)
    const v = present(seated.state, L1)
    expect(v.lockButton).toEqual({ action: 'unlock', label: 'Unlock' })
    expect(v.objective).toMatch(/Unlock to release/)
    expect(v.hint).toBeNull()

    const level = { ...L1, jobs: [{ ...L1.jobs[0]!, start: { x: ROW_X[4]! + 0.5, bottom: L1.jobs[0]!.start!.bottom } }] }
    const off = createShift(level)
    lowerToRest(off)
    expect(present(off.state, level).lockButton).toBeNull()
    expect(present(off.state, level).objective).toMatch(/Not seated/)
  })

  it('complete: objective, result medal and time, no button', () => {
    const shift = createShift(L1)
    lowerToRest(shift)
    shift.dispatch({ type: 'lock' })
    run(shift, 0.4)
    const v = present(shift.state, L1)
    expect(v.objective).toBe('Level complete')
    expect(v.lockButton).toBeNull()
    expect(v.result?.medalName).toMatch(/Bronze|Silver|Gold|Master/)
    expect(v.result?.time).toBe(v.timer)
  })
})

describe('presentation, level 2 handling', () => {
  const L2 = LEVELS[1]!

  it('shows the level 2 hint, the auto move label, pause, and offers no next level after the last', () => {
    const shift = createShift(L2)
    let v = present(shift.state, L2)
    expect(v.hint).toMatch(/Flick up/)
    expect(v.objective).toBe('Lower onto Row 04 · Tier 82')
    expect(present(shift.state, L1).hasNext).toBe(true)
    shift.dispatch({ type: 'auto', target: 'travel' })
    expect(present(shift.state, L2).autoLabel).toBe('Travel height')
    shift.dispatch({ type: 'pause', paused: true })
    v = present(shift.state, L2)
    expect(v.paused).toBe(true)
    expect(v.hasNext).toBe(LEVELS.length > 2)
  })

  it('shows the swing hint once, for a few seconds, when a long rope swings far', () => {
    const shift = createShift(L2)
    const swing = (secs: number, trolley: number) => {
      shift.dispatch({ type: 'input', trolley, hoist: 0 })
      for (let i = 0; i < Math.round(secs / STEP_S); i++) shift.tick(STEP_S)
    }
    expect(present(shift.state, L2).swingHint).toBeNull()
    swing(1.5, 1)
    swing(0.6, -1)
    expect(present(shift.state, L2).swingHint).toBe('Lift higher: a short rope swings less')
    swing(4, 0)
    expect(present(shift.state, L2).swingHint).toBeNull()
  })
})

describe('layer purity', () => {
  it('engine and presentation import no DOM, timers, Three.js or Date.now', () => {
    for (const f of ['engine.ts', 'presentation.ts', 'controls.ts', 'geometry.ts', 'levels.ts', 'strings.ts']) {
      const src = readFileSync(new URL(`./${f}`, import.meta.url), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '')
      expect(src, f).not.toMatch(/from 'three'|Date\.now|performance\.now|setTimeout|setInterval|requestAnimationFrame|\bwindow\.|\bdocument\./)
    }
  })
})
