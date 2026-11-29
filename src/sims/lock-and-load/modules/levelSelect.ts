/**
 * Lock & Load level select (LL9, #411), presentation layer, pure: chapter 1 ("First Shift") as the ship from above,
 * one bay per level. A level unlocks on Bronze (any medal) of the one before; finished bays stay loaded (the bay as
 * the level left it) and show the medal won; the first unlocked unfinished level is the next one to play. Levels
 * past the slice show as coming soon. `startScreen` routes a visit: the first goes straight into level 1.
 */
import type { LevelData, Medal } from '../types/engine'
import { LEVELS } from './levels'
import { MEDAL_ORDER } from './scoring'
import type { SaveData } from './saves'
import { S } from './strings'

/** Chapter 1's levels past the slice: shown locked, coming soon. */
export const COMING_SOON: readonly { n: number; name: string }[] = [
  { n: 6, name: 'First Departure' },
]

/** Where a visit opens: level 1 on the first visit (no menu), the level select after. */
export type StartScreen = 'play' | 'select'

/** The storage key that marks a visit (kept out of the save, so export and import never carry it). */
export const VISIT_KEY = 'lock-and-load-visited'

/** First visit (never visited, nothing saved): straight into level 1. Any later visit: the level select. */
export function startScreen(visitedBefore: boolean, save: SaveData): StartScreen {
  return visitedBefore || Object.keys(save.levels).length > 0 ? 'select' : 'play'
}

export type BayStatus = 'done' | 'next' | 'open' | 'locked' | 'soon'

export interface BayView {
  n: number
  name: string
  status: BayStatus
  /** True on the bay the select highlights (the next level to play). */
  highlight: boolean
  /** The best medal won, null when the level is not finished. */
  medal: Medal | null
  /** 1 to 4 stars for the medal, 0 when none. */
  stars: number
  /** Stack height per row index as the ship shows it: the bay as the level left it when finished, else empty. */
  cells: number[]
  /** The chip's status line (`Play`, `Gold`, `Locked`, `Coming soon`). */
  label: string
  playable: boolean
}

export interface LevelSelectView {
  chapter: string
  subtitle: string
  coins: string
  /** Level 1 first (the stern), the last bay at the bow. */
  bays: BayView[]
  /** The level the select highlights (the next one to play; the last playable when every level is done). */
  next: number
}

/** The bay as a level leaves it: its start profile plus every loaded box, minus every discharged one. */
export function finalBay(level: LevelData): number[] {
  const bay = level.bay.slice()
  // A 20 ft box at the aft end shares its tier with the fore one before it (LL12), so only the fore end adds a tier.
  for (const j of level.jobs) bay[j.target]! += j.from === 'deck' ? -1 : j.size === 20 && j.end === 'aft' ? 0 : 1
  return bay
}

/** A level is unlocked when it is level 1 or the level before has any medal (Bronze or better). */
export function isUnlocked(n: number, save: SaveData): boolean {
  return n === 1 || save.levels[String(n - 1)] !== undefined
}

export function presentLevelSelect(save: SaveData, levels: readonly LevelData[] = LEVELS): LevelSelectView {
  const empty = [0, 0, 0, 0, 0, 0]
  const firstOpen = levels.find((l) => isUnlocked(l.n, save) && !save.levels[String(l.n)])
  const next = firstOpen?.n ?? [...levels].reverse().find((l) => isUnlocked(l.n, save))?.n ?? 1
  const bays: BayView[] = levels.map((l) => {
    const best = save.levels[String(l.n)]
    const unlocked = isUnlocked(l.n, save)
    const medal = best?.medal ?? null
    return {
      n: l.n,
      name: l.name,
      status: best ? 'done' : l.n === next ? 'next' : unlocked ? 'open' : 'locked',
      highlight: l.n === next,
      medal,
      stars: medal ? MEDAL_ORDER.indexOf(medal) + 1 : 0,
      cells: best ? finalBay(l) : empty.slice(),
      label: medal ? S.medalName[medal] : unlocked ? S.selectPlay : S.selectLocked,
      playable: unlocked,
    }
  })
  for (const s of COMING_SOON) {
    bays.push({
      n: s.n,
      name: s.name,
      status: 'soon',
      highlight: false,
      medal: null,
      stars: 0,
      cells: empty.slice(),
      label: S.selectSoon,
      playable: false,
    })
  }
  return {
    chapter: S.selectChapter,
    subtitle: S.selectSubtitle(bays.length),
    coins: save.coins.toLocaleString('en-GB'),
    bays,
    next,
  }
}
