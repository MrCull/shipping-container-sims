import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, reactive } from 'vue'
import { useAudioStore } from '@/stores/audio'
import { MUSIC_GAIN } from '../modules/audioCues'
import type { ShiftEvent, ShiftState } from '../types/engine'
import { useLockAndLoadAudio } from './useLockAndLoadAudio'

/** A fake Web Audio graph: records every node and its connections; nothing plays. */
class FakeParam {
  value = 0
  setValueAtTime() {}
  exponentialRampToValueAtTime() {}
  setTargetAtTime(v: number) {
    this.value = v
  }
}
class FakeNode {
  out: unknown[] = []
  gain = new FakeParam()
  frequency = new FakeParam()
  playbackRate = new FakeParam()
  Q = new FakeParam()
  type = ''
  buffer: unknown = null
  loop = false
  onended: (() => void) | null = null
  constructor(readonly kind: string) {}
  connect(n: unknown) {
    this.out.push(n)
    return n
  }
  disconnect() {}
  start() {}
  stop() {}
}
class FakeContext {
  state: 'suspended' | 'running' = 'suspended'
  currentTime = 1
  sampleRate = 8000
  destination = new FakeNode('destination')
  nodes: FakeNode[] = []
  private make(kind: string) {
    const n = new FakeNode(kind)
    this.nodes.push(n)
    return n
  }
  createGain() {
    return this.make('gain')
  }
  createOscillator() {
    return this.make('osc')
  }
  createBiquadFilter() {
    return this.make('filter')
  }
  createBufferSource() {
    return this.make('buffer')
  }
  createBuffer(_c: number, n: number) {
    return { getChannelData: () => new Float32Array(n) }
  }
  decodeAudioData() {
    return new Promise(() => {})
  }
  resume() {
    this.state = 'running'
    return Promise.resolve()
  }
  suspend() {
    return Promise.resolve()
  }
  close() {
    return Promise.resolve()
  }
}

function setup(haptics = true) {
  setActivePinia(createPinia())
  const listeners = new Set<(e: ShiftEvent) => void>()
  const source = reactive({
    version: 0,
    onShiftEvent: (l: (e: ShiftEvent) => void) => (listeners.add(l), () => listeners.delete(l)),
    engineState: () => ({ trolleyV: 7, ropeV: 0, load: null, paused: false }) as unknown as ShiftState,
  })
  const ctx = new FakeContext()
  const target = new EventTarget()
  const vibrate = vi.fn()
  const scope = effectScope()
  scope.run(() =>
    useLockAndLoadAudio(source, { createContext: () => ctx as unknown as AudioContext, target, vibrate, haptics: () => haptics }),
  )
  const emit = (e: ShiftEvent) => listeners.forEach((l) => l(e))
  return { ctx, target, vibrate, scope, emit, source, listeners }
}

describe('Lock & Load audio player (fake context)', () => {
  beforeEach(() => vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {}))))
  afterEach(() => vi.unstubAllGlobals())

  it('starts on the first gesture, and both buses follow the shared sliders and mute live', async () => {
    const { ctx, target, scope } = setup()
    expect(ctx.nodes).toHaveLength(0)
    target.dispatchEvent(new Event('pointerdown'))
    await Promise.resolve()
    expect(ctx.state).toBe('running')
    const audio = useAudioStore()
    const [sfxBus, musicBus] = ctx.nodes.filter((n) => n.out.includes(ctx.destination) && n.kind === 'gain')
    expect(sfxBus!.gain.value).toBeCloseTo(audio.gainFor(1, 'sfx'))
    expect(musicBus!.gain.value).toBeCloseTo(audio.gainFor(MUSIC_GAIN, 'music'))
    audio.setSoundMuted(true)
    expect(sfxBus!.gain.value).toBe(0)
    expect(musicBus!.gain.value).toBe(0)
    scope.stop()
  })

  it('plays an event cue into the sfx bus, and the motor follows the engine each frame', async () => {
    const { ctx, target, scope, emit, source } = setup()
    target.dispatchEvent(new Event('pointerdown'))
    await Promise.resolve()
    const before = ctx.nodes.length
    emit({ type: 'contact', t: 0, speed: 1 })
    expect(ctx.nodes.length).toBeGreaterThan(before)
    const motor = ctx.nodes.find((n) => n.kind === 'osc' && n.type === 'sawtooth')!
    source.version++
    await nextTick()
    expect(motor.frequency.value).toBeGreaterThan(60)
    scope.stop()
  })

  it('vibrates on lock with haptics on, never with haptics off; stopping unsubscribes', () => {
    const on = setup(true)
    on.emit({ type: 'lock', t: 0, row: 3 })
    expect(on.vibrate).toHaveBeenCalledTimes(1)
    on.scope.stop()
    expect(on.listeners.size).toBe(0)
    const off = setup(false)
    off.emit({ type: 'lock', t: 0, row: 3 })
    off.emit({ type: 'perfect', t: 0, chain: 2 })
    expect(off.vibrate).not.toHaveBeenCalled()
    off.scope.stop()
  })
})
