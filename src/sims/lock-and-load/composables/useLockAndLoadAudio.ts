/**
 * Lock & Load sound and haptics (LL10, #412). Plays the cues of modules/audioCues.ts for each engine event the
 * store forwards, runs the live motor and hoist whine from the engine state every frame, a looped harbour ambience
 * bed and the synthesised layered music loop. Two Web Audio buses: effects on the `'sfx'` channel and music on the
 * `'music'` channel, each kept at its shared gain by `followMasterGain`, so the portal's sliders and mute change
 * every sound live. The context starts on the first gesture (tap, click or key). Haptics use `navigator.vibrate`
 * where supported, off when the setting is off. Entering the sim unmutes for the visit (`holdSoundMuted(false)`,
 * as Yardshift does); leaving releases it.
 */
import { onScopeDispose, watch } from 'vue'
import { followMasterGain, useAudioStore } from '@/stores/audio'
import {
  cuesFor,
  FIXED_CLEAN_STREAK,
  HAPTICS_DEFAULT,
  hapticFor,
  motorTargets,
  MUSIC_FADE_S,
  MUSIC_GAIN,
  MUSIC_STEP_S,
  musicLayerTargets,
  musicStep,
  type Layer,
  type SampleName,
  type ToneLayer,
} from '../modules/audioCues'
import type { ShiftEvent, ShiftState } from '../types/engine'

const SAMPLE_URLS: Record<SampleName, string> = {
  twistlock: new URL('../assets/audio/twistlock.wav', import.meta.url).href,
  thud: new URL('../assets/audio/landing-thud.wav', import.meta.url).href,
  ambience: new URL('../assets/audio/harbour-ambience.wav', import.meta.url).href,
}

/** The ambience bed's own level on the sfx bus. */
export const AMBIENCE_GAIN = 0.05
/** Envelope floor: exponential ramps cannot reach 0. */
const SILENT = 0.0001
/** How far ahead (s) the music scheduler books notes, and how often (ms) it runs. */
const LOOKAHEAD_S = 0.15
const SCHEDULE_MS = 40

/** A `{ volume }` target for `followMasterGain` that sets a bus `GainNode`, created later on the first gesture. */
function busFollower(): { volume: number; attach(node: GainNode): void } {
  let node: GainNode | null = null
  let gain = 0
  return {
    get volume() {
      return gain
    },
    set volume(v: number) {
      gain = v
      if (node) node.gain.value = v
    },
    attach(n: GainNode) {
      node = n
      n.gain.value = gain
    },
  }
}

/** Plays one cue layer into `out` at `at` (context time). Every node disconnects when its source ends. */
export function playLayer(ac: BaseAudioContext, out: AudioNode, l: Layer, at: number, buffers: Map<SampleName, AudioBuffer>): void {
  const start = at + l.delay
  if (l.kind === 'sample') {
    const buffer = buffers.get(l.sample)
    if (!buffer) return
    const src = ac.createBufferSource()
    src.buffer = buffer
    src.playbackRate.value = l.rate
    const g = ac.createGain()
    g.gain.value = l.vol
    src.connect(g).connect(out)
    src.onended = () => {
      src.disconnect()
      g.disconnect()
    }
    src.start(start)
    return
  }
  playTone(ac, out, l, start)
}

function playTone(ac: BaseAudioContext, out: AudioNode, t: ToneLayer, start: number): void {
  const end = start + t.dur
  const env = ac.createGain()
  env.gain.setValueAtTime(SILENT, start)
  env.gain.exponentialRampToValueAtTime(Math.max(SILENT, t.vol), start + (t.attack ?? 0.006))
  if (t.hold) env.gain.setValueAtTime(Math.max(SILENT, t.vol), end - t.hold)
  env.gain.exponentialRampToValueAtTime(SILENT, end)
  env.connect(out)
  const nodes: AudioNode[] = [env]
  let into: AudioNode = env
  if (t.filter) {
    const f = ac.createBiquadFilter()
    f.type = t.filter.type
    f.frequency.value = t.filter.freq
    if (t.filter.q) f.Q.value = t.filter.q
    f.connect(env)
    nodes.push(f)
    into = f
  }
  let src: AudioScheduledSourceNode
  if (t.wave === 'noise') {
    const length = Math.max(1, Math.ceil(ac.sampleRate * (t.dur + 0.01)))
    const buffer = ac.createBuffer(1, length, ac.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1
    const noise = ac.createBufferSource()
    noise.buffer = buffer
    src = noise
  } else {
    const osc = ac.createOscillator()
    osc.type = t.wave
    osc.frequency.setValueAtTime(t.f0, start)
    if (t.f1 !== t.f0) osc.frequency.exponentialRampToValueAtTime(t.f1, end)
    src = osc
  }
  src.connect(into)
  src.onended = () => {
    src.disconnect()
    for (const n of nodes) n.disconnect()
  }
  src.start(start)
  src.stop(end + 0.02)
}

/** The gestures that may start audio: iOS Safari unlocks on `touchend` and `pointerdown`, desktops on any. */
const UNLOCK_EVENTS = ['pointerdown', 'touchend', 'keydown'] as const

export interface LockAndLoadAudioSource {
  /** Subscribe to engine events (the store forwards every shift's events); returns the unsubscribe. */
  onShiftEvent(listener: (e: ShiftEvent) => void): () => void
  /** The live engine state, read each frame. */
  engineState(): ShiftState
  /** Bumped every frame the engine advanced. */
  readonly version: number
}

export interface LockAndLoadAudioOptions {
  /** The current clean streak (LL7's presentation contract); a fixed value until LL7 lands. */
  cleanStreak?: () => number
  /** The haptics setting (LL11's); on by default. */
  haptics?: () => boolean
  /** Creates the audio context (tests pass a fake); null when Web Audio is missing. */
  createContext?: () => AudioContext | null
  /** Vibrates (tests pass a spy); `navigator.vibrate` where supported. */
  vibrate?: (pattern: number[]) => void
  /** The gesture and visibility target (window by default). */
  target?: EventTarget
}

function defaultContext(): AudioContext | null {
  const Ctor = typeof window === 'undefined' ? undefined : window.AudioContext
  return Ctor ? new Ctor() : null
}

function defaultVibrate(pattern: number[]): void {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(pattern)
}

/** Call inside a component setup (or an effect scope): everything stops when the scope is disposed. */
export function useLockAndLoadAudio(source: LockAndLoadAudioSource, options: LockAndLoadAudioOptions = {}): { context(): AudioContext | null } {
  const audio = useAudioStore()
  const cleanStreak = options.cleanStreak ?? (() => FIXED_CLEAN_STREAK)
  const haptics = options.haptics ?? (() => HAPTICS_DEFAULT)
  const makeContext = options.createContext ?? defaultContext
  const vibrate = options.vibrate ?? defaultVibrate
  const target = options.target ?? (typeof window === 'undefined' ? null : window)

  const releaseSoundOn = audio.holdSoundMuted(false)
  const sfx = busFollower()
  const music = busFollower()
  const stopSfx = followMasterGain(sfx, 1, 'sfx')
  const stopMusic = followMasterGain(music, MUSIC_GAIN, 'music')

  let ctx: AudioContext | null = null
  let sfxBus: GainNode | null = null
  const layers: GainNode[] = []
  let layerTargets: number[] = []
  const buffers = new Map<SampleName, AudioBuffer>()
  let motor: { osc: OscillatorNode; filter: BiquadFilterNode; gain: GainNode; whine: OscillatorNode; whineGain: GainNode } | null = null
  let ambience: AudioBufferSourceNode | null = null
  let nextStepAt = 0
  let step = 0
  let timer: ReturnType<typeof setInterval> | null = null
  let disposed = false

  function startAmbience(ac: AudioContext, bus: GainNode): void {
    const buffer = buffers.get('ambience')
    if (!buffer || ambience) return
    ambience = ac.createBufferSource()
    ambience.buffer = buffer
    ambience.loop = true
    const g = ac.createGain()
    g.gain.value = AMBIENCE_GAIN
    ambience.connect(g).connect(bus)
    ambience.start()
  }

  function build(ac: AudioContext): void {
    sfxBus = ac.createGain()
    sfx.attach(sfxBus)
    sfxBus.connect(ac.destination)
    const musicBus = ac.createGain()
    music.attach(musicBus)
    musicBus.connect(ac.destination)
    for (let i = 0; i < 3; i++) {
      const g = ac.createGain()
      g.gain.value = 0
      g.connect(musicBus)
      layers.push(g)
    }
    const filter = ac.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 300
    const gain = ac.createGain()
    gain.gain.value = 0
    const osc = ac.createOscillator()
    osc.type = 'sawtooth'
    osc.frequency.value = 42
    osc.connect(filter).connect(gain).connect(sfxBus)
    const whineGain = ac.createGain()
    whineGain.gain.value = 0
    const whine = ac.createOscillator()
    whine.type = 'triangle'
    whine.frequency.value = 240
    whine.connect(whineGain).connect(sfxBus)
    osc.start()
    whine.start()
    motor = { osc, filter, gain, whine, whineGain }
    for (const [name, url] of Object.entries(SAMPLE_URLS) as [SampleName, string][]) {
      void fetch(url)
        .then((r) => r.arrayBuffer())
        .then((data) => ac.decodeAudioData(data))
        .then((buffer) => {
          if (disposed || ctx !== ac) return
          buffers.set(name, buffer)
          if (name === 'ambience' && sfxBus) startAmbience(ac, sfxBus)
        })
        .catch(() => {})
    }
    nextStepAt = ac.currentTime + 0.05
    timer = setInterval(schedule, SCHEDULE_MS)
  }

  function context(): AudioContext | null {
    if (ctx || disposed) return ctx
    ctx = makeContext()
    if (ctx) build(ctx)
    return ctx
  }

  /** Books the music notes due within the lookahead, and moves each layer towards its streak target. */
  function schedule(): void {
    const ac = ctx
    if (!ac || ac.state !== 'running') return
    const targets = musicLayerTargets(cleanStreak())
    targets.forEach((v, i) => {
      if (layerTargets[i] !== v) layers[i]!.gain.setTargetAtTime(v, ac.currentTime, MUSIC_FADE_S)
    })
    layerTargets = targets
    if (nextStepAt < ac.currentTime) nextStepAt = ac.currentTime + 0.02
    while (nextStepAt < ac.currentTime + LOOKAHEAD_S) {
      for (const n of musicStep(step)) if (layerTargets[n.layer]) playLayer(ac, layers[n.layer]!, n, nextStepAt, buffers)
      nextStepAt += MUSIC_STEP_S
      step++
    }
  }

  let primed = false
  function unlock(): void {
    const ac = context()
    if (!ac || ac.state === 'running') return
    if (!primed) {
      primed = true
      const src = ac.createBufferSource()
      src.buffer = ac.createBuffer(1, 1, 22050)
      src.connect(ac.destination)
      src.start(0)
    }
    void ac.resume().catch(() => {})
  }
  function onVisibility(): void {
    if (typeof document === 'undefined' || !ctx) return
    if (document.hidden) void ctx.suspend().catch(() => {})
    else void ctx.resume().catch(() => {})
  }
  const listen = { capture: true, passive: true }
  for (const type of UNLOCK_EVENTS) target?.addEventListener(type, unlock, listen)
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)

  const stopEvents = source.onShiftEvent((e) => {
    const pattern = hapticFor(e, haptics())
    if (pattern) vibrate(pattern)
    const ac = ctx
    if (!ac || !sfxBus || ac.state !== 'running') return
    for (const cue of cuesFor(e, Math.random)) for (const l of cue.layers) playLayer(ac, sfxBus, l, ac.currentTime, buffers)
  })

  const stopMotor = watch(
    () => source.version,
    () => {
      const ac = ctx
      if (!ac || !motor) return
      const m = motorTargets(source.engineState())
      const t = ac.currentTime
      motor.osc.frequency.setTargetAtTime(m.motorHz, t, 0.08)
      motor.filter.frequency.setTargetAtTime(m.filterHz, t, 0.1)
      motor.gain.gain.setTargetAtTime(m.motorVol, t, 0.1)
      motor.whine.frequency.setTargetAtTime(m.whineHz, t, 0.08)
      motor.whineGain.gain.setTargetAtTime(m.whineVol, t, 0.1)
    },
  )

  onScopeDispose(() => {
    disposed = true
    stopEvents()
    stopMotor()
    stopSfx()
    stopMusic()
    if (timer) clearInterval(timer)
    for (const type of UNLOCK_EVENTS) target?.removeEventListener(type, unlock, listen)
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
    void ctx?.close().catch(() => {})
    ctx = null
    releaseSoundOn()
  })

  return { context }
}
