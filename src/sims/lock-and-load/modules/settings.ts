/**
 * Lock & Load settings (LL11): the player's choices, kept in the save so export and import carry them. Pure: the
 * store reads them, the settings card writes them through `updateSettings`.
 */
import type { ControlScheme } from './controls'
import { GUIDANCE_SETTINGS, type GuidanceSetting } from './guidance'
import { VIEW_MODES, type ViewMode } from './viewLayout'

/** Which thumb does the fine work: `right` keeps the stick (or trolley slider) under the left thumb. */
export type Handed = 'right' | 'left'
export type Side = 'left' | 'right'

export interface Settings {
  scheme: ControlScheme
  handed: Handed
  haptics: boolean
  /** Accessibility assist: damps the crane input; personal bests set with it are tagged assisted. */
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

/** Steady hands scales every crane axis by this. */
export const STEADY_HANDS_GAIN = 0.6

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

/** Where each control sits: the joystick pad, the trolley and hoist sliders, and the bay plan (on the stick's side,
 * above the drag area). */
export interface ControlPlacement {
  stick: Side
  trolley: Side
  hoist: Side
  plan: Side
}

const flip = (s: Side): Side => (s === 'left' ? 'right' : 'left')

/** The control layout for a handedness; left-handed mirrors every control. */
export function controlPlacement(handed: Handed): ControlPlacement {
  const right: ControlPlacement = { stick: 'left', trolley: 'left', hoist: 'right', plan: 'left' }
  if (handed === 'right') return right
  return { stick: flip(right.stick), trolley: flip(right.trolley), hoist: flip(right.hoist), plan: flip(right.plan) }
}

/** The crane axes after the steady hands damping. */
export function steadyAxes(axes: { trolley: number; hoist: number }, on: boolean): { trolley: number; hoist: number } {
  return on ? { trolley: axes.trolley * STEADY_HANDS_GAIN, hoist: axes.hoist * STEADY_HANDS_GAIN } : axes
}
