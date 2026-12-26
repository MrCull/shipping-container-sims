import { describe, expect, it } from 'vitest'
import { GpuFrameTimer, type TimerGl } from '../modules/gpuTimer'

/** A GPU that answers a query only once `ready` says so. */
function fakeGl(supported = true) {
  const state = { ready: 0, disjoint: false, made: 0, deleted: 0 }
  const gl = {
    QUERY_RESULT: 1,
    QUERY_RESULT_AVAILABLE: 2,
    getExtension: () => (supported ? {} : null),
    createQuery: () => ({ id: ++state.made }),
    deleteQuery: () => void state.deleted++,
    beginQuery: () => {},
    endQuery: () => {},
    getQueryParameter: (q: { id: number }, what: number) => (what === 2 ? q.id <= state.ready : q.id * 1e6),
    getParameter: () => state.disjoint,
  }
  return { state, timer: new GpuFrameTimer(gl as unknown as TimerGl) }
}
const frame = (t: GpuFrameTimer): void => {
  t.begin()
  t.end()
}

describe('GPU frame timer', () => {
  it('returns each late answer once, in ms', () => {
    const { state, timer } = fakeGl()
    for (let i = 0; i < 3; i++) frame(timer)
    expect(timer.take()).toEqual([])
    state.ready = 2
    expect(timer.take()).toEqual([1, 2])
    expect(timer.take()).toEqual([])
    expect(state.deleted).toBe(2)
  })

  it('drops answers from a disjoint period', () => {
    const { state, timer } = fakeGl()
    frame(timer)
    state.ready = 1
    state.disjoint = true
    expect(timer.take()).toEqual([])
    expect(state.deleted).toBe(1)
  })

  it('says null without the extension and makes no queries', () => {
    const { state, timer } = fakeGl(false)
    frame(timer)
    expect(timer.take()).toBeNull()
    expect(state.made).toBe(0)
  })

  it('stops asking a GPU that never answers', () => {
    const { state, timer } = fakeGl()
    for (let i = 0; i < 100; i++) frame(timer)
    expect(state.made).toBe(32)
  })
})
