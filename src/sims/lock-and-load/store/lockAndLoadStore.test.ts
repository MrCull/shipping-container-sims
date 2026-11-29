import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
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
})
