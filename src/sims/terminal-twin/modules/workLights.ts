/**
 * The lights that move after dark: work lights on the quay cranes and headlights on shuttles and trucks. No real lights.
 * What the cranes light is a strip along the quay, one texel every few metres, that the ground, the boxes and the water read
 * (`floodlight.ts`). A headlight is a flat pool of light on the ground in front of its vehicle: one draw call for all.
 */
import * as THREE from 'three'

export const QUAY_CELLS = 512
/** Beyond both ends of the quay (m). */
const QUAY_MARGIN_M = 120
/** Half the width of the light of one crane along the quay (m). */
const CRANE_LIGHT_M = 22
/** A boom above this points at the sky and lights no ship (degrees). */
const BOOM_UP_DEG = 40

export interface CraneLight {
  x: number
  boomDeg: number
}

/** The quay as a strip of texels: red the light under the portals, green under the booms, blue where a ship lies alongside. */
export class QuayStrip {
  readonly data = new Uint8Array(QUAY_CELLS * 4)
  /** Where the strip starts (x, m) and one over its length, for the shader. */
  readonly frame: [number, number]
  private readonly cellM: number

  constructor(quayLengthM: number) {
    const length = quayLengthM + 2 * QUAY_MARGIN_M
    this.frame = [-QUAY_MARGIN_M, 1 / length]
    this.cellM = length / QUAY_CELLS
  }

  /** Draws the cranes and the ships (their ends along the quay); returns whether anything changed. */
  draw(cranes: readonly CraneLight[], ships: readonly (readonly [number, number])[]): boolean {
    let changed = false
    for (let i = 0; i < QUAY_CELLS; i++) {
      const x = this.frame[0] + (i + 0.5) * this.cellM
      let portal = 0
      let boom = 0
      for (const c of cranes) {
        const light = Math.exp(-(((x - c.x) / CRANE_LIGHT_M) ** 2) * 1.5)
        portal += light
        if (c.boomDeg < BOOM_UP_DEG) boom += light
      }
      const ship = ships.some(([x0, x1]) => x >= x0 && x <= x1) ? 1 : 0
      for (const [k, v] of [portal, boom, ship].entries()) {
        const byte = Math.round(255 * Math.min(1, v))
        if (this.data[i * 4 + k] !== byte) {
          this.data[i * 4 + k] = byte
          changed = true
        }
      }
    }
    return changed
  }
}

/** Size of the pool of light in front of a vehicle (m). */
const BEAM = { length: 20, width: 10, y: 0.13 }
const MAX_BEAMS = 200

function beamTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null
  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const image = ctx.createImageData(size, size)
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const along = (col + 0.5) / size // 0 at the bumper
      const side = Math.abs((row + 0.5) / size - 0.5) * 2
      const spread = 0.3 + 0.62 * along
      const across = Math.max(0, 1 - (side / spread) ** 2)
      const light = across * across * Math.min(1, along * 7) * (1 - along) ** 1.4
      image.data.set([255 * light, 255 * light, 255 * light, 255], (row * size + col) * 4)
    }
  }
  ctx.putImageData(image, 0, 0)
  return new THREE.CanvasTexture(canvas)
}

/** The headlights' pools on the ground. */
export class Headlights {
  readonly mesh: THREE.InstancedMesh
  private readonly texture = beamTexture()
  private readonly matrix = new THREE.Matrix4()
  private n = 0

  constructor() {
    // lies flat, from the bumper (x 0) forward along +x, like a vehicle at yaw 0
    const geometry = new THREE.PlaneGeometry(BEAM.length, BEAM.width).rotateX(-Math.PI / 2).translate(BEAM.length / 2, 0, 0)
    const material = new THREE.MeshBasicMaterial({
      map: this.texture,
      color: '#fff0d0',
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -8,
    })
    this.mesh = new THREE.InstancedMesh(geometry, material, MAX_BEAMS)
    this.mesh.name = 'headlights'
    this.mesh.count = 0
    this.mesh.frustumCulled = false
    this.mesh.visible = false
  }

  begin(): void {
    this.n = 0
  }

  /** A beam from a bumper at `x`, `z`, shining the way `yaw` points (0 = +x, three.js sense). */
  put(x: number, z: number, yaw: number): void {
    if (this.n >= MAX_BEAMS) return
    this.matrix.makeRotationY(yaw).setPosition(x, BEAM.y, z)
    this.mesh.setMatrixAt(this.n++, this.matrix)
  }

  end(): void {
    this.mesh.count = this.n
    this.mesh.instanceMatrix.needsUpdate = true
  }

  setGlow(glow: number): void {
    this.mesh.visible = glow > 0.02
    ;(this.mesh.material as THREE.MeshBasicMaterial).opacity = 0.55 * Math.min(1, glow)
  }

  dispose(): void {
    this.mesh.geometry.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
    this.texture?.dispose()
    this.mesh.dispose()
  }
}
