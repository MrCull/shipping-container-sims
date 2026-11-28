/** Owner round 9 review (playtest2): the result delay, the two-beat ready cue with a buffered tap, restart confirmation. */
import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { fixtureFor } from '../modules/fixtures'
import { emptyProgress } from '../modules/progress'
import { READY_MS, RESTART_CONFIRM_MS, RESULT_DELAY_MS } from '../modules/screens'
import type { Cue } from '../modules/audioCues'
import { useYardshiftStore } from './yardshiftStore'

type Store = ReturnType<typeof useYardshiftStore>

/** Run frames 50 ms apart for `ms`, starting at `t0`; returns the next frame time. */
function run(store: Store, t0: number, ms: number): number {
  let t = t0
  for (; t <= t0 + ms; t += 50) store.frame(t)
  return t
}

describe('Yardshift store, round 9', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('A4: the result card shows RESULT_DELAY_MS after the last collect, the clocks already stopped', () => {
    const store = useYardshiftStore()
    store.progress = emptyProgress()
    store.loadLevel(1)
    for (const a of fixtureFor(1)!.actions) store.dispatch(a)
    expect(store.state.status).toBe('complete')
    expect(store.screen).toBeNull()
    const shiftMs = store.state.shiftMs
    const t = run(store, 0, RESULT_DELAY_MS - 200)
    expect(store.screen).toBeNull()
    expect(store.state.shiftMs).toBe(shiftMs)
    run(store, t, 300)
    expect(store.screen).toBe('result')
  })

  it('A4: under reduced motion the result shows at once', () => {
    const store = useYardshiftStore()
    store.setReducedMotion(true)
    store.loadLevel(1)
    for (const a of fixtureFor(1)!.actions) store.dispatch(a)
    expect(store.screen).toBe('result')
  })

  it('A5: the ready cue ticks twice through the cue path, "Ready" then "Go", once each', () => {
    const store = useYardshiftStore()
    const cues: Cue[] = []
    store.onCue((c) => cues.push(c))
    store.loadLevel(1, { start: 'retry' })
    expect(store.readyMs).toBe(READY_MS)
    run(store, 0, READY_MS + 100)
    const ticks = cues.filter((c) => c.name === 'ready-tick')
    expect(ticks.map((c) => c.detail)).toEqual([1, 2])
    expect(store.readyMs).toBe(0)
  })

  it('A5: a tap made during the ready cue is applied when play starts, not dropped', () => {
    const store = useYardshiftStore()
    store.setReducedMotion(true)
    store.loadLevel(1, { start: 'retry' })
    store.tapTarget({ kind: 'stack', index: 0 })
    expect(store.state.collected).toBe(0)
    run(store, 0, READY_MS + 100)
    expect(store.state.collected).toBe(1)
  })

  it('A10: Restart needs a second tap within 2 s; the label says so, and it lapses', () => {
    const store = useYardshiftStore()
    store.loadLevel(1)
    store.dispatch(fixtureFor(1)!.actions[0]!)
    store.requestRestart()
    expect(store.restartLabel).toBe('Tap again to restart')
    expect(store.state.rehandles).toBe(1)
    const t = run(store, 0, RESTART_CONFIRM_MS + 100)
    expect(store.restartLabel).toBe('Restart')
    store.requestRestart()
    run(store, t, 500)
    store.requestRestart()
    expect(store.state.rehandles).toBe(0)
    expect(store.restartLabel).toBe('Restart')
    expect(store.readyMs).toBe(READY_MS)
  })
})
