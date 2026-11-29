/**
 * Lock & Load sound design (LL10, #412), pure: which cue each engine event plays (`cuesFor`), the haptic pattern
 * (`hapticFor`), the live motor targets (`motorTargets`), the music loop (`musicStep`) and its layer targets for a
 * clean streak (`musicLayerTargets`). Every level here is a relative sound gain: the player
 * (composables/useLockAndLoadAudio.ts) plays them into a bus that follows the shared gain helpers, so the sliders
 * and mute govern every sound. No Web Audio, DOM, timers or randomness of its own: the caller injects `rand`.
 * Sound values follow the prototype's `sound` module (docs/prototypes/lock-and-load/).
 */
import type { ShiftEvent, ShiftState } from '../types/engine'
import { ARCADE_V1, HARD_LOADED } from './engine'

/** Recorded samples in `assets/audio/` (sources in `assets/audio/README.md`). */
export type SampleName = 'twistlock' | 'thud' | 'ambience'

export type Wave = 'sine' | 'triangle' | 'square' | 'sawtooth' | 'noise'

/** One synthesised voice: an oscillator (or band of noise) ramping `f0` to `f1`, with an attack and a decay. */
export interface ToneLayer {
  kind: 'tone'
  wave: Wave
  f0: number
  f1: number
  /** Seconds from the cue start, and the length. */
  delay: number
  dur: number
  /** Relative sound gain at the peak. */
  vol: number
  /** Attack (s), 6 ms by default; `hold` keeps the peak until `dur - hold` then fades (the horn). */
  attack?: number
  hold?: number
  filter?: { type: 'lowpass' | 'highpass' | 'bandpass'; freq: number; q?: number }
}

/** One recorded sample at a playback rate (pitch) and relative gain. */
export interface SampleLayer {
  kind: 'sample'
  sample: SampleName
  delay: number
  vol: number
  rate: number
}

export type Layer = ToneLayer | SampleLayer

export type CueName = 'clunk' | 'thud' | 'knock' | 'impact' | 'scrape' | 'chime' | 'coins' | 'horn' | 'fanfare' | 'brake' | 'rumble'

export interface Cue {
  name: CueName
  layers: Layer[]
}

/** MIDI note to Hz. */
export function mtof(m: number): number {
  return 440 * Math.pow(2, (m - 69) / 12)
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

function tone(wave: Wave, f0: number, f1: number, vol: number, dur: number, delay = 0, extra: Partial<ToneLayer> = {}): ToneLayer {
  return { kind: 'tone', wave, f0, f1, vol, dur, delay, ...extra }
}

/** A sample with random pitch (rate within +-6%) and level (within +-10%). */
function sample(name: SampleName, vol: number, rand: () => number, rate = 1, delay = 0): SampleLayer {
  return { kind: 'sample', sample: name, delay, vol: vol * (0.9 + 0.2 * rand()), rate: rate * (0.94 + 0.12 * rand()) }
}

/** The twistlock clunk: the metal hit sample, a short band-passed clank and the hydraulic hiss after it. */
function clunk(rand: () => number, unlock: boolean): Cue {
  return {
    name: 'clunk',
    layers: [
      sample('twistlock', 0.55, rand, unlock ? 1.08 : 1),
      tone('noise', 1800, 1700, 0.25, 0.09, 0, { filter: { type: 'bandpass', freq: 1800, q: 4 } }),
      tone('noise', 6000, 5000, 0.08, 0.3, 0.12, { filter: { type: 'highpass', freq: 3000 } }),
    ],
  }
}

/** Landing speed (m/s) to a 0..1 strength: 0 at rest, 1 at a hard impact. */
export function strength(speed: number): number {
  return clamp01(speed / HARD_LOADED)
}

function thud(speed: number, rand: () => number): Cue {
  const v = strength(speed)
  return {
    name: 'thud',
    layers: [
      sample('thud', 0.2 + 0.6 * v, rand, 1 - 0.1 * v),
      tone('sine', 90, 40, 0.1 + 0.25 * v, 0.3),
    ],
  }
}

/**
 * A metal crash (#402: the owner wanted the hard impact to sound like a crash or bang, not a clang). Four layers,
 * all scaled by `v` (0 a light touch, 1 the hardest hit): a punchy low thump (sine sweeping down), the recorded
 * thud pitched down, a noise burst whose low-pass opens with `v` (the crack) and an inharmonic ring of a steel box
 * (four partials, longer the harder). A light contact is mostly thump and thud: a knock. `hard` adds a short
 * rattle after the hit (the box and spreader shaking). Every layer ends within 0.8 s.
 */
function crashLayers(v: number, rand: () => number, hard: boolean): Layer[] {
  const ring = [311, 487, 742, 1187].map((f, i) =>
    tone('sine', f * (0.98 + 0.04 * rand()), f * 0.97, (0.03 + 0.07 * v) * (1 - i * 0.15), 0.25 + 0.45 * v, 0.005),
  )
  return [
    tone('sine', 120, 38, 0.1 + 0.3 * v, 0.2 + 0.15 * v, 0, { attack: 0.002 }),
    sample('thud', 0.12 + 0.22 * v, rand, 0.9 - 0.15 * v),
    tone('noise', 1000, 800, 0.05 + 0.2 * v, 0.06 + 0.12 * v, 0, { attack: 0.001, filter: { type: 'lowpass', freq: 1200 + 3000 * v } }),
    ...ring,
    ...(hard ? [tone('noise', 1600, 1400, 0.1, 0.18, 0.07, { filter: { type: 'bandpass', freq: 1600, q: 1.5 } })] : []),
  ]
}

/** A hard impact's crash strength: 0.75 at the hard-impact speed, full at twice it. */
export function impactStrength(speed: number): number {
  return 0.75 + 0.25 * clamp01(speed / HARD_LOADED - 1)
}

/** The Perfect chime: a rising arpeggio whose root climbs two semitones per link of the chain (capped at 7). */
function chime(chain: number): Cue {
  const base = 72 + Math.min(Math.max(chain, 1) - 1, 6) * 2
  return {
    name: 'chime',
    layers: [
      ...[0, 4, 7, 12].map((d, i) => tone('triangle', mtof(base + d), mtof(base + d), 0.16, 0.35, i * 0.055)),
      tone('sine', mtof(base + 24), mtof(base + 24), 0.06, 0.8, 0.22),
    ],
  }
}

const MEDAL_RANK = { bronze: 0, silver: 1, gold: 2, master: 3 } as const

/**
 * The cues an engine event plays, in order. `rand` (0..1) gives the random pitch and level of the samples and the
 * detune of the clang partials.
 */
export function cuesFor(e: ShiftEvent, rand: () => number): Cue[] {
  switch (e.type) {
    case 'lock':
      return [clunk(rand, false)]
    case 'unlock':
      return [clunk(rand, true)]
    case 'landed':
      return e.speed < 0.05 ? [] : [thud(e.speed, rand)]
    case 'contact':
      return [{ name: 'knock', layers: crashLayers(strength(e.speed) * 0.8, rand, false) }]
    case 'hardImpact':
      return [{ name: 'impact', layers: crashLayers(impactStrength(e.speed), rand, true) }]
    case 'drag':
      return [{ name: 'scrape', layers: [tone('noise', 900, 600, 0.12, 0.25, 0, { filter: { type: 'bandpass', freq: 800, q: 3 } })] }]
    case 'perfect':
      return [chime(e.chain)]
    case 'moveComplete': {
      const notes = e.clean ? [1319, 1760, 2093] : [1319, 1760]
      return [{ name: 'coins', layers: notes.map((f, i) => tone('triangle', f, f, 0.08, 0.12, i * 0.06)) }]
    }
    case 'levelComplete': {
      const horn = [98, 147].map((f) =>
        tone('sawtooth', f, f, 0.16, 1.7, 0.3, { attack: 0.15, hold: 0.4, filter: { type: 'lowpass', freq: 420 } }),
      )
      const notes = [60, 64, 67, 72, 76, 79].slice(0, 3 + MEDAL_RANK[e.result.medal])
      const fanfare = notes.map((m, i) => tone('triangle', mtof(m), mtof(m), 0.15, 0.4, 0.05 + i * 0.09))
      return [
        { name: 'horn', layers: horn },
        { name: 'fanfare', layers: fanfare },
      ]
    }
    case 'truckArrived':
      return [{ name: 'brake', layers: [tone('noise', 3200, 1600, 0.1, 0.35, 0, { filter: { type: 'bandpass', freq: 2400, q: 1.2 } })] }]
    case 'truckLeft':
      return [{ name: 'rumble', layers: [tone('sawtooth', 70, 120, 0.08, 0.8, 0, { attack: 0.2, filter: { type: 'lowpass', freq: 400 } })] }]
  }
}

/** The loudest the cue's layers sum to (relative gain): what the level tests compare. */
export function cuePeak(c: Cue): number {
  return c.layers.reduce((a, l) => a + l.vol, 0)
}

/** Haptics are on unless the player turns them off (the setting is LL11's, #413). */
export const HAPTICS_DEFAULT = true

/** The vibration pattern (ms on, off, on...) for an event, or null for none or with haptics off. */
export function hapticFor(e: ShiftEvent, enabled: boolean): number[] | null {
  if (!enabled) return null
  switch (e.type) {
    case 'lock':
    case 'unlock':
      return [18]
    case 'contact':
      return [30]
    case 'hardImpact':
      return [60, 40, 60]
    case 'perfect':
      return [12, 40, 12]
    default:
      return null
  }
}

/** The motor and hoist whine targets from the crane's speeds and load. */
export interface MotorTargets {
  motorHz: number
  motorVol: number
  filterHz: number
  whineHz: number
  whineVol: number
}

/** The motor and whine targets; silent while paused (the engine holds the speeds). */
export function motorTargets(s: Pick<ShiftState, 'trolleyV' | 'ropeV' | 'load' | 'paused'>): MotorTargets {
  const loaded = s.load !== null
  const on = s.paused ? 0 : 1
  const tr = clamp01(Math.abs(s.trolleyV) / ARCADE_V1.trolleySpeed)
  const ho = clamp01(Math.abs(s.ropeV) / (loaded ? ARCADE_V1.hoistLoaded : ARCADE_V1.hoistEmpty))
  const sp = Math.max(tr, ho)
  return {
    motorHz: 42 + tr * 26 + ho * 34 - (loaded ? 6 : 0),
    motorVol: on * (0.02 + sp * 0.14) * (loaded ? 1.25 : 1),
    filterHz: 300 + sp * 900,
    whineHz: 240 + ho * 420 + tr * 180,
    whineVol: on * (ho * 0.04 + tr * 0.01),
  }
}

/** The clean streak the music reads until LL7 (#409) exposes the real one in the presentation (a number). */
export const FIXED_CLEAN_STREAK = 0

/** Music layer gains (0..1) for a clean streak: the base always, layer 2 from a streak of 2, layer 3 from 4. */
export function musicLayerTargets(streak: number): [number, number, number] {
  return [1, streak >= 2 ? 1 : 0, streak >= 4 ? 1 : 0]
}

/** The music's own level under the `'music'` channel. */
export const MUSIC_GAIN = 0.22
/** 112 bpm in sixteenths; the loop is four bars (I, V, vi, IV in C). */
export const MUSIC_STEP_S = 60 / 112 / 4
export const MUSIC_LOOP_STEPS = 64
/** Seconds for a layer to fade in or back out (a time constant). */
export const MUSIC_FADE_S = 0.4

export interface MusicNote extends ToneLayer {
  layer: 0 | 1 | 2
}

const ROOTS = [48, 43, 45, 41]
const QUAL = [
  [0, 4, 7],
  [0, 4, 7],
  [0, 3, 7],
  [0, 4, 7],
]
const LEAD = [72, 74, 76, 79, 81, 79, 76, 74]

/** The notes of one sixteenth step of the loop: bass, kick and hats (layer 0), arpeggio (1), lead (2). */
export function musicStep(step: number): MusicNote[] {
  const s = ((step % MUSIC_LOOP_STEPS) + MUSIC_LOOP_STEPS) % MUSIC_LOOP_STEPS
  const bar = Math.floor(s / 16)
  const pos = s % 16
  const root = ROOTS[bar]!
  const q = QUAL[bar]!
  const out: MusicNote[] = []
  const add = (layer: 0 | 1 | 2, t: ToneLayer) => out.push({ ...t, layer })
  if (pos % 4 === 0) {
    const f = mtof(root - 12 + (pos === 8 ? 12 : 0))
    add(0, tone('triangle', f, f, 0.5, 0.28))
  }
  if (pos === 0 || pos === 8) add(0, tone('sine', 120, 45, 0.55, 0.16))
  if (pos % 2 === 1) add(0, tone('noise', 9000, 8000, pos % 4 === 3 ? 0.12 : 0.06, 0.04, 0, { filter: { type: 'highpass', freq: 7000 } }))
  const arp = [0, 1, 2, 1][pos % 4]!
  const fa = mtof(root + 12 + q[arp]! + (pos >= 8 ? 12 : 0))
  add(1, tone('triangle', fa, fa, 0.13, 0.14))
  if (pos === 0 || pos === 6 || pos === 10 || pos === 12) {
    const fl = mtof(LEAD[(s >> 1) % 8]!)
    add(2, tone('square', fl, fl, 0.05, 0.22))
  }
  return out
}
