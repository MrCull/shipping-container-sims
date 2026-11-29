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
    store.setKey('down', true)
    for (let i = 0; i < 10; i++) store.frame(50)
    expect(store.engineState().bottomY).toBeLessThan(y0 - 0.5)
    expect(store.view.timer).toBe('0:00.5')
    store.releaseAll()
    expect(store.engineState().input.hoist).toBe(0)
  })

  it('control directions are identical in every view mode: up and down always hoist', () => {
    const store = useLockAndLoadStore()
    const drops: number[] = []
    for (const mode of VIEW_MODES) {
      store.setViewMode(mode)
      store.loadLevel(1)
      expect(store.viewMode).toBe(mode)
      const y0 = store.engineState().bottomY
      store.setKey('down', true)
      expect(store.engineState().input).toEqual({ trolley: 0, hoist: -1 })
      for (let i = 0; i < 6; i++) store.frame(50)
      drops.push(y0 - store.engineState().bottomY)
      store.releaseAll()
      store.setKey('up', true)
      expect(store.engineState().input.hoist).toBe(1)
      store.releaseAll()
    }
    expect(new Set(drops).size).toBe(1)
    store.cycleViewMode()
    expect(store.viewMode).toBe('split')
  })

  it('forwards every engine event to subscribers across level loads, until unsubscribed (audio and haptics)', () => {
    const store = useLockAndLoadStore()
    const seen: ShiftEvent['type'][] = []
    const stop = store.onShiftEvent((e) => seen.push(e.type))
    store.loadLevel(1)
    store.setKey('down', true)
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
