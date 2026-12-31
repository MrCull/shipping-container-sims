/**
 * The colours and the name a terminal's machines carry (#594, #602). The models are painted for TTI Algeciras: every colour
 * is a flat cell of one texture and every sign a rectangle of it, so another terminal gets a copy of that texture with its
 * cells and signs painted over. Shapes, faces and textures per machine stay the same.
 */
import * as THREE from 'three'
import type { ScenarioConfig } from '../scenario/types'
import { terminalOf } from '../terminals/catalogue'

export type LiveriedMachine = 'sts' | 'asc' | 'shc'
type Rect = readonly [x0: number, y0: number, x1: number, y1: number]

interface Sign {
  rect: Rect
  lines: readonly string[]
  ground: string
  ink: string
}

interface MachinePaint {
  /** New colour per cell, by the generator's name. */
  cells: Readonly<Record<string, string>>
  signs: readonly Sign[]
}

export interface MachineLivery {
  id: string
  machines: Record<LiveriedMachine, MachinePaint>
  /** The shuttle carrier's sills and wheel forks in orange, the rest in its main colour. */
  orangeSills?: boolean
}

/** Where the generators put the cells (`assets/generators/tt_assets/{sts_atlas,asc,shc}.py`; the models' textures are 1,024 px). */
const ATLAS_PX = 1024
const CELLS: Record<LiveriedMachine, { px: number; cols: number; names: readonly string[]; material: readonly string[] }> = {
  sts: { px: 64, cols: 10, names: ['blue', 'blue_dark', 'white', 'grey', 'dark', 'yellow', 'red'], material: ['sts_paint', 'sts_plate'] },
  asc: { px: 64, cols: 4, names: ['blue', 'blue_dark', 'blue_light'], material: ['asc_atlas'] },
  shc: { px: 128, cols: 8, names: ['red', 'red_dark', 'steel', 'dark', 'rubber', 'glass', 'white', 'yellow', 'orange'], material: ['shc_atlas'] },
}
const STS_SIDE_SIGN: Rect = [0, 64, 1024, 192]
const STS_HOUSE_SIGN: Rect = [0, 448, 512, 640]
const ASC_NAME: Rect = [0, 320, 1024, 448]
const ASC_MAKER: Rect = [0, 448, 512, 576]
const ASC_PANELS: Rect = [0, 640, 1024, 768]
const ASC_PANEL_COUNT = 8
const SHC_MAKER: Rect = [0, 640, 1024, 768]
const SHC_NAME: Rect = [0, 768, 512, 896]

const WHITE = '#f1f1ef'
const INK = '#1b2a3c'

/** [P] Quay cranes blue-grey with a white machinery house (photo of the 2016 delivery), shuttle carriers with orange lower frames (operator's 2018 guide). [A] The yard cranes' grey, the maker of the most of them on all. */
const LONDON_GATEWAY: MachineLivery = {
  id: 'london-gateway',
  orangeSills: true,
  machines: {
    sts: {
      cells: { blue: '#98a4af', blue_dark: '#75818d' },
      signs: [
        { rect: STS_SIDE_SIGN, lines: ['LONDON GATEWAY'], ground: '#98a4af', ink: '#ffffff' },
        { rect: STS_HOUSE_SIGN, lines: ['LONDON', 'GATEWAY'], ground: '#eef1f4', ink: INK },
      ],
    },
    asc: {
      cells: { blue: '#b3bbc2', blue_dark: '#7d8892', blue_light: '#d3d8dc' },
      signs: [
        { rect: ASC_NAME, lines: ['LONDON GATEWAY'], ground: WHITE, ink: INK },
        { rect: ASC_MAKER, lines: ['KALMAR'], ground: WHITE, ink: '#c1121a' },
        ...Array.from({ length: ASC_PANEL_COUNT }, (_, i): Sign => {
          const w = ATLAS_PX / ASC_PANEL_COUNT
          return { rect: [i * w + 6, ASC_PANELS[1] + 6, (i + 1) * w - 6, ASC_PANELS[3] - 6], lines: [String(i + 1)], ground: '#56616b', ink: '#ffffff' }
        }),
      ],
    },
    shc: {
      cells: { red: '#d4d8db', red_dark: '#8d969e' },
      signs: [
        { rect: SHC_MAKER, lines: ['KALMAR'], ground: '#e8641b', ink: '#ffffff' },
        { rect: SHC_NAME, lines: ['LONDON GATEWAY'], ground: '#d4d8db', ink: INK },
      ],
    },
  },
}

/** A made-up terminal or a test bench: the models' own colours, no operator's name. */
const UNNAMED: MachineLivery = {
  id: 'unnamed',
  machines: {
    sts: {
      cells: {},
      signs: [
        { rect: STS_SIDE_SIGN, lines: ['CONTAINER TERMINAL'], ground: '#2150b0', ink: '#ffffff' },
        { rect: STS_HOUSE_SIGN, lines: ['CONTAINER', 'TERMINAL'], ground: '#eef1f4', ink: '#2150b0' },
      ],
    },
    asc: { cells: {}, signs: [{ rect: ASC_NAME, lines: ['CONTAINER TERMINAL'], ground: WHITE, ink: '#1b4f93' }] },
    shc: { cells: {}, signs: [{ rect: SHC_NAME, lines: ['CONTAINER TERMINAL'], ground: '#c1121a', ink: '#ffffff' }] },
  },
}

/** The livery of a config's machines; null where the models' own (TTI Algeciras) is right. */
export function machineLiveryOf(config: Pick<ScenarioConfig, 'name' | 'site'>): MachineLivery | null {
  const id = terminalOf(config)?.id
  if (id === 'tti-algeciras') return null
  return id === LONDON_GATEWAY.id ? LONDON_GATEWAY : UNNAMED
}

function paintSign(ctx: CanvasRenderingContext2D, { rect: [x0, y0, x1, y1], lines, ground, ink }: Sign): void {
  ctx.fillStyle = ground
  ctx.fillRect(x0, y0, x1 - x0, y1 - y0)
  ctx.fillStyle = ink
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const lineH = (y1 - y0) / (lines.length + (lines.length > 1 ? 0.3 : 0))
  const size = lineH * (lines.length > 1 ? 0.8 : 0.72)
  ctx.font = `800 ${size}px Arial, Helvetica, sans-serif`
  const widest = Math.max(...lines.map((line) => ctx.measureText(line).width))
  const squeeze = Math.min(1, ((x1 - x0) * 0.9) / widest)
  lines.forEach((line, i) => {
    ctx.save()
    ctx.translate((x0 + x1) / 2, (y0 + y1) / 2 + (i - (lines.length - 1) / 2) * lineH)
    ctx.scale(squeeze, 1)
    ctx.fillText(line, 0, size * 0.05)
    ctx.restore()
  })
}

/** The model's texture with a livery's cells and signs painted over it. */
function repainted(map: THREE.Texture, machine: LiveriedMachine, livery: MachineLivery): THREE.Texture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = ATLAS_PX
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(map.image as CanvasImageSource, 0, 0, ATLAS_PX, ATLAS_PX)
  const { px, cols, names } = CELLS[machine]
  const { cells, signs } = livery.machines[machine]
  for (const [name, colour] of Object.entries(cells)) {
    const i = names.indexOf(name)
    ctx.fillStyle = colour
    ctx.fillRect((i % cols) * px, Math.floor(i / cols) * px, px, px)
  }
  for (const sign of signs) paintSign(ctx, sign)
  const out = new THREE.CanvasTexture(canvas)
  out.flipY = map.flipY
  out.colorSpace = map.colorSpace
  out.wrapS = map.wrapS
  out.wrapT = map.wrapT
  out.magFilter = map.magFilter
  out.minFilter = map.minFilter
  out.anisotropy = map.anisotropy
  out.channel = map.channel
  return out
}

/** Faces that end at or below this height (m) on a standing shuttle carrier are its sills and wheel forks (`SILL_Z1` in `shc.py`). */
export const SHC_SILL_TOP_M = 3.2

/** `geometry` with the red faces at or below the sills moved to the orange cell. `toRoot` places it on the standing machine. */
export function orangeSillGeometry(geometry: THREE.BufferGeometry, toRoot: THREE.Matrix4): THREE.BufferGeometry {
  const uv = geometry.getAttribute('uv')
  const position = geometry.getAttribute('position')
  const index = geometry.getIndex()
  if (!uv || !index) return geometry
  const { px, cols, names } = CELLS.shc
  const cell = px / ATLAS_PX
  const down = Math.floor(names.indexOf('orange') / cols) * cell
  const at = new THREE.Vector3()
  const heights = Float32Array.from({ length: position.count }, (_, i) => at.fromBufferAttribute(position, i).applyMatrix4(toRoot).y)
  const moved = new Set<number>()
  for (let i = 0; i < index.count; i += 3) {
    const face = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]
    if (face.every((v) => heights[v] <= SHC_SILL_TOP_M && uv.getX(v) < cell && uv.getY(v) < cell)) for (const v of face) moved.add(v)
  }
  if (moved.size === 0) return geometry
  const next = new Float32Array(uv.count * 2)
  for (let i = 0; i < uv.count; i++) next.set([uv.getX(i), uv.getY(i) + (moved.has(i) ? down : 0)], i * 2)
  const out = geometry.clone()
  out.setAttribute('uv', new THREE.BufferAttribute(next, 2))
  return out
}

const materials = new WeakMap<THREE.Material, Map<string, THREE.Material>>()
const geometries = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>()

/**
 * A copy of a loaded model in a terminal's livery (the model itself for TTI, or where there is no canvas to paint on). Its
 * materials and geometry are kept with the model for the life of the page, as the model's own are: never dispose them.
 */
export function inLivery(source: THREE.Object3D, machine: LiveriedMachine, livery: MachineLivery | null): THREE.Object3D {
  if (!livery || typeof document === 'undefined') return source
  const root = source.clone(true)
  root.updateMatrixWorld(true)
  const toRoot = root.matrixWorld.clone().invert()
  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    const material = mesh.material as THREE.MeshStandardMaterial
    if (!CELLS[machine].material.includes(material.name) || !material.map?.image) return
    let byLivery = materials.get(material)
    if (!byLivery) materials.set(material, (byLivery = new Map()))
    let painted = byLivery.get(livery.id)
    if (!painted) {
      const copy = material.clone()
      copy.map = repainted(material.map, machine, livery)
      byLivery.set(livery.id, (painted = copy))
    }
    mesh.material = painted
    if (machine !== 'shc' || !livery.orangeSills) return
    let geometry = geometries.get(mesh.geometry)
    if (!geometry) geometries.set(mesh.geometry, (geometry = orangeSillGeometry(mesh.geometry, toRoot.clone().multiply(mesh.matrixWorld))))
    mesh.geometry = geometry
  })
  return root
}
