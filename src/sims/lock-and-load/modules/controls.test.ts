import { describe, expect, it } from 'vitest'
import { createFlick, createKeyboard, deadZone, JOY_DEAD, joystickAxes, sliderAxis } from './controls'

describe('joystick (scheme A)', () => {
  it('maps x to the trolley and up to hoist up, clamped to the radius', () => {
    const a = joystickAxes(48, 0, 48)
    expect(a.trolley).toBeCloseTo(1)
    expect(a.hoist).toBeCloseTo(0)
    const up = joystickAxes(0, -96, 48)
    expect(up.knobY).toBe(-48)
    expect(up.hoist).toBeCloseTo(1)
    expect(joystickAxes(-30, 30, 48)).toMatchObject({ trolley: expect.any(Number), hoist: expect.any(Number) })
    expect(joystickAxes(-30, 30, 48).trolley).toBeLessThan(0)
    expect(joystickAxes(-30, 30, 48).hoist).toBeLessThan(0)
  })

  it('has a dead zone, rescaled so output starts at 0 at its edge', () => {
    expect(joystickAxes(48 * (JOY_DEAD - 0.01), 0, 48).trolley).toBe(0)
    expect(joystickAxes(0, 48 * 0.1, 48).hoist).toBe(0)
    expect(deadZone(0.57, 0.14)).toBeCloseTo(0.5)
    expect(deadZone(-1, 0.14)).toBe(-1)
  })
})

describe('sliders (scheme B)', () => {
  it('maps the trolley slider left to right and the hoist slider top to bottom, with a dead zone', () => {
    expect(sliderAxis(1, 'trolley').output).toBe(1)
    expect(sliderAxis(0, 'trolley').output).toBe(-1)
    expect(sliderAxis(0, 'hoist').output).toBe(1)
    expect(sliderAxis(1, 'hoist').output).toBe(-1)
    expect(sliderAxis(0.55, 'trolley').output).toBe(0)
    expect(sliderAxis(0.45, 'hoist').output).toBe(0)
  })
})

describe('flick detection', () => {
  it('a quick push up is travel height, a quick push down approach height', () => {
    const f = createFlick()
    f.start(0)
    f.sample(0.1, 0.9)
    expect(f.end(200)).toBe('travel')
    f.start(1000)
    f.sample(0, -0.8)
    expect(f.end(1150)).toBe('approach')
  })

  it('is not a flick when slow, sideways, small or cancelled', () => {
    const f = createFlick()
    f.start(0)
    f.sample(0, 1)
    expect(f.end(400)).toBeNull()
    f.start(0)
    f.sample(0.7, 0.9)
    expect(f.end(100)).toBeNull()
    f.start(0)
    f.sample(0, 0.5)
    expect(f.end(100)).toBeNull()
    f.start(0)
    f.sample(0, 1)
    expect(f.end(100, true)).toBeNull()
    expect(f.end(100)).toBeNull()
  })
})

describe('keyboard', () => {
  it('maps arrows and WASD to axes, E and Q to the auto moves, P and Escape to pause, Space to lock', () => {
    const k = createKeyboard()
    expect(k.down('ArrowRight', 0)).toEqual({ type: 'axes' })
    k.down('KeyS', 0)
    expect(k.axes()).toEqual({ trolley: 1, hoist: -1 })
    k.up('ArrowRight')
    k.up('KeyS')
    expect(k.axes()).toEqual({ trolley: 0, hoist: 0 })
    expect(k.down('KeyE', 0)).toEqual({ type: 'auto', target: 'travel' })
    expect(k.down('KeyQ', 0)).toEqual({ type: 'auto', target: 'approach' })
    expect(k.down('KeyP', 0)).toEqual({ type: 'pause' })
    expect(k.down('Escape', 0)).toEqual({ type: 'pause' })
    expect(k.down('Space', 0)).toEqual({ type: 'lock' })
  })

  it('a double tap of up starts travel height and the held key stops hoisting until released', () => {
    const k = createKeyboard()
    k.down('ArrowUp', 1000)
    k.up('ArrowUp')
    expect(k.down('ArrowUp', 1200)).toEqual({ type: 'auto', target: 'travel' })
    expect(k.axes().hoist).toBe(0)
    k.up('ArrowUp')
    expect(k.down('ArrowUp', 2000)).toEqual({ type: 'axes' })
    expect(k.axes().hoist).toBe(1)
  })

  it('release clears every held key', () => {
    const k = createKeyboard()
    k.down('KeyA', 0)
    k.down('KeyW', 0)
    k.release()
    expect(k.axes()).toEqual({ trolley: 0, hoist: 0 })
  })
})
