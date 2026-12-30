/**
 * Positional sound playback (#125): a thin Web Audio layer over the sound mixer. Each frame `update` takes the camera
 * and the sound sources, asks `mixSources` for the voices, and starts, retunes and stops looping buffer voices to
 * match. Every voice goes through one master gain node set from the shared volume and mute (`stores/audio.ts`); at
 * master gain 0 all voices are stopped and no AudioContext is created. A blocked or failing context is swallowed:
 * sound is never worth an error.
 */
import { BEACON_PERIOD_MS, beaconFlashOn } from './gantryBeacons'
import { diffVoices, isTravelWarning, mixSources, SOUND_PROFILES, type SoundKind, type SoundSource, type Vec3, type Voice } from './soundMixer'

export const positionalUrls: Record<SoundKind, string> = {
  // Source recordings and edits are credited in public/credits/terminal-twin*.txt.
  ascWarning: new URL('../assets/sounds/Dortmund-warning.wav', import.meta.url).href,
  stsWarning: new URL('../assets/sounds/Rauma-warning.wav', import.meta.url).href,
  hoistUp: new URL('../assets/sounds/Hoist-take-up.wav', import.meta.url).href,
  hoistDown: new URL('../assets/sounds/Hoist-pay-out.wav', import.meta.url).href,
  truckIdle: new URL('../assets/sounds/gdynia-idle.wav', import.meta.url).href,
  truckEngine: new URL('../assets/sounds/gdynia-drive.wav', import.meta.url).href,
  twistlock: new URL('../assets/sounds/Dockside-latch.wav', import.meta.url).href,
  release: new URL('../assets/sounds/Dockside-release.wav', import.meta.url).href,
  landingThud: new URL('../assets/sounds/Landing-square.wav', import.meta.url).href,
  shipLanding: new URL('../assets/sounds/Landing-heavy.wav', import.meta.url).href,
  reverseBeeper: new URL('../assets/sounds/Dockside-pulse.wav', import.meta.url).href,
  airBrake: new URL('../assets/sounds/Queue-release.wav', import.meta.url).href,
  carrier: new URL('../assets/sounds/SHC-carry.wav', import.meta.url).href,
  reefer: new URL('../assets/sounds/Cooler-air.wav', import.meta.url).href,
  vessel: new URL('../assets/sounds/Vessel-berth.wav', import.meta.url).href,
  harbourAmbience: new URL('../assets/sounds/Dockside-basin.wav', import.meta.url).href,
  gullCall: new URL('../assets/sounds/gull-call.mp3', import.meta.url).href,
}
const ALL_SOUNDS = Object.keys(positionalUrls) as SoundKind[]

/** The parts of an AudioContext this layer uses (a fake stands in for it in tests). */
export interface AudioContextLike {
  readonly currentTime: number
  readonly state: string
  readonly destination: unknown
  createGain(): GainNode
  createBufferSource(): AudioBufferSourceNode
  decodeAudioData?(data: ArrayBuffer): Promise<AudioBuffer>
  resume(): Promise<void>
  close(): Promise<void>
}

export interface PositionalSoundOptions {
  enabled?: (sound: SoundKind) => boolean
  createContext?: () => AudioContextLike
  loadBuffer?: (ctx: AudioContextLike, sound: SoundKind) => Promise<AudioBuffer>
}

interface Running {
  voice: Voice
  source: AudioBufferSourceNode
  gain: GainNode
}

/** Time constant (s) of gain changes: smooth enough to avoid zipper noise and clicks, quick enough to follow the camera. */
const SMOOTH_S = 0.04

/** Input that counts as a user gesture for a finger, a mouse and a keyboard. A touch `pointerdown` does not. */
const GESTURES = ['pointerup', 'touchend', 'keydown'] as const

function defaultCreateContext(): AudioContextLike {
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
  return new Ctor() as unknown as AudioContextLike
}

async function defaultLoadBuffer(ctx: AudioContextLike, sound: SoundKind): Promise<AudioBuffer> {
  const res = await fetch(positionalUrls[sound])
  const clip = await ctx.decodeAudioData!(await res.arrayBuffer())
  if (!isTravelWarning(sound)) return clip
  // Leave space after the pulses. One Web Audio loop spans three amber flashes at any sim speed.
  const length = Math.round(clip.sampleRate * 3 * BEACON_PERIOD_MS / 1000)
  if (clip.length >= length) return clip
  const loop = new AudioBuffer({ length, sampleRate: clip.sampleRate, numberOfChannels: clip.numberOfChannels })
  for (let i = 0; i < clip.numberOfChannels; i++) loop.getChannelData(i).set(clip.getChannelData(i))
  return loop
}

/** Stable per-key start offset (0..1 of the loop) so machines do not beep in lockstep. */
function phaseOf(key: string): number {
  let h = 0
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0
  return (h % 1000) / 1000
}

export class PositionalSound {
  private ctx: AudioContextLike | null = null
  private master: GainNode | null = null
  private buffers = new Map<SoundKind, AudioBuffer>()
  private loading = new Set<SoundKind>()
  private running = new Map<string, Running>()
  private disposed = false
  /** The page came back from the background since the context was made, so the context may be silent for good. */
  private stale = false

  /** `masterGain` reads the shared effects gain: master volume times effects level, 0 while muted. */
  constructor(
    private masterGain: () => number,
    private opts: PositionalSoundOptions = {},
  ) {}

  private clampedGain(): number {
    const g = this.masterGain()
    return Number.isFinite(g) ? Math.min(1, Math.max(0, g)) : 0
  }

  /** The master gain changed: retune the master node. Voices stop on the next `update` when it reached 0. */
  applyGain(): void {
    if (this.master) this.master.gain.value = this.clampedGain()
  }

  private ensureContext(): AudioContextLike | null {
    if (this.ctx) return this.ctx
    try {
      const ctx = (this.opts.createContext ?? defaultCreateContext)()
      const master = ctx.createGain()
      master.gain.value = this.clampedGain()
      master.connect(ctx.destination as AudioNode)
      this.ctx = ctx
      this.master = master
      this.stale = false
    } catch {
      return null // no audio support
    }
    for (const sound of ALL_SOUNDS) this.load(this.ctx, sound) // small files: ready before a short one-shot needs them
    return this.ctx
  }

  private load(ctx: AudioContextLike, sound: SoundKind): void {
    if (this.buffers.has(sound) || this.loading.has(sound)) return
    this.loading.add(sound)
    ;(this.opts.loadBuffer ?? defaultLoadBuffer)(ctx, sound).then(
      (buffer) => {
        this.loading.delete(sound)
        if (!this.disposed) this.buffers.set(sound, buffer)
      },
      () => this.loading.delete(sound), // keep silent; the next frame retries
    )
  }

  /** Play what the mixer says for this frame. Cheap when nothing sounds: no voices, no work beyond the mix. */
  update(camera: Vec3, sources: readonly SoundSource[]): void {
    if (this.disposed) return
    if (this.clampedGain() <= 0) {
      this.stopAll()
      return
    }
    const voices = mixSources(camera, sources, { enabled: this.opts.enabled })
    if (voices.length === 0 && this.running.size === 0) return
    const ctx = this.ensureContext()
    if (!ctx || !this.master) return
    this.resume(ctx)
    const diff = diffVoices([...this.running.values()].map((r) => r.voice), voices)
    for (const v of diff.stop) this.stop(v.key)
    for (const v of diff.start) {
      const buffer = this.buffers.get(v.sound)
      if (!buffer) this.load(ctx, v.sound)
      else {
        const afterImpact = v.sound === 'release' && voices.some(other =>
          other.sourceId === v.sourceId && (other.sound === 'landingThud' || other.sound === 'shipLanding'))
        this.start(ctx, buffer, v, afterImpact ? 0.16 : 0)
      }
    }
    for (const v of diff.update) this.retune(ctx, v)
  }

  /** iOS adds the state 'interrupted' (another app took the audio): it needs a resume just as 'suspended' does. */
  private resume(ctx: AudioContextLike): void {
    if (ctx.state === 'suspended' || ctx.state === 'interrupted') void ctx.resume().catch(() => undefined)
  }

  /**
   * Keep sound alive across app switches; returns the function that stops listening. After the page was in the
   * background, iOS can leave a context whose `resume()` never settles, or one that says 'running' and is silent
   * (WebKit bugs 263627, 276016, 281566), and no property tells the silent one apart. So `update` tries a plain resume,
   * and the first gesture after a return swaps in a new context, made inside the gesture so that iOS lets it start.
   */
  listen(page: Document = document): () => void {
    const onVisibility = () => {
      if (page.visibilityState === 'visible') this.stale = true
    }
    const onGesture = () => {
      if (!this.ctx) return
      if (this.stale || this.ctx.state === 'interrupted') this.renewContext()
      if (this.ctx) this.resume(this.ctx)
    }
    const options = { capture: true, passive: true }
    page.addEventListener('visibilitychange', onVisibility)
    for (const type of GESTURES) page.addEventListener(type, onGesture, options)
    return () => {
      page.removeEventListener('visibilitychange', onVisibility)
      for (const type of GESTURES) page.removeEventListener(type, onGesture, options)
    }
  }

  /** The decoded buffers carry over; the next `update` starts the voices again. */
  private renewContext(): void {
    void this.ctx?.close().catch(() => undefined)
    this.ctx = null
    this.master = null
    this.running.clear()
    this.ensureContext()
  }

  private start(ctx: AudioContextLike, buffer: AudioBuffer, voice: Voice, delay: number): void {
    try {
      const source = ctx.createBufferSource()
      const gain = ctx.createGain()
      source.buffer = buffer
      source.loop = SOUND_PROFILES[voice.sound].loop
      gain.gain.value = source.loop ? 0 : voice.gain
      gain.gain.setTargetAtTime(voice.gain, ctx.currentTime, SMOOTH_S)
      source.connect(gain)
      gain.connect(this.master!)
      // Start warnings on a lit beacon, including when the camera approaches mid-travel.
      const warning = isTravelWarning(voice.sound)
      if (warning) {
        const now = performance.now()
        if (!beaconFlashOn(now)) delay = (BEACON_PERIOD_MS - now % BEACON_PERIOD_MS) / 1000
      }
      const offset = source.loop && !warning ? phaseOf(voice.key) * buffer.duration : 0
      source.start(delay ? ctx.currentTime + delay : 0, offset)
      this.running.set(voice.key, { voice, source, gain })
    } catch {
      // no audio support
    }
  }

  private retune(ctx: AudioContextLike, voice: Voice): void {
    const r = this.running.get(voice.key)
    if (!r) return
    r.voice = voice
    r.gain.gain.setTargetAtTime(voice.gain, ctx.currentTime, SMOOTH_S)
  }

  private stop(key: string): void {
    const r = this.running.get(key)
    if (!r) return
    this.running.delete(key)
    // The winch runs once from its attack, fading early if the spreader stops or reverses.
    const hoist = r.voice.sound === 'hoistUp' || r.voice.sound === 'hoistDown'
    if (!hoist && !SOUND_PROFILES[r.voice.sound].loop) {
      // a one-shot rings out; only its nodes are freed when it ends
      r.source.onended = () => {
        r.source.disconnect()
        r.gain.disconnect()
      }
      return
    }
    try {
      // Let the louder road noise decay over the returning idle rumble.
      const release = hoist || r.voice.sound === 'truckEngine' ? 0.08 : SMOOTH_S / 2
      const now = this.ctx?.currentTime ?? 0
      r.gain.gain.setTargetAtTime(0, now, release)
      r.source.stop(now + 6 * release)
      r.source.onended = () => {
        r.source.disconnect()
        r.gain.disconnect()
      }
    } catch {
      // already stopped
    }
  }

  private stopAll(): void {
    for (const key of [...this.running.keys()]) this.stop(key)
  }

  /** Dev/test view: the voices playing now. */
  stats(): { voices: { key: string; gain: number }[] } {
    return { voices: [...this.running.values()].map((r) => ({ key: r.voice.key, gain: r.voice.gain })) }
  }

  dispose(): void {
    this.stopAll()
    this.disposed = true
    if (this.ctx) void this.ctx.close().catch(() => undefined)
    this.ctx = null
    this.master = null
  }
}
