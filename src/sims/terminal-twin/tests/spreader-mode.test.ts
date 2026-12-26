import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { CASTING_SPACING_M, spreaderExtension, spreaderLengthM, spreaderLengthRatio, spreaderModeFor, SpreaderMotion, TELESCOPE_MPS, TWIN_LOCKS_S } from '../modules/spreaderMode'
import { SpreaderTelescope } from '../modules/spreaderTelescope'
import { headlessScene } from '../cli/headlessScene'
import { shcSpawnYaw } from '../modules/shcSpawn'

describe('spreaderModeFor (#142)', () => {
  it('uses the short spreader for a single 20 ft box', () => {
    expect(spreaderModeFor({ count: 1, size: '20' }, { canTwin: true })).toBe('20')
  })
  it('uses the long spreader for 40, 40HC and 45 ft boxes', () => {
    for (const size of ['40', '40HC', '45']) expect(spreaderModeFor({ count: 1, size }, { canTwin: true })).toBe('40')
  })
  it('uses twin-20 for two boxes only where the machine can carry two', () => {
    expect(spreaderModeFor({ count: 2, size: '20' }, { canTwin: true })).toBe('twin-20')
    expect(spreaderModeFor({ count: 2, size: '20' }, { canTwin: false })).toBe('20')
  })
  it('keeps the previous mode when empty, 40 by default', () => {
    expect(spreaderModeFor(undefined, { canTwin: false })).toBe('40')
    expect(spreaderModeFor(undefined, { canTwin: false, previous: '20' })).toBe('20')
    expect(spreaderModeFor({ count: 0, size: '20' }, { canTwin: true, previous: 'twin-20' })).toBe('twin-20')
  })
  it('gives a short lock pattern for 20 and a long one for 40 and twin-20', () => {
    expect(spreaderLengthM('20')).toBe(CASTING_SPACING_M.short)
    expect(spreaderLengthM('40')).toBe(CASTING_SPACING_M.long)
    expect(spreaderLengthM('twin-20')).toBe(CASTING_SPACING_M.long)
    expect(spreaderLengthRatio(spreaderLengthM('40'))).toBe(1)
    expect(spreaderLengthRatio(spreaderLengthM('20'))).toBeCloseTo(0.488, 3)
    expect(spreaderExtension(spreaderLengthM('20'))).toBe(0)
    expect(spreaderExtension(spreaderLengthM('40'))).toBe(1)
  })
})

describe('SpreaderMotion: an empty spreader slides to the size of its next lift', () => {
  const box = (size: string, count = 1) => ({ count, size })
  const lift = (t: number, size: string, count = 1) => ({ t, count, size })
  const { short, long } = CASTING_SPACING_M
  const slideS = (long - short) / TELESCOPE_MPS

  it('slides from 40 ft to 20 ft at a steady speed, in small steps, once the next lift is known', () => {
    const m = new SpreaderMotion({ canTwin: false })
    expect(m.at('a', 0, box('40')).lengthM).toBe(long)
    expect(m.at('a', 10, undefined, lift(5, '40')).lengthM).toBe(long)
    let previous: number = long
    for (let t = 20; t < 20 + slideS; t += 0.1) {
      const { lengthM } = m.at('a', t, undefined, lift(20, '20'))
      expect(lengthM).toBeLessThanOrEqual(previous + 1e-9)
      expect(previous - lengthM).toBeLessThan(0.1 * TELESCOPE_MPS * 1.2)
      previous = lengthM
    }
    expect(m.at('a', 21 + slideS, undefined, lift(20, '20')).lengthM).toBe(short)
    expect(m.at('a', 60, box('20')).lengthM).toBe(short)
  })
  it('turns round from where it is when the next lift changes', () => {
    const m = new SpreaderMotion({ canTwin: false })
    m.at('a', 0, box('40'))
    m.at('a', 1, undefined, lift(1, '20'))
    const half = m.at('a', 1 + slideS / 2, undefined, lift(1, '20')).lengthM
    expect(m.at('a', 1 + slideS / 2, undefined, lift(1 + slideS / 2, '40')).lengthM).toBeCloseTo(half, 6)
    expect(m.at('a', 1 + slideS * 1.1, undefined, lift(1 + slideS / 2, '40')).lengthM).toBe(long)
  })
  it('counts the slide from when the lift was given, so a jump ahead lands where steady playback would', () => {
    const m = new SpreaderMotion({ canTwin: false })
    m.at('a', 0, box('40'))
    m.at('a', 1, undefined, lift(-5, '40'))
    expect(m.at('a', 10 + slideS / 2, undefined, lift(10, '20')).lengthM).toBeCloseTo((short + long) / 2, 3)
    const jumped = new SpreaderMotion({ canTwin: false })
    jumped.at('a', 0, box('40'))
    expect(jumped.at('a', 500, undefined, lift(10, '20')).lengthM).toBe(short)
  })
  it('has exactly the size of a box it holds, and jumps when the clock goes back', () => {
    const m = new SpreaderMotion({ canTwin: false })
    m.at('a', 100, box('40'))
    expect(m.at('a', 101, box('20')).lengthM).toBe(short)
    expect(m.at('a', 50, undefined, lift(40, '40')).lengthM).toBe(long)
  })
  it('drops the twin-20 centre locks without changing length', () => {
    const m = new SpreaderMotion({ canTwin: true })
    m.at('a', 0, box('40'))
    m.at('a', 1, undefined, lift(1, '20', 2))
    const mid = m.at('a', 1 + TWIN_LOCKS_S / 2, undefined, lift(1, '20', 2))
    expect(mid.lengthM).toBe(long)
    expect(mid.twin).toBeCloseTo(0.5, 6)
    expect(m.at('a', 2 + TWIN_LOCKS_S, undefined, lift(1, '20', 2)).twin).toBe(1)
  })

  it('in a run with 20s and 40s mixed, every ASC, SHC and STS spreader has the size of the box before it picks it up', async () => {
    const s = await headlessScene('mixed-discharge-then-load')
    try {
      const model = s.controller.model!
      const motion = { asc: new SpreaderMotion({ canTwin: false }), shc: new SpreaderMotion({ canTwin: true }), sts: new SpreaderMotion({ canTwin: true }) }
      const ids = { asc: model.ascIds, shc: model.shcIds, sts: model.config.sts.map((c) => c.id) }
      const kinds = ['asc', 'shc', 'sts'] as const
      const before = new Map<string, { lengthM: number; held: boolean }>()
      const changed = { asc: 0, shc: 0, sts: 0 }
      const lastPick = new Map<string, number>()
      for (let t = 1; t <= 5400; t += 1) {
        await s.runTo(t)
        const loads = new Map<string, { count: number; size: string }>()
        for (const id of model.containerIds) {
          const owner = model.custodyAt(id, t)
          if (!owner || !kinds.includes(owner.kind as 'asc')) continue
          loads.set(owner.id, { count: (loads.get(owner.id)?.count ?? 0) + 1, size: model.containerSize[id] })
        }
        for (const kind of kinds) for (const id of ids[kind]) {
          const { lengthM } = motion[kind].at(id, t, loads.get(id), model.nextLift(id, t))
          const was = before.get(id)
          const held = loads.has(id)
          if (was && held && !was.held) {
            expect(was.lengthM, `${id} at ${t}`).toBe(lengthM)
            if (lastPick.has(id) && lastPick.get(id) !== lengthM) changed[kind]++
            lastPick.set(id, lengthM)
          }
          before.set(id, { lengthM, held })
        }
      }
      for (const kind of kinds) expect(changed[kind], `${kind} changed size between lifts`).toBeGreaterThan(0)
    } finally {
      s.dispose()
    }
  }, 60_000)
})

describe('SpreaderTelescope', () => {
  const node = (x: number): THREE.Object3D => {
    const o = new THREE.Object3D()
    o.position.x = x
    return o
  }
  it('slides the ends in at LOD0 and leaves the housing alone; squeezes the one-mesh spreader of the far LODs', () => {
    const rig = new SpreaderTelescope('x')
    const [fore, aft, housing, far] = [node(6), node(-6), node(0.5), node(0.5)]
    rig.add(fore, 'spreader_tele_fore', 'LOD0')
    rig.add(aft, 'spreader_tele_aft', 'LOD0')
    rig.add(housing, 'spreader_geo', 'LOD0')
    rig.add(far, 'spreader_geo', 'LOD1')
    rig.setLength(CASTING_SPACING_M.short)
    expect(fore.position.x).toBeCloseTo(6 - 3.066, 6)
    expect(aft.position.x).toBeCloseTo(-6 + 3.066, 6)
    expect([housing.position.x, housing.scale.x]).toEqual([0.5, 1])
    expect(far.scale.x).toBeCloseTo(0.488, 3)
    rig.setLength(CASTING_SPACING_M.long)
    expect([fore.position.x, aft.position.x, far.scale.x]).toEqual([6, -6, 1])
  })
})

describe('shcSpawnYaw (#142)', () => {
  it('faces the direction of the first leg', () => {
    expect(shcSpawnYaw({ axis: 'x', from: 0, to: 10 })).toBe(0)
    expect(shcSpawnYaw({ axis: 'x', from: 10, to: 0 })).toBeCloseTo(Math.PI)
    expect(shcSpawnYaw({ axis: 'z', from: 54, to: 40 })).toBeCloseTo(Math.PI / 2)
    expect(shcSpawnYaw({ axis: 'z', from: 40, to: 54 })).toBeCloseTo(-Math.PI / 2)
  })
  it('faces east along the parking row before any leg', () => {
    expect(shcSpawnYaw(null)).toBe(0)
  })
})
