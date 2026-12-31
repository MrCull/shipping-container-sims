/**
 * Painted steel for the vessel hulls: plate seams, slight tone and buckling per plate, rust runs from the deck edge,
 * a worn and stained band at the waterline and fender scuffs, all in the hull's own metres. It patches the livery
 * material, so it adds no draw call and no triangles: a few reads of one small shared noise texture per hull pixel.
 * The baked occlusion (vertex colour, `bake_occlusion` in the generator) does the shading in the corners.
 *
 * Which pixels are plating comes from the atlas tile the vertex is authored on: the hull strip, the topside swatch,
 * the wordmark and the painted marks. Decks and hatch covers only get broad stains. The white houses (walls and cabin
 * decks) get welded seams, salt and dirt, and rust that runs down from the edge of every deck.
 * After dark some cabins have their light on, the lamps over the doors burn, and the quay cranes light the ship below them.
 */
import * as THREE from 'three'
import { patchFloodlight } from './floodlight'

const NOISE_SIZE = 256
/** Cabin windows in the atlas strip `windows` (`vessel_liveries.py`). */
const CABINS = 12

/** Tileable value noise in four independent channels (seeded, so every page draws the same ship). */
export function noisePixels(size = NOISE_SIZE): Uint8Array<ArrayBuffer> {
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const data = new Uint8Array(size * size * 4)
  for (let channel = 0; channel < 4; channel++) {
    const sum = new Float32Array(size * size)
    for (const [cells, amplitude] of [[8, 0.5], [16, 0.26], [32, 0.15], [64, 0.09]] as const) {
      const grid = Array.from({ length: cells * cells }, random)
      const at = (i: number, j: number) => grid[(j % cells) * cells + (i % cells)]
      for (let y = 0; y < size; y++) {
        const fy = (y / size) * cells
        const j = Math.floor(fy)
        const v = (fy - j) ** 2 * (3 - 2 * (fy - j))
        for (let x = 0; x < size; x++) {
          const fx = (x / size) * cells
          const i = Math.floor(fx)
          const u = (fx - i) ** 2 * (3 - 2 * (fx - i))
          const top = at(i, j) * (1 - u) + at(i + 1, j) * u
          const bottom = at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u
          sum[y * size + x] += amplitude * (top * (1 - v) + bottom * v)
        }
      }
    }
    for (let i = 0; i < sum.length; i++) data[i * 4 + channel] = Math.max(0, Math.min(255, (sum[i] - 0.5) * 420 + 128))
  }
  return data
}

let noise: THREE.DataTexture | null = null
/** The noise as a repeating texture, one per page (also the containers', `boxPaint.ts`). */
export function paintNoiseTexture(): THREE.DataTexture {
  if (noise) return noise
  noise = new THREE.DataTexture(noisePixels(), NOISE_SIZE, NOISE_SIZE)
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping
  noise.minFilter = THREE.LinearMipmapLinearFilter
  noise.magFilter = THREE.LinearFilter
  noise.generateMipmaps = true
  noise.anisotropy = 4
  noise.needsUpdate = true
  return noise
}

export interface HullPaintLayout {
  /** Atlas size (px). */
  size: number[]
  /** Pixel rects in tile 0: x0, y0, x1, y1 from the top left. */
  regions: { hull: number[]; wordmark: number[]; draught: number[]; thruster: number[]; windows: number[] }
  swatches: { topside: number[]; deck: number[]; hatch: number[]; white: number[]; lamp: number[] }
}

/** Patches a vessel's livery material (after `liveryMaterial`). `deckY` is the main deck above the waterline; `seed` varies the wear from ship to ship. */
export function paintHull(material: THREE.MeshStandardMaterial, layout: HullPaintLayout, deckY: number, seed: number): void {
  const livery = material.onBeforeCompile
  const rect = ([x0, y0, x1, y1]: number[]) => {
    const f = (v: number) => (v / layout.size[0]).toFixed(6)
    const g = (v: number) => (v / layout.size[1]).toFixed(6)
    return `vec4( ${f(x0 - 1)}, ${g(y0 - 1)}, ${f(x1 + 1)}, ${g(y1 + 1)} )`
  }
  const { windows } = layout.regions
  const anyOf = (rects: number[][]) => `min( 1.0, ${rects.map((r) => `hullIn( uv, ${rect(r)} )`).join(' + ')} )`
  material.onBeforeCompile = (shader, renderer) => {
    livery.call(material, shader, renderer)
    shader.uniforms.hullNoise = { value: paintNoiseTexture() }
    shader.uniforms.hullShape = { value: new THREE.Vector2(deckY, seed) }
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vHullPos;
varying vec3 vHullKind;
varying vec3 vHullNormal;
varying vec2 vHullLit;
float hullIn( vec2 p, vec4 r ) { return step( r.x, p.x ) * step( p.x, r.z ) * step( r.y, p.y ) * step( p.y, r.w ); }`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
  vHullPos = position;
  vHullNormal = normal;
  // which cabin window of the strip, and whether it is a lamp
  vHullLit = vec2( ( uv.x - ${(windows[0]! / layout.size[0]!).toFixed(6)} ) * ${((CABINS * layout.size[0]!) / (windows[2]! - windows[0]!)).toFixed(4)}, hullIn( uv, ${rect(layout.swatches.lamp)} ) );
  vHullKind = vec3(
    ${anyOf([layout.regions.hull, layout.regions.wordmark, layout.regions.draught, layout.regions.thruster, layout.swatches.topside])},
    ${anyOf([layout.swatches.deck, layout.swatches.hatch])},
    ${anyOf([layout.swatches.white, layout.regions.windows])} );`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vHullPos;
varying vec3 vHullKind;
varying vec3 vHullNormal;
varying vec2 vHullLit;
uniform sampler2D hullNoise;
uniform vec2 hullShape;
float hullWear = 0.0;
float hullLamp = 0.0;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  if ( vHullKind.x > 0.5 ) {
    // along the ship on the sides, across it on the transom
    float run0 = vHullPos.x < 0.15 ? vHullPos.z : vHullPos.x + step( 0.0, vHullPos.z ) * 41.0;
    vec2 hp = vec2( run0 + hullShape.y * 97.0, vHullPos.y );
    vec4 broad = texture2D( hullNoise, hp * vec2( 0.006, 0.021 ) );
    vec4 runs = texture2D( hullNoise, hp * vec2( 0.17, 0.0075 ) );
    // strakes 2.9 m high, plates 12 m long, joints staggered from strake to strake
    float strake = floor( hp.y / 2.9 );
    vec2 plate = vec2( hp.x / 12.0 + 0.37 * strake, hp.y / 2.9 );
    vec2 toSeam = abs( fract( plate + 0.5 ) - 0.5 ) * vec2( 12.0, 2.9 );
    vec2 px = max( vec2( fwidth( hp.x ), fwidth( hp.y ) ), vec2( 0.03 ) );
    vec2 line = ( 1.0 - smoothstep( vec2( 0.0 ), px * 1.4, toSeam ) ) * min( vec2( 1.0 ), 0.05 / px );
    float tone = fract( sin( dot( vec2( floor( plate.x ), strake ), vec2( 12.99, 78.23 ) ) ) * 4375.5 ) - 0.5;
    vec3 paint = diffuseColor.rgb;
    float dry = smoothstep( 1.4, 1.9, hp.y );
    // sun and salt lift dark paint a little; the lift is uneven
    paint = mix( paint, paint * 0.86 + vec3( 0.040, 0.043, 0.047 ), dry * ( 0.35 + 0.65 * broad.r ) );
    paint *= 1.0 + 0.10 * tone + 0.22 * ( broad.g - 0.5 );
    paint *= 1.0 - 0.38 * max( line.x * 0.8, line.y );
    // scuppers: dirty water and rust running down from the deck edge
    float drop = clamp( ( hullShape.x - hp.y ) / max( 4.0, hullShape.x - 1.5 ), 0.0, 1.0 );
    float run = smoothstep( 0.60, 0.86, runs.r ) * ( 1.0 - smoothstep( 0.10, 0.45 + 0.6 * runs.b, drop ) ) * dry;
    paint = mix( paint, paint * 0.45 + vec3( 0.085, 0.036, 0.014 ), run * 0.5 );
    paint = mix( paint, paint + vec3( 0.045 ), smoothstep( 0.62, 0.9, runs.g ) * drop * dry * 0.55 );
    // fender height: the topcoat is rubbed along the ship
    float rub = smoothstep( 0.60, 0.80, texture2D( hullNoise, hp * vec2( 0.013, 0.31 ) ).b ) * smoothstep( 2.0, 3.4, hp.y ) * ( 1.0 - smoothstep( 5.5, 8.5, hp.y ) );
    paint = mix( paint, paint * 0.7 + vec3( 0.075, 0.07, 0.066 ), rub * 0.5 );
    // waterline: weed and slime on the red, a pale tide line above it
    float wet = 1.0 - smoothstep( 0.1, 0.35 + 0.9 * runs.a, hp.y );
    paint = mix( paint, vec3( 0.030, 0.040, 0.022 ), wet * 0.72 );
    float tide = smoothstep( 0.2, 0.7, hp.y ) * ( 1.0 - smoothstep( 0.9, 1.5 + broad.b, hp.y ) );
    paint = mix( paint, vec3( 0.30, 0.25, 0.21 ), tide * 0.22 * runs.b );
    diffuseColor.rgb = paint;
    hullWear = clamp( run + rub * 0.6 + 0.35 * broad.g, 0.0, 1.0 );
  } else if ( vHullKind.y > 0.5 ) {
    float stain = texture2D( hullNoise, vHullPos.xz * 0.021 + hullShape.y ).r * 0.6 + texture2D( hullNoise, vHullPos.zx * 0.11 ).g * 0.4;
    diffuseColor.rgb *= 0.74 + 0.5 * stain;
  } else if ( vHullKind.z > 0.5 ) {
    // a wall runs along or across the ship; roofs and undersides only collect dirt
    vec3 facing = abs( vHullNormal );
    float wall = 1.0 - smoothstep( 0.5, 0.8, facing.y );
    vec2 hp = vec2( ( facing.x > facing.z ? vHullPos.z : vHullPos.x ) + hullShape.y * 53.0, vHullPos.y - hullShape.x );
    vec4 broad = texture2D( hullNoise, hp * vec2( 0.031, 0.047 ) );
    vec4 runs = texture2D( hullNoise, hp * vec2( 0.61, 0.021 ) );
    // a cabin's light: the same window all night, about one in three
    float cabin = fract( sin( dot( vec3( floor( vHullLit.x ), floor( hp.y / 2.9 ), dot( sign( vHullNormal ) * step( 0.5, facing ), vec3( 3.0, 0.0, 7.0 ) ) + hullShape.y ), vec3( 12.99, 78.23, 37.7 ) ) ) * 4375.5 );
    hullLamp = ( 1.0 - smoothstep( 0.05, 0.22, diffuseColor.g ) ) * step( 0.66, cabin ) * wall * 0.8;
    float onPaint = smoothstep( 0.35, 0.6, diffuseColor.g ); // not on the window panes
    vec3 paint = diffuseColor.rgb * ( 0.90 + 0.12 * broad.g );
    vec2 px = max( vec2( fwidth( hp.x ), fwidth( hp.y ) ), vec2( 0.012 ) );
    float storey = floor( hp.y / 2.9 );
    vec2 plate = vec2( hp.x / 5.6 + 0.5 * mod( storey, 2.0 ), hp.y / 2.9 );
    vec2 toSeam = abs( fract( plate + 0.5 ) - 0.5 ) * vec2( 5.6, 2.9 );
    vec2 line = ( 1.0 - smoothstep( vec2( 0.0 ), px * 1.3, toSeam ) ) * min( vec2( 1.0 ), 0.018 / px );
    paint *= 1.0 - 0.22 * max( line.x, line.y ) * wall;
    float drop = 1.0 - fract( plate.y );
    float run = smoothstep( 0.66, 0.92, runs.r ) * ( 1.0 - smoothstep( 0.05, 0.30 + 0.7 * runs.b, drop ) ) * wall;
    paint = mix( paint, paint * vec3( 0.72, 0.50, 0.34 ), run * 0.75 );
    float dirt = smoothstep( 0.55, 0.95, runs.g ) * 0.5 * wall + smoothstep( 0.5, 0.9, broad.b ) * 0.35 * smoothstep( 0.6, 1.0, drop );
    paint = mix( paint, paint * vec3( 0.80, 0.79, 0.76 ), dirt );
    diffuseColor.rgb = mix( diffuseColor.rgb, paint, onPaint );
    hullWear = clamp( run + dirt, 0.0, 1.0 );
  }
  hullLamp = max( hullLamp, vHullLit.y * 2.5 );`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
  if ( vHullKind.x > 0.5 ) roughnessFactor = mix( 0.38, 0.82, hullWear );
  else if ( vHullKind.z > 0.5 ) roughnessFactor = mix( 0.45, 0.85, hullWear );`,
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += vec3( 1.0, 0.72, 0.40 ) * hullLamp * floodGlow;')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
  if ( vHullKind.x > 0.5 ) {
    // plating is never flat: it dishes a few millimetres between the frames, which shows as uneven reflections
    vec2 hp = vHullPos.xy + hullShape.y * 31.0;
    float fade = 1.0 / ( 1.0 + 0.004 * length( vViewPosition ) );
    vec2 dish = texture2D( hullNoise, hp * vec2( 0.026, 0.055 ) ).ra - 0.5;
    dish.x += 0.22 * sin( hp.x * 2.094 ) * ( 1.0 - smoothstep( 0.4, 1.6, fwidth( hp.x ) ) );
    vec3 along = normalize( ( viewMatrix * vec4( 1.0, 0.0, 0.0, 0.0 ) ).xyz );
    vec3 upward = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
    normal = normalize( normal + ( along * dish.x + upward * dish.y ) * 0.055 * fade );
  }`,
      )
    patchFloodlight(shader)
  }
  const key = material.customProgramCacheKey()
  material.customProgramCacheKey = () => `${key}-hull`
}
