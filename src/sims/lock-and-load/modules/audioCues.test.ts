import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  cuePeak,
  cuesFor,
  FIXED_CLEAN_STREAK,
  HAPTICS_DEFAULT,
  hapticFor,
  motorTargets,
  MUSIC_LOOP_STEPS,
  musicLayerTargets,
  musicStep,
  type Cue,
  type Layer,
} from './audioCues'
import type { ShiftEvent } from '../types/engine'

/** Mid-range jitter: random pitch and level at their centre, so levels compare exactly. */
const mid = () => 0.5

function only(e: ShiftEvent): Cue {
  const cues = cuesFor(e, mid)
  expect(cues).toHaveLength(1)
  return cues[0]!
}
const samples = (c: Cue) => c.layers.filter((l): l is Extract<Layer, { kind: 'sample' }> => l.kind === 'sample').map((l) => l.sample)
const topHz = (c: Cue) => Math.max(...c.layers.map((l) => (l.kind === 'tone' ? l.f0 : 0)))

describe('event to sound mapping', () => {
  it('lock and unlock play the twistlock clunk: the metal hit sample plus a hydraulic hiss', () => {
    for (const e of [{ type: 'lock', t: 0, row: 3 }, { type: 'unlock', t: 0, row: 3 }] as ShiftEvent[]) {
      const c = only(e)
      expect(c.name).toBe('clunk')
      expect(samples(c)).toEqual(['twistlock'])
      expect(c.layers.some((l) => l.kind === 'tone' && l.wave === 'noise' && l.filter?.type === 'highpass')).toBe(true)
    }
  })

  it('a landing plays the thud, louder the faster it lands', () => {
    const soft = only({ type: 'landed', t: 0, speed: 0.3, offset: 0, seated: true })
    const hard = only({ type: 'landed', t: 0, speed: 2, offset: 0, seated: true })
    expect(soft.name).toBe('thud')
    expect(samples(soft)).toEqual(['thud'])
    expect(cuePeak(hard)).toBeGreaterThan(cuePeak(soft) * 1.5)
    expect(cuesFor({ type: 'landed', t: 0, speed: 0.01, offset: 0, seated: true }, mid)).toEqual([])
  })

  it('a contact knocks, louder the faster; a hard impact is a crash, louder than any contact, harder the faster', () => {
    const light = only({ type: 'contact', t: 0, speed: 0.3 })
    const firm = only({ type: 'contact', t: 0, speed: 2.3 })
    const impact = only({ type: 'hardImpact', t: 0, speed: 3 })
    const crash = only({ type: 'hardImpact', t: 0, speed: 6 })
    expect(light.name).toBe('knock')
    expect(cuePeak(firm)).toBeGreaterThan(cuePeak(light))
    expect(impact.name).toBe('impact')
    expect(samples(impact)).toContain('thud')
    expect(cuePeak(impact)).toBeGreaterThan(cuePeak(firm))
    expect(cuePeak(crash)).toBeGreaterThan(cuePeak(impact))
    // A crash, not a clang: a low thump under 150 Hz, an open noise burst and a ring; all of it under 0.8 s.
    const tones = crash.layers.filter((l): l is Extract<Layer, { kind: 'tone' }> => l.kind === 'tone')
    expect(tones.some((l) => l.wave === 'sine' && l.f0 < 150 && l.vol >= 0.3)).toBe(true)
    expect(tones.some((l) => l.wave === 'noise' && l.filter?.type === 'lowpass' && l.filter.freq > 3000)).toBe(true)
    expect(tones.filter((l) => l.wave === 'sine' && l.f0 > 300).length).toBeGreaterThanOrEqual(4)
    for (const l of tones) expect(l.delay + l.dur).toBeLessThan(0.8)
    // A light contact is a knock: its ring is quiet next to its thump.
    const lt = light.layers.filter((l): l is Extract<Layer, { kind: 'tone' }> => l.kind === 'tone')
    const ringVol = lt.filter((l) => l.wave === 'sine' && l.f0 > 300).reduce((a, l) => a + l.vol, 0)
    expect(ringVol).toBeLessThan(lt[0]!.vol * 1.5)
  })

  it('a Perfect plays the chime, its pitch rising with the chain', () => {
    const p1 = only({ type: 'perfect', t: 0, chain: 1 })
    const p3 = only({ type: 'perfect', t: 0, chain: 3 })
    expect(p1.name).toBe('chime')
    expect(topHz(p3)).toBeGreaterThan(topHz(p1))
    expect(p1.layers.every((l) => l.kind === 'tone')).toBe(true)
  })

  it('a finished move pays coins; a clean move one coin more', () => {
    const base = { type: 'moveComplete', t: 0, move: 1, perfect: false, kind: 'std' } as const
    const dirty = only({ ...base, clean: false })
    const clean = only({ ...base, clean: true })
    expect(dirty.name).toBe('coins')
    expect(clean.layers.length).toBeGreaterThan(dirty.layers.length)
  })

  it('the level end sounds the ship horn and a fanfare that grows with the medal', () => {
    const end = (medal: 'bronze' | 'master'): Cue[] =>
      cuesFor({ type: 'levelComplete', t: 0, result: { level: 1, time: 3, medal, contacts: 0, hardImpacts: 0, perfects: 0 } }, mid)
    const bronze = end('bronze')
    const master = end('master')
    expect(bronze.map((c) => c.name)).toEqual(['horn', 'fanfare'])
    expect(master[1]!.layers.length).toBeGreaterThan(bronze[1]!.layers.length)
  })

  it('drag scrapes, trucks brake and rumble', () => {
    expect(only({ type: 'drag', t: 0 }).name).toBe('scrape')
    expect(only({ type: 'truckArrived', t: 0 }).name).toBe('brake')
    expect(only({ type: 'truckLeft', t: 0 }).name).toBe('rumble')
  })

  it('samples get random pitch and level within a few percent', () => {
    const e: ShiftEvent = { type: 'lock', t: 0, row: 3 }
    const low = cuesFor(e, () => 0)[0]!.layers.find((l) => l.kind === 'sample')!
    const high = cuesFor(e, () => 0.999)[0]!.layers.find((l) => l.kind === 'sample')!
    expect(low.kind === 'sample' && high.kind === 'sample').toBe(true)
    if (low.kind !== 'sample' || high.kind !== 'sample') return
    expect(high.rate).toBeGreaterThan(low.rate)
    expect(high.rate / low.rate).toBeLessThan(1.2)
    expect(high.vol).toBeGreaterThan(low.vol)
  })

  it('relative levels: the horn and fanfare and impact sit above a soft clunk, and nothing tops 1.5', () => {
    const clunk = cuePeak(only({ type: 'lock', t: 0, row: 3 }))
    const impact = cuePeak(only({ type: 'hardImpact', t: 0, speed: 5 }))
    expect(impact).toBeGreaterThan(clunk)
    const all: ShiftEvent[] = [
      { type: 'lock', t: 0, row: 3 },
      { type: 'landed', t: 0, speed: 9, offset: 0, seated: true },
      { type: 'contact', t: 0, speed: 9 },
      { type: 'hardImpact', t: 0, speed: 9 },
      { type: 'perfect', t: 0, chain: 9 },
      { type: 'drag', t: 0 },
    ]
    for (const e of all) for (const c of cuesFor(e, () => 0.999)) expect(cuePeak(c), c.name).toBeLessThanOrEqual(1.5)
  })
})

describe('haptics', () => {
  it('taps on lock, unlock, contact, hard impact and Perfect, and nothing else', () => {
    const tap = (e: ShiftEvent) => hapticFor(e, true)
    expect(tap({ type: 'lock', t: 0, row: 3 })).not.toBeNull()
    expect(tap({ type: 'unlock', t: 0, row: 3 })).not.toBeNull()
    expect(tap({ type: 'contact', t: 0, speed: 1 })).not.toBeNull()
    expect(tap({ type: 'perfect', t: 0, chain: 1 })).not.toBeNull()
    const hard = tap({ type: 'hardImpact', t: 0, speed: 3 })!
    const soft = tap({ type: 'contact', t: 0, speed: 1 })!
    expect(hard.reduce((a, b) => a + b, 0)).toBeGreaterThan(soft.reduce((a, b) => a + b, 0))
    expect(tap({ type: 'landed', t: 0, speed: 1, offset: 0, seated: true })).toBeNull()
    expect(tap({ type: 'drag', t: 0 })).toBeNull()
  })

  it('is off when the setting is off, and on by default (LL11 owns the setting)', () => {
    expect(HAPTICS_DEFAULT).toBe(true)
    for (const e of [{ type: 'lock', t: 0, row: 3 }, { type: 'hardImpact', t: 0, speed: 3 }, { type: 'perfect', t: 0, chain: 2 }] as ShiftEvent[]) {
      expect(hapticFor(e, false)).toBeNull()
    }
  })
})

describe('music layers', () => {
  it('base alone at streak 0, the second layer from a clean streak of 2, the third from 4', () => {
    expect(musicLayerTargets(0)).toEqual([1, 0, 0])
    expect(musicLayerTargets(1)).toEqual([1, 0, 0])
    expect(musicLayerTargets(2)).toEqual([1, 1, 0])
    expect(musicLayerTargets(3)).toEqual([1, 1, 0])
    expect(musicLayerTargets(4)).toEqual([1, 1, 1])
    expect(musicLayerTargets(9)).toEqual([1, 1, 1])
  })

  it('the streak stub holds the LL7 contract (a number) at 0 until LL7 lands', () => {
    expect(FIXED_CLEAN_STREAK).toBe(0)
  })

  it('the loop plays every layer, and only layer 0 on the downbeat bass', () => {
    const layers = new Set<number>()
    for (let s = 0; s < MUSIC_LOOP_STEPS; s++) for (const n of musicStep(s)) layers.add(n.layer)
    expect([...layers].sort()).toEqual([0, 1, 2])
    expect(musicStep(MUSIC_LOOP_STEPS + 5)).toEqual(musicStep(5))
  })
})

describe('motor', () => {
  const idle = { trolleyV: 0, ropeV: 0, load: null, paused: false }
  it('idles low and quiet, and rises in pitch and level with trolley and hoist speed', () => {
    const a = motorTargets(idle)
    const b = motorTargets({ ...idle, trolleyV: 7 })
    const c = motorTargets({ ...idle, trolleyV: 7, ropeV: -4.6 })
    expect(b.motorHz).toBeGreaterThan(a.motorHz)
    expect(c.motorHz).toBeGreaterThan(b.motorHz)
    expect(b.motorVol).toBeGreaterThan(a.motorVol)
    expect(c.whineVol).toBeGreaterThan(b.whineVol)
  })
  it('a load drops the pitch and raises the level', () => {
    const empty = motorTargets({ ...idle, trolleyV: 3, ropeV: 1 })
    const loaded = motorTargets({ ...idle, trolleyV: 3, ropeV: 1, load: { kind: 'std' } })
    expect(loaded.motorHz).toBeLessThan(empty.motorHz)
    expect(loaded.motorVol).toBeGreaterThan(empty.motorVol)
  })
  it('falls silent while paused', () => {
    const m = motorTargets({ ...idle, trolleyV: 7, ropeV: 3, paused: true })
    expect(m.motorVol).toBe(0)
    expect(m.whineVol).toBe(0)
  })
})

describe('audio purity and gain guardrail', () => {
  const strip = (f: string) =>
    readFileSync(new URL(f, import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '')
  it('the cue module imports no DOM, timers, Three.js, Web Audio or Math.random', () => {
    expect(strip('./audioCues.ts')).not.toMatch(
      /from 'three'|Date\.now|performance\.now|setTimeout|setInterval|requestAnimationFrame|\bwindow\.|\bdocument\.|AudioContext|Math\.random/,
    )
  })
  it('the player sets no fixed volume: both buses follow the shared gain helpers', () => {
    const src = strip('../composables/useLockAndLoadAudio.ts')
    expect(src).toMatch(/followMasterGain\([^)]*'sfx'\)/)
    expect(src).toMatch(/followMasterGain\([^)]*'music'\)/)
    expect(src).not.toMatch(/new Audio\(|\.volume\s*=[^=]/)
  })
})
