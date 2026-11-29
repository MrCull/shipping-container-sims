import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Shift } from '../types/engine'
import { createShift, STEP_S } from './engine'
import { CHASSIS_TOP, DECK_Y, ROW_LABELS, ROW_X, TRUCK_X } from './geometry'
import { LEVELS } from './levels'
import { cellLabel, moveCells, present } from './presentation'
import { flyTo } from './testPilot'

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

describe('presentation, level 3 pick-up cycle', () => {
  const L3 = LEVELS[2]!
  const tick = (shift: Shift, seconds: number, trolley = 0, hoist = 0) => {
    shift.dispatch({ type: 'input', trolley, hoist })
    for (let i = 0; i < Math.round(seconds / STEP_S); i++) shift.tick(STEP_S)
  }

  it('labels every cell of bay 14 with its real row and tier', () => {
    expect([0, 1, 2, 3, 4, 5].map((r) => cellLabel(r, 0).row)).toEqual(['06', '04', '02', '01', '03', '05'])
    expect([0, 1, 2, 3, 4, 5].map((t) => cellLabel(0, t).tier)).toEqual(['82', '84', '86', '88', '90', '92'])
    for (let r = 0; r < 6; r++)
      for (let t = 0; t < 6; t++) expect(cellLabel(r, t)).toEqual({ row: ROW_LABELS[r], tier: String(82 + 2 * t) })
  })

  it('objectives for pick-up, lock, lift clear, land and unlock; Lock/Unlock only when legal', () => {
    const shift = createShift(L3)
    let v = present(shift.state, L3)
    expect(v.hint).toMatch(/box on the truck/)
    expect(v.objective).toBe('Lower the spreader onto the box')
    expect(v.lockButton).toBeNull()
    lowerToRest(shift)
    v = present(shift.state, L3)
    expect(v.objective).toBe('Seated: lock on')
    expect(v.lockButton).toEqual({ action: 'lock', label: 'Lock' })
    shift.dispatch({ type: 'lock' })
    expect(present(shift.state, L3).objective).toBe('Locking')
    expect(present(shift.state, L3).lockButton).toBeNull()
    tick(shift, 0.4)
    v = present(shift.state, L3)
    expect(v.objective).toBe('Lift clear')
    expect(v.lockButton).toBeNull()
    tick(shift, 1.2, 0, 1)
    expect(present(shift.state, L3).objective).toBe('Lower onto Row 05 · Tier 82')
    expect(present(shift.state, L3).hotTimer).toBeNull()
  })

  it('tells the player the next truck is coming while the lane is empty', () => {
    const attached = { from: 'attached' as const, kind: 'std' as const, target: 5, start: { x: ROW_X[5]!, bottom: DECK_Y + 1 } }
    const level = { ...L3, jobs: [attached, L3.jobs[1]!] }
    const shift = createShift(level)
    lowerToRest(shift)
    expect(present(shift.state, level).objective).toBe('Seated. Unlock to release the box')
    shift.dispatch({ type: 'lock' })
    tick(shift, 0.4)
    expect(shift.state.truck.phase).toBe('arrive')
    expect(present(shift.state, level).objective).toBe('Next truck on its way · move back over the lane')
  })

  it('shows the hot-box timer above a carried hot box, urgent when low, missed at zero', () => {
    const level = { ...L3, jobs: [L3.jobs[1]!] }
    const shift = createShift(level)
    lowerToRest(shift)
    shift.dispatch({ type: 'lock' })
    tick(shift, 0.4)
    expect(present(shift.state, level).hotTimer).toEqual({ label: 'Hot box · 21.9 s', low: false })
    tick(shift, 17)
    expect(present(shift.state, level).hotTimer).toEqual({ label: 'Hot box · 4.9 s', low: true })
    tick(shift, 6)
    expect(present(shift.state, level).hotTimer).toEqual({ label: 'Hot bonus missed', low: true })
  })
})

describe('presentation, level 4 discharge', () => {
  const L4 = LEVELS[3]!
  const tick = (shift: Shift, seconds: number, trolley = 0, hoist = 0) => {
    shift.dispatch({ type: 'input', trolley, hoist })
    for (let i = 0; i < Math.round(seconds / STEP_S); i++) shift.tick(STEP_S)
  }
  it('bay-plan cells: from the deck cell to the truck, the next box from the next cell; loading the other way', () => {
    const shift = createShift(L4)
    expect(moveCells(shift.state, L4)).toEqual({ from: { row: '02', tier: '84' }, to: 'truck' })
    lowerToRest(shift)
    shift.dispatch({ type: 'lock' })
    tick(shift, 0.4)
    expect(moveCells(shift.state, L4)).toEqual({ from: { row: '02', tier: '84' }, to: 'truck' })
    const after = createShift({ ...L4, jobs: [L4.jobs[1]!], bay: [1, 1, 1, 2, 1, 1] })
    expect(moveCells(after.state, { ...L4, jobs: [L4.jobs[1]!] })).toEqual({ from: { row: '01', tier: '84' }, to: 'truck' })
    const L3 = LEVELS[2]!
    expect(moveCells(createShift(L3).state, L3)).toEqual({ from: 'truck', to: { row: '05', tier: '82' } })
  })

  it('objectives: pick from the cell, lock on, lower onto the truck, unlock on the chassis, lift clear', () => {
    const shift = createShift(L4)
    let v = present(shift.state, L4)
    expect(v.hint).toMatch(/Discharge/)
    expect(v.objective).toBe('Lower the spreader onto Row 02 · Tier 84')
    expect(v.lockButton).toBeNull()
    lowerToRest(shift)
    v = present(shift.state, L4)
    expect(v.objective).toBe('Seated: lock on')
    expect(v.lockButton).toEqual({ action: 'lock', label: 'Lock' })
    shift.dispatch({ type: 'lock' })
    expect(present(shift.state, L4).objective).toBe('Locking')
    tick(shift, 0.4)
    tick(shift, 0.5, 0, 1)
    v = present(shift.state, L4)
    expect(v.objective).toBe('Lower onto the waiting truck')
    expect(v.dropLabel).toBe(`↓ ${(shift.state.bottomY - CHASSIS_TOP).toFixed(1)} m`)
    flyTo(shift, TRUCK_X, CHASSIS_TOP, 40, false)
    expect(shift.state.rest).toMatchObject({ kind: 'truck', seated: true })
    v = present(shift.state, L4)
    expect(v.objective).toBe('Seated. Unlock to release the box')
    expect(v.lockButton).toEqual({ action: 'unlock', label: 'Unlock' })
    shift.dispatch({ type: 'lock' })
    tick(shift, 0.4)
    expect(shift.state.jobIndex).toBe(1)
    expect(present(shift.state, L4).objective).toBe('Lift clear')
    tick(shift, 1.5, 0, 1)
    expect(present(shift.state, L4).objective).toBe('Lower the spreader onto Row 01 · Tier 84')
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
