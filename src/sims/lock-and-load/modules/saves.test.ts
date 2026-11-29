import { describe, expect, it } from 'vitest'
import type { LevelResult } from '../types/engine'
import {
  addCoins,
  emptySave,
  exportSave,
  importSave,
  loadSave,
  SAVE_KEY,
  SAVE_VERSION,
  settleLevel,
  writeSave,
  type SaveStorage,
} from './saves'

function memory(): SaveStorage & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) }
}
const result = (time: number, medal: LevelResult['medal'], level = 1): LevelResult => ({
  level,
  time,
  medal,
  contacts: 0,
  hardImpacts: 0,
  perfects: 0,
})
const run = { splits: [2.1, 4.2], profileVersion: 1, upgrades: [] as string[] }

describe('saves', () => {
  it('round-trips through storage with the version field present', () => {
    const store = memory()
    const s = settleLevel(addCoins(emptySave(), 37), result(4.2, 'gold'), run).save
    writeSave(store, s)
    expect(JSON.parse(store.data.get(SAVE_KEY)!).version).toBe(SAVE_VERSION)
    expect(loadSave(store)).toEqual(s)
    expect(s.levels['1']).toEqual({ time: 4.2, medal: 'gold', splits: [2.1, 4.2], profileVersion: 1, upgrades: [] })
  })

  it('migrates an older version (keeps coins, drops bests) and resets junk or a newer version', () => {
    const store = memory()
    store.setItem(SAVE_KEY, JSON.stringify({ version: 0, coins: 90, levels: { 1: { time: 1 } } }))
    expect(loadSave(store)).toEqual({ version: SAVE_VERSION, coins: 90, levels: {} })
    store.setItem(SAVE_KEY, '{not json')
    expect(loadSave(store)).toEqual(emptySave())
    store.setItem(SAVE_KEY, JSON.stringify({ version: 99, coins: 5 }))
    expect(loadSave(store)).toEqual(emptySave())
    expect(loadSave(null)).toEqual(emptySave())
  })

  it('exports and imports to the same state, and rejects a file that is not a save', () => {
    const s = settleLevel(addCoins(emptySave(), 12), result(30, 'silver', 2), run).save
    expect(importSave(exportSave(s))).toEqual(s)
    expect(importSave('[1,2]')).toBeNull()
    expect(importSave('hello')).toBeNull()
  })

  it('pays first medals once, the difference on improvement, and keeps the best time and best medal apart', () => {
    let s = emptySave()
    const a = settleLevel(s, result(6, 'bronze'), run)
    expect(a).toMatchObject({ medalCoins: 20, newBest: true, delta: null, previous: null })
    s = a.save
    const b = settleLevel(s, result(4, 'gold'), run)
    expect(b).toMatchObject({ medalCoins: 100, newBest: true, delta: -2 })
    s = b.save
    const c = settleLevel(s, result(5, 'silver'), { ...run, splits: [9] })
    expect(c).toMatchObject({ medalCoins: 0, newBest: false, delta: 1 })
    expect(c.save.levels['1']).toMatchObject({ time: 4, medal: 'gold', splits: [2.1, 4.2] })
    expect(c.save.coins).toBe(120)
  })

  it('never takes the wallet below zero', () => {
    expect(addCoins(addCoins(emptySave(), 10), -25).coins).toBe(0)
  })
})
