/**
 * The light of the high masts after dark. A working terminal is lit all night, so the ground and the boxes get a pool of
 * light under every mast. No real light and no draw call: how bright every place is stands in a small map seen from above,
 * worked out once per scenario, and the ground and box materials read it once. Machines and ships are lit by the lamp light
 * of `AtmosphereRig` (its sun, turned into a floodlight at night); the country round the terminal stays dark.
 */
import * as THREE from 'three'

/** Height of the lamps (m), as the mast glow. */
const LAMP_M = 31
/** Beyond this a mast adds nothing to see (m). */
const REACH_M = 95
export const FLOOD_CELL_M = 4
/** The map never has more cells than this along a side; a larger terminal gets larger cells. */
const MAX_CELLS = 512
/** Light in the map that counts as full: right under one mast with its neighbours a normal distance away. */
const FULL = 1.7

export interface FloodMap {
  cols: number
  rows: number
  cellM: number
  /** One byte per cell: 0 dark, 255 as bright as under a mast. */
  data: Uint8Array<ArrayBuffer>
  /** x, z of the corner and one over the size, for the shader. */
  frame: [number, number, number, number]
}

/** How much of its light a lamp gives level ground `d` metres from its foot (1 right under it), down to 0 at the reach. */
export function lampLight(d: number): number {
  if (d >= REACH_M) return 0
  const fall = Math.pow(1 + (d / LAMP_M) ** 2, -1.5)
  return fall * (1 - (d / REACH_M) ** 2)
}

/** The brightness of the ground under lamps at `spots` (x, z), or null when there are none. */
export function floodMapOf(spots: readonly (readonly [number, number])[]): FloodMap | null {
  if (spots.length === 0) return null
  const xs = spots.map(([x]) => x)
  const zs = spots.map(([, z]) => z)
  const minX = Math.min(...xs) - REACH_M
  const minZ = Math.min(...zs) - REACH_M
  const width = Math.max(...xs) + REACH_M - minX
  const depth = Math.max(...zs) + REACH_M - minZ
  const cellM = Math.max(FLOOD_CELL_M, width / MAX_CELLS, depth / MAX_CELLS)
  const cols = Math.ceil(width / cellM)
  const rows = Math.ceil(depth / cellM)
  const light = new Float32Array(cols * rows)
  const reach = Math.ceil(REACH_M / cellM)
  for (const [x, z] of spots) {
    const c0 = Math.floor((x - minX) / cellM)
    const r0 = Math.floor((z - minZ) / cellM)
    for (let r = Math.max(0, r0 - reach); r <= Math.min(rows - 1, r0 + reach); r++) {
      for (let c = Math.max(0, c0 - reach); c <= Math.min(cols - 1, c0 + reach); c++) {
        light[r * cols + c] += lampLight(Math.hypot(minX + (c + 0.5) * cellM - x, minZ + (r + 0.5) * cellM - z))
      }
    }
  }
  return { cols, rows, cellM, data: Uint8Array.from(light, (v) => Math.round(255 * Math.min(1, v / FULL))), frame: [minX, minZ, 1 / (cols * cellM), 1 / (rows * cellM)] }
}

const mapTexture = (data: Uint8Array<ArrayBuffer>, cols: number, rows: number, format: THREE.PixelFormat = THREE.RedFormat): THREE.DataTexture => {
  const t = new THREE.DataTexture(data, cols, rows, format)
  t.minFilter = t.magFilter = THREE.LinearFilter
  t.unpackAlignment = 1
  t.needsUpdate = true
  return t
}

const dark = (): THREE.DataTexture => mapTexture(new Uint8Array(1), 1, 1)

/** Shared by every patched material and by the water. */
export const lampUniforms = {
  floodMap: { value: dark() },
  floodFrame: { value: new THREE.Vector4() },
  floodGlow: { value: 0 },
  /** The quay cranes' own lights and where ships lie, along the quay (`workLights.ts#QuayStrip`). */
  quayMap: { value: mapTexture(new Uint8Array(4), 1, 1, THREE.RGBAFormat) },
  quayFrame: { value: new THREE.Vector2() },
}
const uniforms = lampUniforms
export const LAMP_GLSL = /* glsl */ `uniform sampler2D floodMap;
uniform vec4 floodFrame;
uniform float floodGlow;
uniform sampler2D quayMap;
uniform vec2 quayFrame;
/** Under the portals, under the booms, a ship alongside: at a place along the quay. */
vec3 quayAt(float x) {
  return texture2D(quayMap, vec2((x - quayFrame.x) * quayFrame.y, 0.5)).rgb;
}
float mastLight(vec2 at) {
  return texture2D(floodMap, (at - floodFrame.xy) * floodFrame.zw).r;
}`

/** Puts a terminal's map in force (null: no masts) and returns its texture, for the caller to dispose of. */
export function useFloodMap(map: FloodMap | null): THREE.Texture {
  const texture = map ? mapTexture(map.data, map.cols, map.rows) : dark()
  uniforms.floodMap.value = texture
  uniforms.floodFrame.value.fromArray(map?.frame ?? [0, 0, 0, 0])
  return texture
}

/** Puts a quay strip in force and returns its texture: set `needsUpdate` when its data changes, and dispose of it. */
export function useQuayStrip(strip: { data: Uint8Array<ArrayBuffer>; frame: [number, number] }): THREE.Texture {
  const texture = mapTexture(strip.data, strip.data.length / 4, 1, THREE.RGBAFormat)
  uniforms.quayMap.value = texture
  uniforms.quayFrame.value.fromArray(strip.frame)
  return texture
}

/** 0 by day to 1 at night. */
export function setFloodGlow(glow: number): void {
  uniforms.floodGlow.value = glow
}

type Shader = { uniforms: Record<string, THREE.IUniform>; fragmentShader: string }

/** Lamp light on a lit material inside the terminal (from inside its `onBeforeCompile`, before the stack shade is added). */
export function patchFloodlight(shader: Shader): void {
  Object.assign(shader.uniforms, uniforms)
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${LAMP_GLSL}`)
    // in front of `main`, where the position in view space is declared
    .replace(
      'void main() {',
      /* glsl */ `float lampHere() {
  vec3 at = cameraPosition - transpose( mat3( viewMatrix ) ) * vViewPosition;
  float lamp = mastLight( at.xz );
  if ( at.z > -80.0 && at.z < 50.0 ) {
    // the cranes' work lights: between their legs, and from the boom over the ship
    vec3 quay = quayAt( at.x );
    lamp += 0.85 * quay.r * smoothstep( -6.0, 4.0, at.z ) * ( 1.0 - smoothstep( 30.0, 50.0, at.z ) );
    lamp += 1.0 * quay.g * smoothstep( -80.0, -62.0, at.z ) * ( 1.0 - smoothstep( -6.0, 4.0, at.z ) );
  }
  return min( lamp, 1.2 );
}
void main() {`,
    )
    .replace(
      '#include <lights_fragment_end>',
      /* glsl */ `#include <lights_fragment_end>
  if ( floodGlow > 0.0 ) {
    mat3 floodWorld = transpose( mat3( viewMatrix ) );
    float lamp = lampHere();
    // the lamps stand all round, so a wall gets about half of what level ground does
    float facing = 0.5 + 0.5 * max( 0.0, ( floodWorld * normal ).y );
    reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3( 1.0, 0.86, 0.66 ) * ( 1.35 * floodGlow * lamp * facing );
  }`,
    )
}

/** Land that runs from under the masts out into the dark (truck park, access road, verges): lit where a lamp reaches it. */
export function patchLandAtNight(shader: Shader): void {
  patchFloodlight(shader)
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <color_fragment>',
    '#include <color_fragment>\n  if ( floodGlow > 0.0 ) diffuseColor.rgb *= 1.0 - 0.88 * floodGlow * ( 1.0 - min( 1.0, 2.0 * lampHere() ) );',
  )
}

/** `patchLandAtNight` for a plain material with no patch of its own. */
export function landAtNight<T extends THREE.Material>(material: T): T {
  material.onBeforeCompile = patchLandAtNight
  material.customProgramCacheKey = () => 'land-at-night'
  return material
}

/** The land outside the fence has no lamps: it goes dark, so the terminal stands out. */
export function patchUnlitAtNight(shader: Shader): void {
  shader.uniforms.floodGlow = uniforms.floodGlow
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform float floodGlow;')
    .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb *= 1.0 - 0.88 * floodGlow;')
}

/** `patchUnlitAtNight` for a plain material with no patch of its own. */
export function unlitAtNight<T extends THREE.Material>(material: T): T {
  material.onBeforeCompile = patchUnlitAtNight
  material.customProgramCacheKey = () => 'unlit-at-night'
  return material
}
