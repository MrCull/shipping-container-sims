/**
 * Sound effects (TT-21): the repo's existing samples (container landed, vessel
 * horn on arrival and departure, scenario-complete chime). No music. Every sound
 * is scaled by one master gain (the shared volume and mute, `stores/audio.ts`);
 * at gain 0 nothing is created. Audio elements are created lazily, and playback
 * is throttled by speed (`modules/cues.ts`). A blocked or failing
 * play() is swallowed: sound is never worth an error.
 */
import { scaleGain } from '@/stores/audio'
import { SoundThrottle, type Cue, type CueKind } from './cues'

export const cueUrls = {
  landed: new URL('../assets/sounds/container-landed.mp3', import.meta.url).href,
  hornLarge: new URL('../assets/sounds/ship-horn-large.mp3', import.meta.url).href,
  hornSmall: new URL('../assets/sounds/ship-horn-small.mp3', import.meta.url).href,
  approach: new URL('../assets/sounds/Vessel-approach.wav', import.meta.url).href,
  departure: new URL('../assets/sounds/Vessel-departure.wav', import.meta.url).href,
  complete: new URL('../assets/sounds/scenario-complete.mp3', import.meta.url).href,
}

const LOG_CAP = 200

type CueSample = keyof typeof cueUrls

export interface PlayedSound {
  kind: CueKind
  large: boolean
  simT: number
}

export class SoundPlayer {
  private active = new Set<{ audio: HTMLAudioElement; base: number; sample: CueSample }>()
  /** `masterGain` reads the shared effects gain: master volume times effects level, 0 while muted. */
  constructor(
    private masterGain: () => number = () => 1,
    private enabled: (sample: CueSample) => boolean = () => true,
  ) {}

  private throttle = new SoundThrottle()
  private log: PlayedSound[] = []
  private played = 0

  /** Play the sound of a cue unless throttled. Returns whether it played. */
  play(cue: Cue, speed: number, nowMs: number): boolean {
    if (cue.kind === 'departed') return false // banner only
    const sample = cue.kind === 'horn' ? (cue.large ? 'hornLarge' : 'hornSmall') : cue.kind
    const wash = cue.kind === 'horn' ? (cue.leaving ? 'departure' : 'approach') : undefined
    if (this.masterGain() <= 0 || (!this.enabled(sample) && !(wash && this.enabled(wash)))) return false
    if (!this.throttle.allow(cue.kind, speed, nowMs)) return false
    this.played++
    this.log.push({ kind: cue.kind, large: !!cue.large, simT: cue.t })
    if (this.log.length > LOG_CAP) this.log.shift()
    if (this.enabled(sample)) this.start(sample, cue.kind === 'landed' ? 0.35 : 0.5)
    if (wash && this.enabled(wash)) this.start(wash, 0.28)
    return true
  }

  private start(sample: CueSample, base: number): void {
    try {
      const audio = new Audio(cueUrls[sample])
      const entry = { audio, sample, base }
      audio.volume = scaleGain(entry.base, this.masterGain())
      this.active.add(entry)
      const done = () => this.active.delete(entry)
      audio.onended = done
      void audio.play().catch(done)
    } catch {
      // no audio support
    }
  }

  /** The master gain changed: retune the sounds still playing. */
  applyGain(): void {
    const gain = this.masterGain()
    for (const entry of this.active) {
      if (!this.enabled(entry.sample)) {
        entry.audio.pause()
        this.active.delete(entry)
      } else entry.audio.volume = scaleGain(entry.base, gain)
    }
  }

  /** Dev/test view: how many sounds played and the most recent ones. */
  stats(): { played: number; recent: PlayedSound[] } {
    return { played: this.played, recent: [...this.log] }
  }

  reset(): void {
    this.throttle.reset()
    this.log = []
    this.played = 0
  }
}
