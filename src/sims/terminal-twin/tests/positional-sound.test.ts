/**
 * Positional sound playback (#125): the thin Web Audio layer plays the mixer's voices through the one master gain
 * (shared volume and mute). Driven with a fake AudioContext.
 */
import { describe, expect, it } from 'vitest'
import { PositionalSound, type AudioContextLike } from '../modules/positionalSound'
import { SOUND_PROFILES, type SoundSource } from '../modules/soundMixer'

class FakeParam {
  value = 1
  target: number | null = null
  setTargetAtTime(v: number): void {
    this.target = v
  }
}
class FakeNode {
  gain = new FakeParam()
  connected: unknown[] = []
  connect(n: unknown): void {
    this.connected.push(n)
  }
  disconnect(): void {}
}
class FakeSource extends FakeNode {
  buffer: unknown = null
  loop = false
  started: number | null = null
  stopped = false
  when = 0
  start(when = 0, offset?: number): void {
    this.when = when
    this.started = offset ?? 0
  }
  stop(): void {
    this.stopped = true
  }
}
class FakeContext {
  currentTime = 0
  state = 'running'
  destination = {}
  gains: FakeNode[] = []
  sources: FakeSource[] = []
  createGain(): FakeNode {
    const g = new FakeNode()
    this.gains.push(g)
    return g
  }
  createBufferSource(): FakeSource {
    const s = new FakeSource()
    this.sources.push(s)
    return s
  }
  resumes = 0
  closed = false
  resume(): Promise<void> {
    this.resumes++
    return Promise.resolve()
  }
  close(): Promise<void> {
    this.closed = true
    return Promise.resolve()
  }
}

const cam = { x: 0, y: 10, z: 0 }
const moving = (id: string, x: number, motion: SoundSource['motion'] = 'driving'): SoundSource => ({ id, machine: 'truck', x, y: 10, z: 0, motion })

function make(masterGain: () => number) {
  const contexts: FakeContext[] = []
  const player = new PositionalSound(masterGain, {
    createContext: () => {
      const c = new FakeContext()
      contexts.push(c)
      return c as unknown as AudioContextLike
    },
    loadBuffer: () => Promise.resolve({ duration: 1.2 } as AudioBuffer),
  })
  return { player, contexts }
}
const flush = () => new Promise((r) => setTimeout(r, 0))

describe('PositionalSound', () => {
  it('joins mid-travel, loops only the strongest warning, and fades it when travel ends', async () => {
    const { player, contexts } = make(() => 1)
    const asc: SoundSource = { ...cam, machine: 'asc', id: 'A', motion: 'gantrying' }
    const sts: SoundSource = { ...cam, machine: 'sts', id: 'S', motion: 'gantrying' }
    player.update({ ...cam, x: 400 }, [asc, sts])
    expect(contexts).toHaveLength(0)
    player.update(cam, [asc, sts])
    await flush()
    const ctx = contexts[0]
    player.update(cam, [asc, sts])
    expect(player.stats().voices.map(v => v.key)).toEqual(['stsWarning:S'])
    ctx.currentTime = 5
    player.update(cam, [asc, sts])
    expect(ctx.sources).toHaveLength(1)
    expect(ctx.sources[0]).toMatchObject({ loop: true, started: 0 })
    player.update(cam, [asc])
    expect(ctx.sources[0].stopped).toBe(true)
    expect(player.stats().voices.map(v => v.key)).toEqual(['ascWarning:A'])
    player.update(cam, [])
    expect(ctx.sources[1].stopped).toBe(true)
  })

  it('fades the winch on touchdown and lets the impact precede release', async () => {
    const { player, contexts } = make(() => 1)
    const crane: SoundSource = { ...cam, machine: 'asc', id: 'A', motion: 'lowering' }
    player.update(cam, [crane])
    await flush()
    player.update(cam, [crane])
    const ctx = contexts[0]
    ctx.currentTime = 2
    player.update(cam, [{ ...crane, motion: 'landing' }, { ...crane, motion: 'unlocking' }])
    expect(ctx.sources[0].stopped).toBe(true)
    expect(ctx.sources.map(s => s.when)).toEqual([0, 0, 2.16])
  })

  it('fades between idle and travel once per truck state change', async () => {
    const { player, contexts } = make(() => 1)
    const truck: SoundSource = { ...cam, machine: 'truck', id: 'T', motion: 'idle' }
    player.update(cam, [truck])
    await flush()
    player.update(cam, [truck])
    const ctx = contexts[0]
    const idle = ctx.gains[1].gain.target!
    truck.motion = 'driving'
    player.update(cam, [truck])
    player.update(cam, [truck])
    expect(ctx.sources).toHaveLength(2)
    expect(ctx.gains[1].gain.target).toBe(0)
    expect(ctx.gains[2].gain.target).toBeGreaterThan(idle)
    truck.motion = 'idle'
    player.update(cam, [truck])
    expect(ctx.gains[2].gain.target).toBe(0)
    expect(ctx.gains[3].gain.target).toBe(idle)
    expect(ctx.sources.map((s) => s.stopped)).toEqual([true, true, false])
  })

  it('creates nothing while the master gain is 0', async () => {
    const { player, contexts } = make(() => 0)
    player.update(cam, [moving('A', 30)])
    await flush()
    player.update(cam, [moving('A', 30)])
    expect(contexts).toHaveLength(0)
    expect(player.stats().voices).toEqual([])
  })

  it('starts a looping voice for a moving truck and stops it when the truck leaves', async () => {
    const { player, contexts } = make(() => 0.4)
    player.update(cam, [moving('A', 30)]) // creates the context and starts loading
    await flush()
    player.update(cam, [moving('A', 30)])
    const ctx = contexts[0]
    expect(ctx.sources).toHaveLength(1)
    expect(ctx.sources[0].loop).toBe(true)
    expect(ctx.sources[0].started).not.toBeNull()
    expect(player.stats().voices.map((v) => v.key)).toEqual(['truckEngine:A'])
    player.update(cam, [])
    expect(ctx.sources[0].stopped).toBe(true)
    expect(player.stats().voices).toEqual([])
  })

  it('routes every voice through one master gain node set from the shared gain, and retunes it live', async () => {
    let gain = 0.4
    const { player, contexts } = make(() => gain)
    player.update(cam, [moving('A', 30), moving('B', 60)])
    await flush()
    player.update(cam, [moving('A', 30), moving('B', 60)])
    const ctx = contexts[0]
    const master = ctx.gains[0]
    expect(master.gain.value).toBeCloseTo(0.4)
    expect(master.connected).toEqual([ctx.destination])
    expect(ctx.gains.slice(1).every((g) => g.connected[0] === master)).toBe(true)
    gain = 0.1
    player.applyGain()
    expect(master.gain.value).toBeCloseTo(0.1)
    expect(contexts).toHaveLength(1)
  })

  it('goes silent on mute (all voices stop) and resumes when unmuted', async () => {
    let gain = 0.4
    const { player, contexts } = make(() => gain)
    player.update(cam, [moving('A', 30)])
    await flush()
    player.update(cam, [moving('A', 30)])
    gain = 0
    player.applyGain()
    player.update(cam, [moving('A', 30)])
    expect(contexts[0].sources[0].stopped).toBe(true)
    expect(player.stats().voices).toEqual([])
    gain = 0.4
    player.applyGain()
    player.update(cam, [moving('A', 30)])
    expect(contexts[0].sources).toHaveLength(2)
    expect(player.stats().voices).toHaveLength(1)
  })

  it('makes a nearer machine louder and keeps at most 12 voices', async () => {
    const { player } = make(() => 1)
    const many = Array.from({ length: 20 }, (_, i) => moving(`S${i}`, 30 + i * 5))
    player.update(cam, many)
    await flush()
    player.update(cam, many)
    const { voices } = player.stats()
    expect(voices).toHaveLength(12)
    expect(voices[0].gain).toBeGreaterThan(voices[11].gain)
  })

  it('plays a one-shot once without looping and lets it ring out when its window ends', async () => {
    const { player, contexts } = make(() => 1)
    const lock: SoundSource = { id: 'S1', machine: 'sts', x: 10, y: 10, z: 0, motion: 'locking' }
    player.update(cam, [lock])
    await flush()
    player.update(cam, [lock])
    const ctx = contexts[0]
    const clunk = ctx.sources.at(-1)!
    expect(clunk.loop).toBe(false)
    expect(clunk.started).toBe(0)
    expect(ctx.gains[1].gain.value).toBeGreaterThan(0)
    expect(player.stats().voices.map((v) => v.key)).toEqual(['twistlock:S1'])
    player.update(cam, [])
    expect(clunk.stopped).toBe(false)
    expect(player.stats().voices).toEqual([])
    player.update(cam, [lock]) // a new shot starts again
    expect(ctx.sources.filter((s) => !s.loop)).toHaveLength(2)
  })

  it('loads every sound as soon as the audio context exists, so a short shot is not missed', async () => {
    const loaded: string[] = []
    const player = new PositionalSound(() => 1, {
      createContext: () => new FakeContext() as unknown as AudioContextLike,
      loadBuffer: (_c, sound) => {
        loaded.push(sound)
        return Promise.resolve({ duration: 1 } as AudioBuffer)
      },
    })
    player.update(cam, [moving('A', 30)])
    expect(loaded.sort()).toEqual(Object.keys(SOUND_PROFILES).sort())
  })

  it('plays the non-positional harbour ambience through the master gain and silences it on mute', async () => {
    let gain = 0.5
    const { player, contexts } = make(() => gain)
    const harbour: SoundSource = { id: 'harbour', machine: 'harbour', x: 0, y: 0, z: 0, motion: 'idle' }
    player.update(cam, [harbour])
    await flush()
    player.update({ x: 9000, y: 50, z: 9000 }, [harbour])
    expect(player.stats().voices.map((v) => v.key)).toEqual(['harbourAmbience:harbour'])
    expect(contexts[0].sources.at(-1)!.loop).toBe(true)
    gain = 0
    player.update(cam, [harbour])
    expect(player.stats().voices).toEqual([])
  })

  describe('after switching to another app and back', () => {
    const truck = [moving('A', 30)]
    async function playing() {
      const { player, contexts } = make(() => 1)
      const page = new EventTarget() as Document
      let visibilityState = 'visible'
      Object.defineProperty(page, 'visibilityState', { get: () => visibilityState })
      const stop = player.listen(page)
      player.update(cam, truck)
      await flush()
      player.update(cam, truck)
      const show = (state: string) => {
        visibilityState = state
        page.dispatchEvent(new Event('visibilitychange'))
      }
      return { player, contexts, stop, show, tap: () => page.dispatchEvent(new Event('touchend')) }
    }

    it("resumes a context that iOS left 'interrupted'", async () => {
      const { player, contexts } = await playing()
      contexts[0].state = 'interrupted'
      player.update(cam, truck)
      expect(contexts[0].resumes).toBe(1)
    })

    it("plays again from the first tap even when the old context says 'running' but is silent", async () => {
      const { player, contexts, show, tap } = await playing()
      show('hidden')
      show('visible')
      expect(contexts).toHaveLength(1)
      tap()
      expect(contexts).toHaveLength(2)
      expect(contexts[0].closed).toBe(true)
      player.update(cam, truck) // no reload: the decoded sounds carry over
      expect(contexts[1].sources).toHaveLength(1)
      expect(player.stats().voices.map((v) => v.key)).toEqual(['truckEngine:A'])
      tap()
      expect(contexts).toHaveLength(2)
    })

    it('does not replace a context made after the page came back', async () => {
      const contexts: FakeContext[] = []
      const player = new PositionalSound(() => 1, { createContext: () => (contexts.push(new FakeContext()), contexts[contexts.length - 1] as never), loadBuffer: () => Promise.resolve({} as AudioBuffer) })
      const page = new EventTarget() as Document
      Object.defineProperty(page, 'visibilityState', { get: () => 'visible' })
      player.listen(page)
      page.dispatchEvent(new Event('visibilitychange')) // nothing has sounded yet
      player.update(cam, truck)
      page.dispatchEvent(new Event('touchend'))
      expect(contexts).toHaveLength(1)
    })

    it('leaves a healthy context alone on a tap, and stops listening when told', async () => {
      const { contexts, stop, show, tap } = await playing()
      tap()
      expect(contexts).toHaveLength(1)
      stop()
      show('visible')
      tap()
      expect(contexts).toHaveLength(1)
    })
  })
})
