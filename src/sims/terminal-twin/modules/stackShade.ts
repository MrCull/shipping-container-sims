/**
 * Shade between the stacks: how much of the sky a point on a box or on the ground sees past the boxes around it. The gaps
 * between two rows go dark and the ground darkens towards a stack, which the shadow map alone cannot do (it only takes the
 * sun away).
 *
 * The yard is kept as a small map seen from above: the height of the stack in every cell, and the share of the sky its top
 * sees. Both are worked out here on the CPU, so the shader reads the map once for a roof or the ground and three times for a
 * wall. No render pass and no draw call. A box that comes or goes changes the height at its place in the same frame; the sky
 * round it, the costly part, waits its turn, so the cost of a frame does not grow with the speed of the simulation.
 */
import * as THREE from 'three'

export const STACK_CELL_M = 0.6
/** Heights are stored in steps of 0.1 m, so up to 25.5 m. */
const HEIGHT_STEP_M = 0.1
/** How far a stack still darkens its surroundings (m): the farthest sample. */
const REACH_M = 14
/** Sample distances (m) and the distance to the wall they stand for (the cells are coarser than the gap between two rows). */
const SAMPLES = [[1.3, 0.7], [3, 2.4], [6.5, 6], [REACH_M, 13.5]] as const
const DIRECTIONS = Array.from({ length: 8 }, (_, i) => [Math.cos(((i + 0.5) * Math.PI) / 4), Math.sin(((i + 0.5) * Math.PI) / 4)] as const)
/** Places whose surroundings get their sky worked out again per frame. Fast playback changes more than that: the shade then lags. */
const SKY_PATCHES_PER_FRAME = 1
/** More changes than this in one frame (the first load, a jump in time): the whole map is made again at once. */
const JUMP_CHANGES = 600
/** Edge of the squares the standing boxes are filed under (m), and the farthest a box reaches from its centre. */
const FILE_CELL_M = 14
const BOX_REACH_M = 6.2
/** The map never has more cells than this along a side; a larger yard gets larger cells. */
const MAX_CELLS = 2048

export interface YardArea {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

/** A box standing in the yard: its centre, the height of its top, and its size along x and z. */
export interface StandingBox {
  x: number
  z: number
  top: number
  sizeX: number
  sizeZ: number
}

type Cells = [number, number, number, number]

export class StackMap {
  readonly cols: number
  readonly rows: number
  readonly cellM: number
  /** Four bytes per cell: height, share of the sky seen from the top of the cell, two unused (three.js uploads parts of a texture as RGBA only). */
  readonly data: Uint8Array<ArrayBuffer>
  readonly texture: THREE.DataTexture
  /** x, z of the corner and one over the size, for the shader. */
  readonly frame: THREE.Vector4

  /** The samples of the sky, direction by direction: their cell offsets, and height steps to rise over run. */
  private readonly stepC: Int32Array
  private readonly stepR: Int32Array
  private readonly perWall: Float64Array

  constructor(readonly area: YardArea) {
    const width = area.maxX - area.minX + 2 * REACH_M
    const depth = area.maxZ - area.minZ + 2 * REACH_M
    this.cellM = Math.max(STACK_CELL_M, width / MAX_CELLS, depth / MAX_CELLS)
    this.cols = Math.max(1, Math.ceil(width / this.cellM))
    this.rows = Math.max(1, Math.ceil(depth / this.cellM))
    const samples = DIRECTIONS.flatMap(([dx, dz]) => SAMPLES.map(([d, wall]) => [Math.round((dx * d) / this.cellM), Math.round((dz * d) / this.cellM), HEIGHT_STEP_M / wall]))
    this.stepC = Int32Array.from(samples, (v) => v[0])
    this.stepR = Int32Array.from(samples, (v) => v[1])
    this.perWall = Float64Array.from(samples, (v) => v[2])
    this.data = new Uint8Array(this.cols * this.rows * 4)
    for (let i = 1; i < this.data.length; i += 4) this.data[i] = 255
    this.frame = new THREE.Vector4(area.minX - REACH_M, area.minZ - REACH_M, 1 / (this.cols * this.cellM), 1 / (this.rows * this.cellM))
    this.texture = new THREE.DataTexture(this.data, this.cols, this.rows)
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter
    this.texture.needsUpdate = true
    this.texture.onUpdate = () => {
      this.wholeDue = false
    }
  }

  /** The cells whose centre lies in a rectangle (m), or null when there are none. */
  private cells(minX: number, maxX: number, minZ: number, maxZ: number): Cells | null {
    const c0 = Math.max(0, Math.ceil((minX - this.frame.x) / this.cellM - 0.5))
    const c1 = Math.min(this.cols - 1, Math.floor((maxX - this.frame.x) / this.cellM - 0.5))
    const r0 = Math.max(0, Math.ceil((minZ - this.frame.y) / this.cellM - 0.5))
    const r1 = Math.min(this.rows - 1, Math.floor((maxZ - this.frame.y) / this.cellM - 0.5))
    return c0 > c1 || r0 > r1 ? null : [c0, c1, r0, r1]
  }

  /** The boxes in the yard, filed by the square their centre is in. */
  private readonly filed = new Map<number, Set<StandingBox>>()
  /** Places that changed since the last update, and places whose surroundings still wait for their sky. */
  private changed: StandingBox[] = []
  private readonly waiting = new Map<string, StandingBox>()
  private stale = true
  /** The whole map still has to reach the GPU. three.js uploads only the ranges when there are any, and not every update is drawn, so none may be added until then. */
  private wholeDue = true

  private static square(x: number, z: number): number {
    return (Math.floor(x / FILE_CELL_M) + 32768) * 65536 + Math.floor(z / FILE_CELL_M) + 32768
  }

  /** A box was put down. */
  add(box: StandingBox): void {
    const key = StackMap.square(box.x, box.z)
    const there = this.filed.get(key)
    if (there) there.add(box)
    else this.filed.set(key, new Set([box]))
    this.changed.push(box)
  }

  /** A box was taken away: the same object that was added. */
  remove(box: StandingBox): void {
    this.filed.get(StackMap.square(box.x, box.z))?.delete(box)
    this.changed.push(box)
  }

  /** Once a frame. With the shade off (Low) nothing is worked out until it is on again. */
  update(): void {
    if (!allowed) {
      this.stale = true
      this.changed.length = 0
      this.waiting.clear()
      return
    }
    if (this.stale || this.changed.length > JUMP_CHANGES) {
      this.stale = false
      this.changed.length = 0
      this.waiting.clear()
      this.renewAll()
      return
    }
    if (this.changed.length === 0 && this.waiting.size === 0) return
    for (const b of this.changed) {
      const own = this.cellsUnder(b)
      if (own) {
        this.setHeights(own, b)
        this.upload(own)
      }
      this.waiting.set(`${b.x},${b.z},${b.sizeX},${b.sizeZ}`, b)
    }
    this.changed.length = 0
    let left = SKY_PATCHES_PER_FRAME
    for (const [key, b] of this.waiting) {
      if (left-- === 0) break
      this.waiting.delete(key)
      const around = this.cellsUnder(b, REACH_M)
      if (!around) continue
      this.setSky(around)
      this.upload(around)
    }
    this.texture.needsUpdate = true
  }

  private cellsUnder(b: StandingBox, margin = 0): Cells | null {
    return this.cells(b.x - b.sizeX / 2 - margin, b.x + b.sizeX / 2 + margin, b.z - b.sizeZ / 2 - margin, b.z + b.sizeZ / 2 + margin)
  }

  private upload([c0, c1, r0, r1]: Cells): void {
    if (this.wholeDue) return
    for (let r = r0; r <= r1; r++) this.texture.addUpdateRange((r * this.cols + c0) * 4, (c1 - c0 + 1) * 4)
  }

  private renewAll(): void {
    for (let i = 0; i < this.data.length; i += 4) this.data[i] = 0
    const all: Cells = [0, this.cols - 1, 0, this.rows - 1]
    for (const there of this.filed.values()) for (const b of there) this.raise(all, b)
    this.setSky(all)
    this.wholeDue = true
    this.texture.clearUpdateRanges()
    this.texture.needsUpdate = true
  }

  /** The heights again in the cells `own`, under the box `at` that came or went. */
  private setHeights(own: Cells, at: StandingBox): void {
    for (let r = own[2]; r <= own[3]; r++) for (let c = own[0]; c <= own[1]; c++) this.data[(r * this.cols + c) * 4] = 0
    const reachX = at.sizeX / 2 + BOX_REACH_M
    const reachZ = at.sizeZ / 2 + BOX_REACH_M
    const last = (v: number) => Math.floor(v / FILE_CELL_M) * FILE_CELL_M
    for (let x = last(at.x - reachX); x <= at.x + reachX; x += FILE_CELL_M) {
      for (let z = last(at.z - reachZ); z <= at.z + reachZ; z += FILE_CELL_M) {
        const there = this.filed.get(StackMap.square(x, z))
        if (there) for (const b of there) this.raise(own, b)
      }
    }
  }

  /** Raises the cells of `within` that lie under the box to its top. */
  private raise(within: Cells, b: StandingBox): void {
    const at = this.cellsUnder(b)
    if (!at) return
    const height = Math.min(255, Math.round(b.top / HEIGHT_STEP_M))
    for (let r = Math.max(within[2], at[2]); r <= Math.min(within[3], at[3]); r++) {
      for (let c = Math.max(within[0], at[0]); c <= Math.min(within[1], at[1]); c++) {
        const i = (r * this.cols + c) * 4
        if (this.data[i] < height) this.data[i] = height
      }
    }
  }

  private setSky(around: Cells): void {
    const { data, cols, rows, stepC, stepR, perWall } = this
    for (let r = around[2]; r <= around[3]; r++) {
      for (let c = around[0]; c <= around[1]; c++) {
        const i = (r * cols + c) * 4
        const here = data[i]
        let seen = 0
        for (let ray = 0; ray < stepC.length; ray += SAMPLES.length) {
          let steepest = 0
          for (let k = ray; k < ray + SAMPLES.length; k++) {
            const cc = c + stepC[k]
            const rr = r + stepR[k]
            if (cc < 0 || rr < 0 || cc >= cols || rr >= rows) continue
            const above = data[(rr * cols + cc) * 4] - here
            if (above > 0) steepest = Math.max(steepest, above * perWall[k])
          }
          seen += 1 / (1 + steepest * steepest) // cosine squared of the horizon's height: the sky's share of the light on a level surface
        }
        data[i + 1] = Math.round((255 * seen) / DIRECTIONS.length)
      }
    }
  }

  dispose(): void {
    this.texture.dispose()
  }
}

/** An empty map: everything sees the whole sky. */
const openYard = (): THREE.DataTexture => {
  const t = new THREE.DataTexture(new Uint8Array([0, 255, 0, 0]), 1, 1)
  t.needsUpdate = true
  return t
}

/** Shared by every patched material: the map in force, its place, and how strongly it shades. */
const uniforms = { stackMap: { value: openYard() as THREE.DataTexture }, stackFrame: { value: new THREE.Vector4(0, 0, 0, 0) }, stackShade: { value: 1 } }

export function useStackMap(map: StackMap | null): void {
  uniforms.stackMap.value = map?.texture ?? openYard()
  uniforms.stackFrame.value.copy(map?.frame ?? new THREE.Vector4(0, 0, 0, 0))
}

let allowed = true
let daylightNow = 1
const applyStrength = (): void => void (uniforms.stackShade.value = allowed ? 0.4 + 0.6 * daylightNow : 0)

/** Quality: off on Low, which then never reads the map. */
export function setStackShade(on: boolean): void {
  allowed = on
  applyStrength()
}

/** Weaker at night, when the floodlit yard must stay readable. */
export function setStackDaylight(daylight: number): void {
  daylightNow = daylight
  applyStrength()
}

const f = (n: number): string => n.toFixed(4)
const wallSample = (d: number, wall: number): string => `( ${f(255 * HEIGHT_STEP_M)} * texture2D( stackMap, stackUv( at.xz + out2 * ${f(d)} ) ).r - at.y ) / ${f(wall)}`

const SHADE_GLSL = /* glsl */ `
uniform sampler2D stackMap;
uniform vec4 stackFrame;
uniform float stackShade;
vec2 stackUv( vec2 xz ) { return ( xz - stackFrame.xy ) * stackFrame.zw; }
// the share of its sky light a point gets past the stacks; n is the flat face's normal, both in world space
float stackOpen( vec3 at, vec3 n ) {
  if ( n.y > 0.7 ) {
    vec4 cell = texture2D( stackMap, stackUv( at.xz ) );
    return mix( 1.0, cell.g, step( at.y, ${f(255 * HEIGHT_STEP_M)} * cell.r + 0.6 ) ); // a box in the air is above its cell
  }
  vec2 out2 = normalize( n.xz + vec2( 1e-5 ) );
  float close = ${f(255 * HEIGHT_STEP_M)} * texture2D( stackMap, stackUv( at.xz + out2 * ${f(SAMPLES[0][0])} ) ).r;
  float rise = max( 0.0, max( ( close - at.y ) / ${f(SAMPLES[0][1])}, max( ${wallSample(4, 3.4)}, ${wallSample(11, 10.4)} ) ) );
  float sky = 1.0 - rise / sqrt( 1.0 + rise * rise );
  return 0.62 * sky + 0.38 * ( 1.0 - smoothstep( 0.2, 1.6, close ) ); // and the light off open ground
}`

/** Takes from a lit material's sky light and reflections what the stacks around hide (from inside its `onBeforeCompile`). */
export function patchStackShade(shader: { uniforms: Record<string, THREE.IUniform>; fragmentShader: string }): void {
  Object.assign(shader.uniforms, uniforms)
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>${SHADE_GLSL}`).replace(
    '#include <aomap_fragment>',
    /* glsl */ `#include <aomap_fragment>
  if ( stackShade > 0.0 ) {
    mat3 toWorld = transpose( mat3( viewMatrix ) );
    float open = 1.0 - 0.84 * stackShade * ( 1.0 - stackOpen( cameraPosition - toWorld * vViewPosition, toWorld * nonPerturbedNormal ) );
    reflectedLight.indirectDiffuse *= open;
    reflectedLight.indirectSpecular *= open * open;
  }`,
  )
}
