import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { trackEvent } from '@/utils/analytics'
import { emptySave } from '../modules/saves'
import { MEDAL_COINS } from '../modules/scoring'
import { VIEW_MODES } from '../modules/viewLayout'
import type { ShiftEvent } from '../types/engine'
import { useLockAndLoadStore } from './lockAndLoadStore'

vi.mock('@/utils/analytics', () => ({ trackEvent: vi.fn() }))
const tracked = vi.mocked(trackEvent)
const named = (name: string) => tracked.mock.calls.filter(([n]) => n === name).map(([, p]) => p)

describe('lock-and-load store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    tracked.mockClear()
  })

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

  it('the Guidance setting cycles Full, Light, Off and thins the guide; the bay plan always shows', () => {
    const store = useLockAndLoadStore()
    store.loadLevel(1)
    expect(store.guidance).toBe('full')
    expect(store.guide.aligner?.message).toBe('▼ Lower now')
    store.cycleGuidance()
    expect(store.guidance).toBe('light')
    expect(store.guide.aligner).toBeNull()
    expect(store.guide.settle).not.toBeNull()
    store.cycleGuidance()
    expect(store.guidance).toBe('off')
    expect([store.guide.aligner, store.guide.settle, store.guide.edge, store.guide.nudge, store.guide.travelY]).toEqual([null, null, null, null, null])
    expect(store.guide.bayPlan.head).toBe('Row 03 · Tier 82')
    store.cycleGuidance()
    expect(store.guidance).toBe('full')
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

  /** Lowers level 1's reefer softly and unlocks it. */
  function finishLevel1(store: ReturnType<typeof useLockAndLoadStore>): void {
    store.setTouch(0, -0.12)
    for (let i = 0; i < 400 && !store.engineState().rest; i++) store.frame(50)
    store.setTouch(0, 0)
    store.frame(100)
    store.pressLock()
    for (let i = 0; i < 10; i++) store.frame(50)
  }

  it('settles a finish into the save: run coins, first-medal coins, the best; the counter counts them once', () => {
    const store = useLockAndLoadStore()
    store.loadLevel(1)
    finishLevel1(store)
    const r = store.results!
    expect(r.breakdown.map((b) => b.label)).toEqual(['Moves', 'Clean streak', 'Perfect landings', 'Box bonuses', `First ${r.medalName}`])
    expect(r.delta.text).toBe('First run')
    const best = store.save.levels['1']!
    expect(best).toMatchObject({ profileVersion: 1, upgrades: [] })
    expect(best.splits).toHaveLength(1)
    expect(store.view.coins).toBe(store.save.coins)
    expect(store.save.coins).toBe(77 + MEDAL_COINS[r.medal])
    // The split compares with the best from before this run: none on a first finish.
    expect(store.view.splitDelta).toBeNull()
    store.restartLevel()
    expect(store.results).toBeNull()
    expect(store.view.medalTarget).toMatch(/^Target · /)
    expect(store.view.coins).toBe(store.save.coins)
    finishLevel1(store)
    expect(store.view.splitDelta).toMatchObject({ good: expect.any(Boolean) })
    expect(store.results!.breakdown.some((b) => b.label.startsWith('First'))).toBe(false)
  })

  it('a demo run saves nothing; an unfinished run banks its coins when the level is left', () => {
    const store = useLockAndLoadStore()
    store.loadLevel(1)
    store.watchExpert()
    expect(store.demoRunning).toBe(true)
    for (let i = 0; i < 200 && !store.results; i++) store.frame(50)
    expect(store.results?.heading).toMatch(/^Expert demo/)
    expect(store.results?.medal).toMatch(/gold|master/)
    expect(store.save).toEqual(emptySave())
    store.loadLevel(1)
    expect(store.demo).toBe(false)
    store.setTouch(0, -0.1)
    store.frame(50)
    store.engineState().score.coins = 7
    store.loadLevel(2)
    expect(store.save.coins).toBe(7)
  })

  it('watch an expert: the autopilot drives; any key or touch hands control to the player, still a demo', () => {
    const store = useLockAndLoadStore()
    store.loadLevel(2)
    store.watchExpert()
    for (let i = 0; i < 20; i++) store.frame(50)
    expect(store.engineState().levelTime).toBeGreaterThan(0)
    store.keyDown('ArrowLeft', 0)
    expect(store.demoRunning).toBe(false)
    expect(store.engineState().input.trolley).toBe(-1)
    store.keyUp('ArrowLeft')
    store.watchExpert()
    store.setTouch(0, 0.5)
    expect(store.demoRunning).toBe(false)
    expect(store.demo).toBe(true)
    store.restartLevel()
    expect(store.demo).toBe(false)
  })

  it('the level select takes over the keys; loading a level plays it; the thumb hint clears once done (LL9)', () => {
    const store = useLockAndLoadStore()
    store.enter()
    // No storage in a node test: every visit is the first, straight into level 1.
    expect(store.screen).toBe('play')
    expect(store.level.n).toBe(1)
    expect(store.thumbHint?.control).toBe('hoist')
    store.showLevelSelect()
    expect(store.screen).toBe('select')
    expect(store.thumbHint).toBeNull()
    expect(store.keyDown('ArrowDown', 0)).toBe(false)
    expect(store.levelSelect.next).toBe(1)
    store.loadLevel(1)
    expect(store.screen).toBe('play')
    store.keyDown('ArrowDown', 0)
    store.frame(50)
    expect(store.thumbHint).toBeNull()
    store.loadLevel(1)
    expect(store.thumbHint?.control).toBe('hoist')
  })

  it('settings are saved and open the default camera; steady hands keeps full input and tags the next run assisted', () => {
    const store = useLockAndLoadStore()
    store.loadLevel(1)
    store.setSettings({ steadyHands: true, camera: 'cab', scheme: 'sliders', guidance: 'off' })
    expect(store.save.settings).toMatchObject({ steadyHands: true, camera: 'cab', scheme: 'sliders', guidance: 'off' })
    expect([store.viewMode, store.scheme, store.guidance]).toEqual(['cab', 'sliders', 'off'])
    store.setTouch(1, 0)
    expect(store.engineState().input.trolley).toBe(1)
    // The assist (its damped profile) applies from the next level load.
    store.loadLevel(1)
    finishLevel1(store)
    expect(store.save.levels['1']!.assisted).toBe(true)
  })

  it('analytics: start, complete, voluntary replay, and a fail (abandon) for a run left unfinished, once per run', () => {
    const store = useLockAndLoadStore()
    store.loadLevel(1)
    // Not started yet (no input): leaving sends no fail.
    store.loadLevel(2)
    expect(named('lock_and_load_level_fail')).toEqual([])
    store.setTouch(0.5, 0)
    store.frame(200)
    store.showLevelSelect()
    store.loadLevel(2)
    expect(named('lock_and_load_level_fail')).toEqual([
      expect.objectContaining({ level: 2, reason: 'abandon', to: 'levels', contacts: 0, hard_impacts: 0 }),
    ])
    store.setTouch(0, 0.5)
    store.frame(200)
    store.restartLevel()
    store.setTouch(0, 0.5)
    store.frame(200)
    store.leave()
    expect(named('lock_and_load_level_fail').map((p) => p!.to)).toEqual(['levels', 'restart', 'menu'])
    expect(named('lock_and_load_level_restart')).toEqual([{ level: 2, replay: false }])
    tracked.mockClear()
    store.loadLevel(1)
    finishLevel1(store)
    store.restartLevel()
    expect(tracked.mock.calls.map(([n]) => n)).toEqual([
      'lock_and_load_level_start',
      'lock_and_load_level_complete',
      'lock_and_load_level_restart',
      'lock_and_load_level_start',
    ])
    expect(named('lock_and_load_level_restart')).toEqual([{ level: 1, replay: true }])
    expect(named('lock_and_load_level_complete')[0]).toMatchObject({ level: 1, medal: expect.any(String), contacts: expect.any(Number) })
  })
})
