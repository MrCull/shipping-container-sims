/** One screen between shifts (owner round 8): Next, Retry and Try again start at once, behind a short ready cue. */
import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { fixtureFor } from '../modules/fixtures'
import { emptyProgress } from '../modules/progress'
import { READY_MS } from '../modules/screens'
import type { Cue } from '../modules/audioCues'
import { useYardshiftStore } from './yardshiftStore'

type Store = ReturnType<typeof useYardshiftStore>

function winLevel(store: Store, n: number): void {
  store.loadLevel(n)
  for (const a of fixtureFor(n)!.actions) expect(store.dispatch(a).ok).toBe(true)
  expect(store.state.status).toBe('complete')
}

/** Run frames 50 ms apart for `ms`, starting at `t0`; returns the next frame time. */
function run(store: Store, t0: number, ms: number): number {
  let t = t0
  for (; t <= t0 + ms; t += 50) store.frame(t)
  return t
}

describe('Yardshift store: one screen between shifts (owner round 8)', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('result -> Next starts level n+1 with no intro, behind the ready cue', () => {
    const store = useYardshiftStore()
    store.progress = emptyProgress()
    winLevel(store, 1)
    store.nextShift()
    expect(store.state.level.number).toBe(2)
    expect(store.overlay).toBeNull()
    expect(store.readyMs).toBe(READY_MS)
    expect(store.state.pauses).toEqual(['ready'])
  })

  it('the shift clock does not run during the ready cue and starts when it ends, with no tap', () => {
    const store = useYardshiftStore()
    store.loadLevel(1, { start: 'retry' })
    const full = store.state.shiftMs
    let t = run(store, 0, READY_MS - 100)
    expect(store.state.shiftMs).toBe(full)
    expect(store.readyMs).toBeGreaterThan(0)
    t = run(store, t, 400)
    expect(store.readyMs).toBe(0)
    expect(store.state.pauses).toEqual([])
    run(store, t, 500)
    expect(store.state.shiftMs).toBeLessThan(full)
  })

  it('taps during the ready cue do nothing yet (no move, no rejection sound; round 9 applies them after the cue)', () => {
    const store = useYardshiftStore()
    const cues: Cue[] = []
    store.onCue((c) => cues.push(c))
    store.loadLevel(1, { start: 'retry' })
    store.tapTarget({ kind: 'collection' })
    store.tapTarget({ kind: 'stack', index: 0 })
    expect(store.move).toBeNull()
    expect(store.ui.selection).toBeNull()
    expect(cues.map((c) => c.name)).toEqual(['ready-tick'])
  })

  it('Retry and Try again restart the same level at once, no intro', () => {
    const store = useYardshiftStore()
    winLevel(store, 1)
    store.restart()
    expect(store.state.level.number).toBe(1)
    expect(store.state.status).toBe('playing')
    expect(store.overlay).toBeNull()
    expect(store.readyMs).toBe(READY_MS)
  })

  it('the intro stays for the first level of a visit and a level from the picker; Start shift runs the ready cue', () => {
    const store = useYardshiftStore()
    store.progress = emptyProgress()
    store.enter()
    expect(store.overlay).toBe('intro')
    store.startShift()
    expect(store.overlay).toBeNull()
    expect(store.state.pauses).toEqual(['ready'])
    store.pickLevel(1)
    expect(store.overlay).toBe('intro')
    expect(store.readyMs).toBe(0)
  })

  it('NEW BEST shows when a replay beats the kept best, not on a first completion', () => {
    const store = useYardshiftStore()
    store.progress = emptyProgress()
    winLevel(store, 1)
    expect(store.newBest).toBe(false)
    store.progress = { ...store.progress, levels: { 1: { stars: 2, score: 1 } } }
    winLevel(store, 1)
    expect(store.newBest).toBe(true)
  })

  it('each result star chimes once through the audio cue path, rising', () => {
    const store = useYardshiftStore()
    const cues: Cue[] = []
    store.onCue((c) => cues.push(c))
    store.starChime(1)
    store.starChime(2)
    store.starChime(3)
    expect(cues.map((c) => [c.name, c.detail])).toEqual([
      ['star', 1],
      ['star', 2],
      ['star', 3],
    ])
    expect(cues[2]!.tones[0]!.f0).toBeGreaterThan(cues[0]!.tones[0]!.f0)
  })
})
