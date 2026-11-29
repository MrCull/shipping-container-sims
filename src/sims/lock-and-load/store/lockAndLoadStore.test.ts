import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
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
})
