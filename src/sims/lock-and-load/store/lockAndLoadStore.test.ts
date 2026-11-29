import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { VIEW_MODES } from '../modules/viewLayout'
import type { ShiftEvent } from '../types/engine'
import { useLockAndLoadStore } from './lockAndLoadStore'

describe('lock-and-load store', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('reads the live engine state after a level load, and the down key lowers the box in fixed steps', () => {
    const store = useLockAndLoadStore()
    store.loadLevel(1)
    const y0 = store.engineState().bottomY
    store.keyDown('ArrowDown', 0)
    for (let i = 0; i < 10; i++) store.frame(50)
    expect(store.engineState().bottomY).toBeLessThan(y0 - 0.5)
    expect(store.view.timer).toBe('0:00.5')
    store.releaseAll()
    expect(store.engineState().input.hoist).toBe(0)
  })

  it('pause releases every control and holds the clock; resume runs no burst of steps; blur pauses a running level', () => {
    const store = useLockAndLoadStore()
    store.loadLevel(2)
    store.keyDown('ArrowRight', 0)
    store.setTouch(0, 0.5)
    for (let i = 0; i < 10; i++) store.frame(50)
    expect(store.engineState().input).toEqual({ trolley: 1, hoist: 0.5 })
    store.keyDown('KeyP', 600)
    expect(store.engineState()).toMatchObject({ paused: true, input: { trolley: 0, hoist: 0 } })
    const t = store.engineState().levelTime
    store.frame(5000)
    expect(store.engineState().levelTime).toBe(t)
    store.keyDown('Escape', 700)
    store.frame(5000)
    expect(store.engineState().levelTime).toBeCloseTo(t + 0.1, 6)
    expect(store.engineState().input).toEqual({ trolley: 0, hoist: 0 })
    store.setTouch(0.4, 0)
    store.onBlur()
    expect(store.engineState()).toMatchObject({ paused: true, input: { trolley: 0, hoist: 0 } })
    expect(store.view.paused).toBe(true)
  })

  it('control directions are identical in every view mode: up and down always hoist', () => {
    const store = useLockAndLoadStore()
    const drops: number[] = []
    for (const mode of VIEW_MODES) {
      store.setViewMode(mode)
      store.loadLevel(1)
      expect(store.viewMode).toBe(mode)
      const y0 = store.engineState().bottomY
      store.keyDown('ArrowDown', 0)
      expect(store.engineState().input).toEqual({ trolley: 0, hoist: -1 })
      for (let i = 0; i < 6; i++) store.frame(50)
      drops.push(y0 - store.engineState().bottomY)
      store.releaseAll()
      store.keyDown('ArrowUp', 10_000)
      expect(store.engineState().input.hoist).toBe(1)
      store.releaseAll()
    }
    expect(new Set(drops).size).toBe(1)
    store.cycleViewMode()
    expect(store.viewMode).toBe('split')
  })

  it('left and right move the trolley identically in every view mode, by keys and by touch', () => {
    const store = useLockAndLoadStore()
    const moves: number[] = []
    for (const mode of VIEW_MODES) {
      store.setViewMode(mode)
      store.loadLevel(2)
      const x0 = store.engineState().trolleyX
      store.keyDown('ArrowRight', 0)
      expect(store.engineState().input).toEqual({ trolley: 1, hoist: 0 })
      store.releaseAll()
      store.keyDown('KeyA', 0)
      expect(store.engineState().input.trolley).toBe(-1)
      store.releaseAll()
      store.setTouch(0.5, 0)
      expect(store.engineState().input).toEqual({ trolley: 0.5, hoist: 0 })
      for (let i = 0; i < 6; i++) store.frame(50)
      moves.push(store.engineState().trolleyX - x0)
      store.releaseAll()
    }
    expect(moves[0]).toBeGreaterThan(0)
    expect(new Set(moves).size).toBe(1)
  })

  it('forwards every engine event to subscribers across level loads, until unsubscribed (audio and haptics)', () => {
    const store = useLockAndLoadStore()
    const seen: ShiftEvent['type'][] = []
    const stop = store.onShiftEvent((e) => seen.push(e.type))
    store.loadLevel(1)
    store.keyDown('ArrowDown', 0)
    for (let i = 0; i < 80 && !seen.includes('landed'); i++) store.frame(50)
    expect(seen).toContain('landed')
    stop()
    const n = seen.length
    store.releaseAll()
    store.pressLock()
    for (let i = 0; i < 20; i++) store.frame(50)
    expect(seen).toHaveLength(n)
  })
})
