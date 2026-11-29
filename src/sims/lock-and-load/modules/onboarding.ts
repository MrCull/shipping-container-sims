/**
 * Lock & Load onboarding (LL9, #411), presentation layer, pure: one animated thumb hint per new control as its level
 * introduces it (level 1 the hoist then Unlock, level 2 the trolley then the travel flick, level 3 Lock), each gone once the
 * action has been done. No text pages: the hint is a gesture with one short line. The store folds the live engine
 * state into the learned set every frame (`learn`) and asks `thumbHint` what to show.
 */
import type { LevelData, ShiftState } from '../types/engine'
import { lockOption } from './engine'
import { S } from './strings'

export type Control = 'hoist' | 'unlock' | 'trolley' | 'flick' | 'lock'

/** The controls each level introduces, in the order their hints show. */
export const LEVEL_CONTROLS: Readonly<Record<number, readonly Control[]>> = {
  1: ['hoist', 'unlock'],
  2: ['trolley', 'flick'],
  3: ['lock'],
}

/** The gesture the thumb animates: drag down, push sideways, flick up, tap the Lock button. */
export type Gesture = 'down' | 'side' | 'flick' | 'tap'

export interface ThumbHint {
  control: Control
  gesture: Gesture
  text: string
}

const HINTS: Record<Control, Omit<ThumbHint, 'control'>> = {
  hoist: { gesture: 'down', text: S.thumbHoist },
  trolley: { gesture: 'side', text: S.thumbTrolley },
  flick: { gesture: 'flick', text: S.thumbFlick },
  lock: { gesture: 'tap', text: S.thumbLock },
  unlock: { gesture: 'tap', text: S.thumbUnlock },
}

/** The controls done so far, from the live state: hoist or trolley input, a travel move, a lock or unlock under way. Returns
 * the same set when nothing new was learned. */
export function learn(learned: ReadonlySet<Control>, state: ShiftState): ReadonlySet<Control> {
  const now: Control[] = []
  if (state.input.hoist !== 0) now.push('hoist')
  if (state.input.trolley !== 0) now.push('trolley')
  if (state.auto?.target === 'travel') now.push('flick')
  if (state.twistlock?.action === 'lock') now.push('lock')
  if (state.twistlock?.action === 'unlock') now.push('unlock')
  const fresh = now.filter((c) => !learned.has(c))
  return fresh.length ? new Set([...learned, ...fresh]) : learned
}

/** The hint to show now: the level's first control not yet done, or null. Lock's hint waits for the Lock button
 * (shown only when locking is legal), Unlock's for the Unlock button; no hint shows while paused or once the level is done. */
export function thumbHint(level: LevelData, state: ShiftState, learned: ReadonlySet<Control>): ThumbHint | null {
  if (state.paused || state.done) return null
  const control = (LEVEL_CONTROLS[level.n] ?? []).find((c) => !learned.has(c))
  if (!control) return null
  if ((control === 'lock' || control === 'unlock') && lockOption(state, level) !== control) return null
  return { control, ...HINTS[control] }
}
