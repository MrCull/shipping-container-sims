/**
 * Lock & Load settings (LL11): the player's choices, kept in the save so export and import carry them. Pure: the
 * store reads them, the settings card writes them through `updateSettings`.
 */
import type { HandlingProfile } from '../types/engine'
import type { ControlScheme } from './controls'
import { ARCADE_V1 } from './engine'
import { GUIDANCE_SETTINGS, type GuidanceSetting } from './guidance'
import { VIEW_MODES, type ViewMode } from './viewLayout'

/** Which thumb does the fine work: `right` keeps the stick (or trolley slider) under the left thumb. */
export type Handed = 'right' | 'left'
export type Side = 'left' | 'right'

export interface Settings {
  scheme: ControlScheme
  handed: Handed
  haptics: boolean
  /** Accessibility assist: damps the load's swing (full crane speed); personal bests set with it are tagged assisted. */
  steadyHands: boolean
  guidance: GuidanceSetting
  /** The camera a level opens with. */
  camera: ViewMode
}

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  scheme: 'joystick',
  handed: 'right',
  haptics: true,
  steadyHands: false,
  guidance: 'full',
  camera: 'split',
}

/** Steady hands multiplies the pendulum damping by this: the load settles in about a third of the time, while the
 * trolley and hoist keep their full speed. */
export const STEADY_HANDS_DAMPING = 3

const pick = <T>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback)
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback)

/** Settings from parsed JSON: each valid field is kept, anything missing or junk takes its default. */
export function cleanSettings(raw: unknown): Settings {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const d = DEFAULT_SETTINGS
  return {
    scheme: pick<ControlScheme>(r.scheme, ['joystick', 'sliders'], d.scheme),
    handed: pick<Handed>(r.handed, ['right', 'left'], d.handed),
    haptics: bool(r.haptics, d.haptics),
    steadyHands: bool(r.steadyHands, d.steadyHands),
    guidance: pick(r.guidance, GUIDANCE_SETTINGS, d.guidance),
    camera: pick(r.camera, VIEW_MODES, d.camera),
  }
}

/** A save with some settings changed (any object holding `settings`). */
export function updateSettings<T extends { settings: Settings }>(save: T, change: Partial<Settings>): T {
  return { ...save, settings: { ...save.settings, ...change } }
}

/** Where each control sits: the joystick pad and the trolley and hoist sliders. The bay plan stays top left in both
 * layouts (on the right it would cover the cab view's height gauge). */
export interface ControlPlacement {
  stick: Side
  trolley: Side
  hoist: Side
}

const flip = (s: Side): Side => (s === 'left' ? 'right' : 'left')

/** The control layout for a handedness; left-handed mirrors every control. */
export function controlPlacement(handed: Handed): ControlPlacement {
  const right: ControlPlacement = { stick: 'left', trolley: 'left', hoist: 'right' }
  if (handed === 'right') return right
  return { stick: flip(right.stick), trolley: flip(right.trolley), hoist: flip(right.hoist) }
}

/** The handling profile a level is played with: the stock arcade profile, or with steady hands the same profile
 * with a stronger swing damping (same speeds and accelerations). */
export function steadyProfile(on: boolean, base: Readonly<HandlingProfile> = ARCADE_V1): Readonly<HandlingProfile> {
  return on ? { ...base, damping: base.damping * STEADY_HANDS_DAMPING } : base
}
