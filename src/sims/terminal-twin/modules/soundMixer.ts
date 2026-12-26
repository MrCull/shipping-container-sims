/**
 * Sound mixer (#125, spec #116): the pure core of positional sound. Each frame it maps the camera position and the
 * active sound sources (a machine's position and motion state) to voices with gains: distance attenuation, at most
 * `MAX_VOICES` voices (the loudest, ties by id), none for sources whose motion does not call for the sound.
 * It owns no audio and no state; `positionalSound.ts` plays the voices through Web Audio.
 */

export type SoundKind =
  | 'ascWarning'
  | 'stsWarning'
  | 'hoistUp'
  | 'hoistDown'
  | 'carrier'
  | 'vessel'
  | 'reefer'
  | 'shipLanding'
  | 'release'
  | 'twistlock'
  | 'landingThud'
  | 'reverseBeeper'
  | 'truckIdle'
  | 'truckEngine'
  | 'airBrake'
  | 'harbourAmbience'
  | 'gullCall'
  | 'gullCry'
/**
 * What a machine is doing, as far as sound goes. `gantrying` = travelling along its rails, `working` = trolley or
 * hoist moving; `locking`, `unlocking`, `landing` and `braking` are short one-shot moments; `driving`/`reversing`
 * are vehicles under way.
 */
export type MotionState = 'raising' | 'lowering' | 'idle' | 'working' | 'gantrying' | 'driving' | 'reversing' | 'locking' | 'unlocking' | 'landing' | 'braking' | 'calling' | 'crying'
/** `harbour` and `gull` are the scene's own ambience sources: not machines, not positional. */
export type MachineKind = 'sts' | 'asc' | 'shc' | 'truck' | 'harbour' | 'reefer' | 'vessel' | 'gull'

export interface SoundSource {
  /** Machine id (unique per scene). */
  id: string
  machine: MachineKind
  /** World position of the sound's origin (m). */
  x: number
  y: number
  z: number
  motion: MotionState
}

export interface Vec3 {
  x: number
  y: number
  z: number
}

export interface Voice {
  /** Stable identity (`<sound>:<source id>`): a voice with the same key in two frames is the same voice. */
  key: string
  sound: SoundKind
  sourceId: string
  /** 0..1 before the master gain. */
  gain: number
}

export interface SoundProfile {
  /** Motion states in which the machine makes this sound, by machine kind. */
  when: Partial<Record<MachineKind, readonly MotionState[]>>
  /** Distance (m) where geometric spreading costs 3 dB. */
  refDistanceM: number
  /** Silent from this distance on (m). */
  maxDistanceM: number
  /** Level at the source. */
  level: number
  /** Loops while its state lasts (true) or plays once from its start (false). */
  loop: boolean
  /** False = the same level everywhere (ambience), never cut by the voice cap. */
  positional?: false
}

export const SOUND_PROFILES: Record<SoundKind, SoundProfile> = {
  ascWarning: { when: { asc: ['gantrying'] }, refDistanceM: 36, maxDistanceM: 180, level: 0.32, loop: true },
  stsWarning: { when: { sts: ['gantrying'] }, refDistanceM: 48, maxDistanceM: 250, level: 0.4, loop: true },
  hoistUp: { when: { asc: ['raising'], sts: ['raising'] }, refDistanceM: 24, maxDistanceM: 135, level: 0.24, loop: false },
  hoistDown: { when: { asc: ['lowering'], sts: ['lowering'] }, refDistanceM: 24, maxDistanceM: 135, level: 0.22, loop: false },
  carrier: { when: { shc: ['driving'] }, refDistanceM: 24, maxDistanceM: 175, level: 0.32, loop: true },
  vessel: { when: { vessel: ['idle'] }, refDistanceM: 55, maxDistanceM: 300, level: 0.22, loop: true },
  reefer: { when: { reefer: ['idle'] }, refDistanceM: 9, maxDistanceM: 55, level: 0.2, loop: true },
  twistlock: { when: { sts: ['locking'], asc: ['locking'], shc: ['locking'] }, refDistanceM: 18, maxDistanceM: 160, level: 0.56, loop: false },
  release: { when: { sts: ['unlocking'], asc: ['unlocking'], shc: ['unlocking'] }, refDistanceM: 18, maxDistanceM: 160, level: 0.35, loop: false },
  shipLanding: { when: { sts: ['landing'] }, refDistanceM: 28, maxDistanceM: 250, level: 0.72, loop: false },
  landingThud: { when: { asc: ['landing'], shc: ['landing'] }, refDistanceM: 22, maxDistanceM: 200, level: 0.65, loop: false },
  reverseBeeper: { when: { shc: ['reversing'], truck: ['reversing'] }, refDistanceM: 12, maxDistanceM: 130, level: 0.26, loop: true },
  truckIdle: { when: { truck: ['idle'] }, refDistanceM: 30, maxDistanceM: 220, level: 0.42, loop: true },
  truckEngine: { when: { truck: ['driving'] }, refDistanceM: 30, maxDistanceM: 220, level: 0.65, loop: true },
  airBrake: { when: { truck: ['braking'] }, refDistanceM: 16, maxDistanceM: 100, level: 0.38, loop: false },
  harbourAmbience: { when: { harbour: ['idle'] }, refDistanceM: 0, maxDistanceM: Infinity, level: 0.085, loop: true, positional: false },
  gullCall: { when: { gull: ['calling'] }, refDistanceM: 0, maxDistanceM: Infinity, level: 0.18, loop: false, positional: false },
  gullCry: { when: { gull: ['crying'] }, refDistanceM: 0, maxDistanceM: Infinity, level: 0.18, loop: false, positional: false },
}

/** Voices playing at once, at most. */
export const MAX_VOICES = 12
/** Quieter than this is not worth a voice. */
const MIN_GAIN = 0.001

/** Smooth inverse-distance rolloff with a soft cutoff, including as the camera passes directly overhead. */
export function attenuate(profile: SoundProfile, distanceM: number): number {
  if (profile.positional === false) return profile.level
  if (distanceM >= profile.maxDistanceM) return 0
  const t = distanceM / profile.maxDistanceM
  const fade = 1 - t * t * (3 - 2 * t)
  return profile.level * fade / Math.hypot(1, distanceM / profile.refDistanceM)
}

export function isTravelWarning(sound: SoundKind): boolean {
  return sound === 'ascWarning' || sound === 'stsWarning'
}

export function mixSources(camera: Vec3, sources: readonly SoundSource[], opts: { maxVoices?: number; enabled?: (sound: SoundKind) => boolean } = {}): Voice[] {
  const voices: Voice[] = []
  const ambient: Voice[] = []
  for (const s of sources) {
    for (const sound of SOUND_KINDS) {
      const profile = SOUND_PROFILES[sound]
      if (!profile.when[s.machine]?.includes(s.motion)) continue
      if (opts.enabled && !opts.enabled(sound)) continue
      if (profile.positional === false) {
        ambient.push({ key: `${sound}:${s.id}`, sound, sourceId: s.id, gain: profile.level })
        continue
      }
      const gain = attenuate(profile, Math.hypot(s.x - camera.x, s.y - camera.y, s.z - camera.z))
      if (gain >= MIN_GAIN) voices.push({ key: `${sound}:${s.id}`, sound, sourceId: s.id, gain })
    }
  }
  const cap = opts.maxVoices ?? MAX_VOICES
  const kept = ambient.slice(0, cap) // ambience is never crowded out by machines
  // Reserve at most one channel for rail warnings, after distance and user preferences.
  let warning = false
  for (const voice of voices.sort(byLoudness)) {
    if (kept.length >= cap) break
    if (isTravelWarning(voice.sound)) {
      if (warning) continue
      warning = true
    }
    kept.push(voice)
  }
  return kept.sort(byLoudness)
}

const SOUND_KINDS = Object.keys(SOUND_PROFILES) as SoundKind[]
const byLoudness = (a: Voice, b: Voice) => b.gain - a.gain || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)

export interface VoiceDiff {
  start: Voice[]
  stop: Voice[]
  update: Voice[]
}

/** What the playback layer must do to go from last frame's voices to this frame's. */
export function diffVoices(prev: readonly Voice[], next: readonly Voice[]): VoiceDiff {
  const before = new Set(prev.map((v) => v.key))
  const after = new Set(next.map((v) => v.key))
  return {
    start: next.filter((v) => !before.has(v.key)),
    stop: prev.filter((v) => !after.has(v.key)),
    update: next.filter((v) => before.has(v.key)),
  }
}
