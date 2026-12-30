/**
 * The water a moving ship disturbs: the bow wave opening out astern, the propeller's wash behind the stern, foam along
 * the hull, and the wash of the thrusters as she is pushed onto the berth or pulled off it. Drawing only.
 *
 * Where she has been comes from asking `placementAt` about the last `WAKE_AGE_S` seconds, so there is no history to keep:
 * pausing, seeking and rewinding always show the wake that belongs to the time on the clock, and a wake dies away after
 * she has stopped. `wakeGeometry` is pure; `createWakeMaterial` (`water.ts`) shades what it returns.
 */
import * as THREE from 'three'
import { QUAY_ABOVE_WATER_M } from '../scenario/vesselClasses'
import { vesselMiddle } from './sceneModel'
import type { SkyUniforms } from './skyDome'
import { createWakeMaterial } from './water'

/** How long the water remembers a ship (sim seconds). */
export const WAKE_AGE_S = 300
/** Speeds that disturb the water fully (m/s): ahead about 6 knots, sideways about half a knot. */
const FULL_AHEAD_MPS = 3
const FULL_SIDEWAYS_MPS = 0.8
/** The bow wave is not followed further astern than this (m). */
const MAX_RUN_M = 1100
/** Water round the hull that the hull part of the patch covers (m): the foam along the plating, and as far as the thrusters' wash reaches. */
const HULL_MARGIN_M = 26
const WASH_MARGIN_M = 86
const ROWS = 41
const COLUMNS = [-1, -0.5, 0, 0.5, 1] as const

export interface WakePlacement {
  x: number
  zOffset: number
  yaw: number
}

export interface WakeHull {
  loaM: number
  beamM: number
}

/** Attributes of the patch: `kind` 0 bow wave, 1 propeller wash, 2 round the hull; `flow` and `shape` per kind as below. */
export interface WakeGeometry {
  position: Float32Array
  kind: Float32Array
  /** Bow wave and wash: metres off the track, metres run since, strength, age (s). Hull: metres from the stern, metres off the centreline, strength ahead, strength sideways (+ towards the quay). */
  flow: Float32Array
  /** Bow wave and wash: direction of travel (x, z), half beam or half the lane's width (m). Hull: length, beam, the way the bow points (x, z). */
  shape: Float32Array
}

interface Sample {
  age: number
  /** The middle of the hull, and the way the bow points. */
  x: number
  z: number
  hx: number
  hz: number
  /** Speed then (m/s) along the bow's way, and to her starboard side (the quay's, alongside). */
  ahead: number
  aside: number
}

const RIBBON_VERTICES = ROWS * COLUMNS.length
export const WAKE_VERTICES = 2 * RIBBON_VERTICES + 4

/** The triangles of the patch: the same for every ship and every moment. */
export function wakeIndex(): number[] {
  const out: number[] = []
  const n = COLUMNS.length
  for (const first of [0, RIBBON_VERTICES]) {
    for (let r = 0; r < ROWS - 1; r++) {
      for (let c = 0; c < n - 1; c++) {
        const a = first + r * n + c
        out.push(a, a + n, a + 1, a + 1, a + n, a + n + 1) // rows run astern, facing up
      }
    }
  }
  const h = 2 * RIBBON_VERTICES
  out.push(h, h + 1, h + 2, h, h + 2, h + 3)
  return out
}

/** Where she was over the last `WAKE_AGE_S`, newest first and closest together there; the time she was not in the picture is left out. */
function track(hull: WakeHull, placementAt: (t: number) => WakePlacement | null, t: number): Sample[] {
  const samples: Sample[] = []
  for (let i = 0; i < ROWS; i++) {
    const age = WAKE_AGE_S * (i / (ROWS - 1)) ** 1.5
    const p = placementAt(t - age)
    if (!p) continue
    const before = placementAt(t - age - 1) ?? p
    const [vx, vz, hx, hz] = [p.x - before.x, p.zOffset - before.zOffset, Math.cos(p.yaw), -Math.sin(p.yaw)]
    samples.push({ age, ...vesselMiddle(p, hull), hx, hz, ahead: vx * hx + vz * hz, aside: vz * hx - vx * hz })
  }
  return samples
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v))

/** The patch a ship leaves on the water at `t`, or null when she has not moved for a while. */
export function wakeGeometry(hull: WakeHull, placementAt: (t: number) => WakePlacement | null, t: number): WakeGeometry | null {
  const samples = track(hull, placementAt, t)
  if (samples.length < 2 || samples.every((s) => Math.abs(s.ahead) + Math.abs(s.aside) < 0.02)) return null
  const out: WakeGeometry = {
    position: new Float32Array(WAKE_VERTICES * 3),
    kind: new Float32Array(WAKE_VERTICES),
    flow: new Float32Array(WAKE_VERTICES * 4),
    shape: new Float32Array(WAKE_VERTICES * 4),
  }
  let v = 0
  const put = (x: number, z: number, kind: number, flow: readonly number[], shape: readonly number[]): void => {
    out.position.set([x, -QUAY_ABOVE_WATER_M, z], v * 3)
    out.kind[v] = kind
    out.flow.set(flow, v * 4)
    out.shape.set(shape, v * 4)
    v++
  }

  for (const kind of [0, 1] as const) {
    const fromMiddle = hull.loaM * (kind === 0 ? 0.5 : -0.49)
    for (let r = 0; r < ROWS; r++) {
      const s = samples[Math.min(r, samples.length - 1)]
      // a ship pushed sideways leaves this part of her wake to the hull's: the track never turns more than 45 degrees
      const ahead = Math.max(s.ahead, Math.abs(s.aside), 1e-3)
      const speed = Math.hypot(ahead, s.aside)
      const [dx, dz] = [(s.hx * ahead - s.hz * s.aside) / speed, (s.hz * ahead + s.hx * s.aside) / speed]
      const run = Math.min(MAX_RUN_M, Math.max(0, s.ahead) * s.age)
      const fade = (1 - s.age / WAKE_AGE_S) * (1 - run / MAX_RUN_M)
      const strength = clamp01(s.ahead / FULL_AHEAD_MPS) ** 1.5 * fade * (kind === 0 ? 1 / (1 + run / 400) : 1)
      const lane = hull.beamM * 0.34 + 2.2 * Math.sqrt(run)
      const reach = strength < 0.004 ? 0 : kind === 0 ? hull.beamM / 2 + 14 + 0.5 * run : lane
      for (const c of COLUMNS) {
        const off = c * reach
        put(s.x + s.hx * fromMiddle - dz * off, s.z + s.hz * fromMiddle + dx * off, kind, [off, run, strength, s.age], [dx, dz, kind === 0 ? hull.beamM / 2 : lane, 0])
      }
    }
  }

  const here = placementAt(t) ? samples[0] : null
  // the water goes on boiling for a while after the push: the strongest of the last minutes, dying away
  let sideways = 0
  for (const s of samples) {
    const push = Math.sign(s.aside) * clamp01(Math.abs(s.aside) / FULL_SIDEWAYS_MPS) * Math.exp(-s.age / 70) * clamp01(1.4 - Math.abs(s.ahead) / 2)
    if (Math.abs(push) > Math.abs(sideways)) sideways = push
  }
  const ahead = here ? clamp01(here.ahead / FULL_AHEAD_MPS) : 0
  if (!here) sideways = 0
  const { x, z, hx, hz } = here ?? { x: 0, z: 0, hx: 1, hz: 0 }
  const [m, half, length] = here ? [Math.abs(sideways) > 0.02 ? WASH_MARGIN_M : HULL_MARGIN_M, hull.beamM / 2, hull.loaM] : [0, 0, 0] // gone: nothing round her
  for (const [a, b] of [[-m, -half - m], [-m, half + m], [length + m, half + m], [length + m, -half - m]]) {
    const along = a - length / 2
    put(x + along * hx - b * hz, z + along * hz + b * hx, 2, [a, b, ahead, sideways], [hull.loaM, hull.beamM, hx, hz])
  }
  return out
}

/** The wakes of a scenario's ships: one mesh each, in the scene only while its ship disturbs the water. */
export class VesselWakes {
  readonly group = new THREE.Group()
  private readonly material: THREE.ShaderMaterial
  private readonly meshes = new Map<string, THREE.Mesh>()
  private lastT: number | null = null

  constructor(
    private readonly ships: readonly { id: string; hull: WakeHull }[],
    private readonly placementAt: (id: string, t: number) => WakePlacement | null,
    sky: SkyUniforms,
  ) {
    this.group.name = 'wakes'
    this.material = createWakeMaterial(sky)
  }

  update(t: number): void {
    if (t === this.lastT) return
    this.lastT = t
    for (const { id, hull } of this.ships) {
      const wake = this.moved(id, t) ? wakeGeometry(hull, (at) => this.placementAt(id, at), t) : null
      let mesh = this.meshes.get(id)
      if (!wake) {
        if (mesh) mesh.visible = false
        continue
      }
      if (!mesh) this.meshes.set(id, (mesh = this.mesh(id)))
      mesh.visible = true
      for (const name of ['position', 'kind', 'flow', 'shape'] as const) {
        const attribute = mesh.geometry.getAttribute(name) as THREE.BufferAttribute
        attribute.array.set(wake[name])
        attribute.needsUpdate = true
      }
      mesh.geometry.computeBoundingSphere()
    }
  }

  /** Ships whose wake is in the scene. */
  visibleIds(): string[] {
    return [...this.meshes].filter(([, m]) => m.visible).map(([id]) => id)
  }

  /** Most ships lie still: two lookups rule them out. */
  private moved(id: string, t: number): boolean {
    const [now, then] = [this.placementAt(id, t), this.placementAt(id, t - WAKE_AGE_S)]
    return now?.x !== then?.x || now?.zOffset !== then?.zOffset
  }

  private mesh(id: string): THREE.Mesh {
    const geometry = new THREE.BufferGeometry()
    for (const [name, size] of [['position', 3], ['kind', 1], ['flow', 4], ['shape', 4]] as const) {
      geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(WAKE_VERTICES * size), size).setUsage(THREE.DynamicDrawUsage))
    }
    geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(WAKE_VERTICES * 3).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3))
    geometry.setIndex(wakeIndex())
    const mesh = new THREE.Mesh(geometry, this.material)
    mesh.name = `wake-${id}`
    mesh.receiveShadow = true
    this.group.add(mesh)
    return mesh
  }

  dispose(): void {
    this.material.dispose()
    for (const m of this.meshes.values()) m.geometry.dispose()
  }
}
