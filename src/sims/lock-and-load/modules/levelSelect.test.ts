import { describe, expect, it } from 'vitest'
import type { Medal } from '../types/engine'
import { finalBay, isUnlocked, presentLevelSelect, startScreen } from './levelSelect'
import { LEVELS } from './levels'
import { emptySave, type SaveData } from './saves'

function saveWith(medals: Record<number, Medal>, coins = 0): SaveData {
  const levels: SaveData['levels'] = {}
  for (const [n, medal] of Object.entries(medals)) levels[n] = { time: 10, medal, splits: [], profileVersion: 1, upgrades: [], assisted: false }
  return { ...emptySave(), coins, levels }
}

describe('first-visit routing', () => {
  it('opens level 1 on the first visit and the level select on every later one', () => {
    expect(startScreen(false, emptySave())).toBe('play')
    expect(startScreen(true, emptySave())).toBe('select')
    // An imported save with a finished level is not a first visit.
    expect(startScreen(false, saveWith({ 1: 'bronze' }))).toBe('select')
  })
})

describe('level select', () => {
  it('Bronze on a level unlocks the next; nothing else does', () => {
    expect(isUnlocked(1, emptySave())).toBe(true)
    expect(isUnlocked(2, emptySave())).toBe(false)
    expect(isUnlocked(2, saveWith({ 1: 'bronze' }))).toBe(true)
    expect(isUnlocked(3, saveWith({ 1: 'master' }))).toBe(false)
    const v = presentLevelSelect(saveWith({ 1: 'bronze' }))
    expect(v.bays.map((b) => [b.n, b.status, b.playable])).toEqual([
      [1, 'done', true],
      [2, 'next', true],
      [3, 'locked', false],
      [4, 'locked', false],
      [5, 'locked', false],
      [6, 'soon', false],
    ])
  })

  it('a fresh save highlights level 1, shows level 6 as coming soon, and every bay empty', () => {
    const v = presentLevelSelect(emptySave())
    expect(v.next).toBe(1)
    expect(v.bays.filter((b) => b.highlight).map((b) => b.n)).toEqual([1])
    expect(v.bays.map((b) => b.label)).toEqual(['Play', 'Locked', 'Locked', 'Locked', 'Locked', 'Coming soon'])
    expect(v.bays.every((b) => b.cells.every((h) => h === 0))).toBe(true)
    expect(v.chapter).toBe('Chapter 1')
    expect(v.subtitle).toBe('First Shift · 6 bays to load')
  })

  it('finished bays stay loaded as the level left them and show the best medal; others stay empty', () => {
    const v = presentLevelSelect(saveWith({ 1: 'gold', 2: 'silver', 3: 'master' }, 1522))
    const [b1, b2, b3, b4] = v.bays
    expect(b1).toMatchObject({ medal: 'gold', stars: 3, label: 'Gold', cells: finalBay(LEVELS[0]!) })
    expect(b2).toMatchObject({ medal: 'silver', stars: 2, label: 'Silver' })
    expect(b3).toMatchObject({ medal: 'master', stars: 4 })
    expect(b4).toMatchObject({ status: 'next', highlight: true, medal: null, stars: 0, cells: [0, 0, 0, 0, 0, 0] })
    expect(v.coins).toBe('1,522')
    // Level 1 lands one reefer on a bay of two cells; level 4 discharges two of eight.
    expect(finalBay(LEVELS[0]!).reduce((a, h) => a + h, 0)).toBe(3)
    expect(finalBay(LEVELS[3]!).reduce((a, h) => a + h, 0)).toBe(6)
  })

  it('with every slice level done, the last one stays highlighted', () => {
    const v = presentLevelSelect(saveWith({ 1: 'bronze', 2: 'bronze', 3: 'bronze', 4: 'bronze', 5: 'bronze' }))
    expect(v.next).toBe(5)
    expect(v.bays.filter((b) => b.playable).map((b) => b.n)).toEqual([1, 2, 3, 4, 5])
    // Level 5 (LL12): two 20 ft boxes end to end fill one cell, then a 40 ft box the next.
    expect(finalBay(LEVELS[4]!).reduce((a, h) => a + h, 0)).toBe(6)
  })
})
