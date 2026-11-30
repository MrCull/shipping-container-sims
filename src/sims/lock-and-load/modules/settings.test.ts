import { describe, expect, it } from 'vitest'
import type { LevelResult, ScoreState } from '../types/engine'
import { levelByNumber } from './levels'
import { presentResults } from './presentation'
import { emptySave, exportSave, importSave, loadSave, settleLevel, writeSave, type SaveStorage } from './saves'
import { ARCADE_V1, createShift, STEP_S } from './engine'
import { controlPlacement, DEFAULT_SETTINGS, steadyProfile, updateSettings, type Settings } from './settings'

function memory(): SaveStorage {
  const data = new Map<string, string>()
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) }
}
const result = (time: number): LevelResult => ({ level: 1, time, medal: 'gold', contacts: 0, hardImpacts: 0, perfects: 0 })
const run = (assisted: boolean) => ({ splits: [3], profileVersion: 1, upgrades: [] as string[], assisted })

describe('settings', () => {
  it('round-trips every setting through the save, storage and a save file', () => {
    const settings: Settings = {
      scheme: 'sliders',
      handed: 'left',
      haptics: false,
      steadyHands: true,
      guidance: 'light',
      camera: 'cab',
    }
    const save = { ...emptySave(), settings }
    const storage = memory()
    writeSave(storage, save)
    expect(loadSave(storage).settings).toEqual(settings)
    expect(importSave(exportSave(save))!.settings).toEqual(settings)
  })

  it('defaults a missing or junk setting and keeps the valid ones', () => {
    expect(emptySave().settings).toEqual(DEFAULT_SETTINGS)
    const text = JSON.stringify({ version: 1, coins: 5, levels: {}, settings: { handed: 'left', camera: 'drone', haptics: 'yes' } })
    expect(importSave(text)!.settings).toEqual({ ...DEFAULT_SETTINGS, handed: 'left' })
    expect(importSave(JSON.stringify({ version: 1, coins: 5, levels: {} }))!.settings).toEqual(DEFAULT_SETTINGS)
  })

  it('updates one setting without touching the rest of the save', () => {
    const save = { ...emptySave(), coins: 40 }
    const next = updateSettings(save, { haptics: false })
    expect(next.coins).toBe(40)
    expect(next.settings).toEqual({ ...DEFAULT_SETTINGS, haptics: false })
  })

  it('mirrors control placement for a left-handed player', () => {
    const right = controlPlacement('right')
    const left = controlPlacement('left')
    expect(right).toEqual({ stick: 'left', trolley: 'left', hoist: 'right' })
    for (const k of Object.keys(right) as (keyof typeof right)[]) expect(left[k]).not.toBe(right[k])
  })

  it('steady hands damps the swing at full crane speed; off is the stock profile', () => {
    expect(steadyProfile(false)).toBe(ARCADE_V1)
    /** Drives level 2's trolley at full input for 1.5 s, stops it, and returns the top trolley speed and the largest
     * sideways swing of the load (m) from 3 s to 6 s after the stop: the swing still left. */
    const drive = (on: boolean) => {
      const shift = createShift(levelByNumber(2), { profile: steadyProfile(on) })
      let speed = 0
      let swing = 0
      shift.dispatch({ type: 'input', trolley: 1, hoist: 0 })
      for (let i = 0; i < 1.5 / STEP_S; i++) {
        shift.tick(STEP_S)
        speed = Math.max(speed, Math.abs(shift.state.trolleyV))
      }
      shift.dispatch({ type: 'input', trolley: 0, hoist: 0 })
      for (let i = 0; i < 3 / STEP_S; i++) shift.tick(STEP_S)
      for (let i = 0; i < 3 / STEP_S; i++) {
        shift.tick(STEP_S)
        swing = Math.max(swing, Math.abs(shift.state.loadX - shift.state.trolleyX))
      }
      return { speed, swing }
    }
    const stock = drive(false)
    const steady = drive(true)
    expect(steady.speed).toBe(stock.speed)
    expect(stock.swing).toBeGreaterThan(0.2)
    expect(steady.swing).toBeLessThan(stock.swing * 0.5)
  })

  it('steady hands marks the personal best and its results screen as assisted', () => {
    const level = levelByNumber(1)
    const score = {
      splits: [3],
      earned: { moves: 0, streak: 0, perfect: 0, bonus: 0, claims: 0 },
      coins: 0,
      bestStreak: 0,
    } as unknown as ScoreState
    const assisted = settleLevel(emptySave(), result(30), run(true))
    expect(assisted.save.levels['1']!.assisted).toBe(true)
    expect(presentResults(result(30), score, assisted, level).assisted).toBe(true)
    // An unassisted run that beats it clears the tag; a slower one keeps the assisted best.
    const unassisted = settleLevel(assisted.save, result(25), run(false))
    expect(unassisted.save.levels['1']!.assisted).toBe(false)
    expect(presentResults(result(25), score, unassisted, level).assisted).toBe(false)
    expect(settleLevel(assisted.save, result(40), run(false)).save.levels['1']!.assisted).toBe(true)
  })
})
