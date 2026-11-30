/**
 * Lock & Load saves (LL7): a versioned save of coins and per-level bests, pure. Storage is injected (the store
 * passes `localStorage`), so every rule here runs in a unit test. Export and import go through `exportSave` and
 * `importSave` (JSON text); the component turns them into a file download and a file picker.
 */
import type { LevelResult, Medal } from '../types/engine'
import { bestMedal, medalPayout, MEDAL_ORDER } from './scoring'
import { cleanSettings, DEFAULT_SETTINGS, type Settings } from './settings'

export const SAVE_VERSION = 1
export const SAVE_KEY = 'lock-and-load-save'

/** A level's personal best: the best time and the best medal (each may come from a different run), the splits of
 * the best-time run, the handling profile version and upgrades it was set with, and whether steady hands was on. */
export interface LevelBest {
  time: number
  medal: Medal
  splits: number[]
  profileVersion: number
  upgrades: string[]
  /** Set with the steady hands assist (LL11): shown tagged as assisted. */
  assisted: boolean
}

export interface SaveData {
  version: number
  coins: number
  levels: Record<string, LevelBest>
  /** The player's settings (LL11); a save without them takes the defaults. */
  settings: Settings
}

/** The part of browser storage the save uses (the store passes `localStorage`). */
export interface SaveStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export function emptySave(): SaveData {
  return { version: SAVE_VERSION, coins: 0, levels: {}, settings: { ...DEFAULT_SETTINGS } }
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

function cleanBest(v: unknown): LevelBest | null {
  if (!v || typeof v !== 'object') return null
  const b = v as Record<string, unknown>
  if (!isNum(b.time) || !MEDAL_ORDER.includes(b.medal as Medal)) return null
  return {
    time: b.time,
    medal: b.medal as Medal,
    splits: Array.isArray(b.splits) ? b.splits.filter(isNum) : [],
    profileVersion: isNum(b.profileVersion) ? b.profileVersion : 1,
    upgrades: Array.isArray(b.upgrades) ? b.upgrades.filter((u): u is string => typeof u === 'string') : [],
    assisted: b.assisted === true,
  }
}

/**
 * Reads a save from parsed JSON. The current version is validated field by field; an older version keeps its
 * coins and drops its bests (they were set under rules that no longer hold); anything else (a newer version, junk)
 * resets to an empty save.
 */
export function migrateSave(raw: unknown): SaveData {
  if (!raw || typeof raw !== 'object') return emptySave()
  const r = raw as Record<string, unknown>
  const coins = isNum(r.coins) ? Math.max(0, Math.floor(r.coins)) : 0
  const settings = cleanSettings(r.settings)
  if (r.version === SAVE_VERSION) {
    const levels: Record<string, LevelBest> = {}
    if (r.levels && typeof r.levels === 'object') {
      for (const [k, v] of Object.entries(r.levels)) {
        const b = cleanBest(v)
        if (b) levels[k] = b
      }
    }
    return { version: SAVE_VERSION, coins, levels, settings }
  }
  if (isNum(r.version) && r.version < SAVE_VERSION) return { ...emptySave(), coins, settings }
  return emptySave()
}

export function loadSave(storage: SaveStorage | null): SaveData {
  try {
    const text = storage?.getItem(SAVE_KEY)
    return text ? migrateSave(JSON.parse(text)) : emptySave()
  } catch {
    return emptySave()
  }
}

export function writeSave(storage: SaveStorage | null, save: SaveData): void {
  try {
    storage?.setItem(SAVE_KEY, JSON.stringify(save))
  } catch {
    // Storage full or blocked: the run goes on unsaved.
  }
}

/** The save as file text. */
export function exportSave(save: SaveData): string {
  return JSON.stringify(save, null, 2)
}

/** A save file's text back into a save, or null when it is not a Lock & Load save. */
export function importSave(text: string): SaveData | null {
  try {
    const raw = JSON.parse(text) as unknown
    if (!raw || typeof raw !== 'object' || !('version' in raw)) return null
    return migrateSave(raw)
  } catch {
    return null
  }
}

/** Adds run coins to the wallet (never below zero). */
export function addCoins(save: SaveData, amount: number): SaveData {
  return { ...save, coins: Math.max(0, save.coins + amount) }
}

/** What finishing a level did to the save. */
export interface Settlement {
  save: SaveData
  /** The best before this run, or null on a first finish. */
  previous: LevelBest | null
  medalCoins: number
  newBest: boolean
  /** This run's time minus the previous best time, or null on a first finish. */
  delta: number | null
}

/**
 * Settles a finished level: pays the first-medal coins (the difference when the medal improves), keeps the best
 * time with its splits, profile version and upgrades, and keeps the best medal.
 */
export function settleLevel(
  save: SaveData,
  result: LevelResult,
  run: { splits: number[]; profileVersion: number; upgrades: string[]; assisted?: boolean },
): Settlement {
  const key = String(result.level)
  const previous = save.levels[key] ?? null
  const medalCoins = medalPayout(previous?.medal ?? null, result.medal)
  const newBest = !previous || result.time < previous.time
  const medal = bestMedal(previous?.medal ?? null, result.medal)!
  const best: LevelBest = newBest
    ? {
        time: result.time,
        medal,
        splits: run.splits.slice(),
        profileVersion: run.profileVersion,
        upgrades: run.upgrades.slice(),
        assisted: run.assisted === true,
      }
    : { ...previous!, medal }
  return {
    save: { ...save, coins: save.coins + medalCoins, levels: { ...save.levels, [key]: best } },
    previous,
    medalCoins,
    newBest,
    delta: previous ? result.time - previous.time : null,
  }
}
