import { describe, expect, it } from 'vitest'
import { DrawSchedule, IDLE_AFTER_MS, IDLE_INTERVAL_MS } from '../modules/drawSchedule'

const FRAME_MS = 1000 / 60

/** Draws within `[fromMs, toMs)` at 60 frames a second. */
function draws(s: DrawSchedule, fromMs: number, toMs: number, moving: boolean): number {
  let n = 0
  for (let i = 0; fromMs + i * FRAME_MS < toMs - 1e-6; i++) if (s.due(fromMs + i * FRAME_MS, moving)) n++
  return n
}

describe('draw schedule', () => {
  it('draws every frame while anything moves', () => {
    expect(draws(new DrawSchedule(), 0, 1000, true)).toBe(60)
  })

  it('keeps drawing for a moment after the last move, then a few times a second', () => {
    const s = new DrawSchedule()
    s.due(0, true)
    expect(draws(s, FRAME_MS, IDLE_AFTER_MS - FRAME_MS, false)).toBeGreaterThan(50)
    const from = IDLE_AFTER_MS + 500
    const n = draws(s, from, from + 2000, false)
    expect(n).toBeGreaterThanOrEqual(2000 / IDLE_INTERVAL_MS - 2)
    expect(n).toBeLessThanOrEqual(2000 / IDLE_INTERVAL_MS + 1)
    expect(s.idle).toBe(true)
  })

  it('draws at once on a move or a wake', () => {
    const s = new DrawSchedule()
    s.due(0, true)
    draws(s, 1, 5000, false)
    s.due(5000, false)
    expect(s.due(5001, true)).toBe(true)
    draws(s, 5002, 10000, false)
    s.due(10000, false)
    s.wake(10001)
    expect(s.due(10001, false)).toBe(true)
    expect(s.idle).toBe(false)
  })
})
