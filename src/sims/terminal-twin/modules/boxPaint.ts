/**
 * Container steel, drawn in the fragment shader: corrugation at the real pitch on every face, the shade in its valleys,
 * and light weathering (chalked paint, dirt and rust runs, rust along the frame, dusty roofs, a repainted patch, dented sheets) and the height warning of a high cube. It
 * patches the materials of all the levels a box is drawn at, so a box keeps its look from the overview to a close-up,
 * and it adds no draw call, no triangle and no per-instance byte to the instanced boxes.
 *
 * Everything is a function of the box-local position (metres, origin at the bottom centre, length along X) and the box's
 * code: its `liveryIndex` value, tile plus packed tone (`boxLivery.ts`). A box without a tone (a colour-by tint) has
 * code 0 and gets the corrugation only, so its colour still matches the legend.
 *
 * Levels: `body` is the LOD0 mesh (its walls, roof and door leaves are flat panels between modelled rails), `block` the
 * LOD1 box, `stowed` a ship's remain-on-board box (a scaled unit cube, no code), `face` a close-up decal, `hero` a hero face, whose corrugation is geometry
 * and only gets the shade and the weathering. The rib layout is the hero generator's, so no rib moves between levels.
 *
 * Keep the weathering light: the owner asked for less dirt on 2026-11-12, when heavier speckle and streaks read as blotches.
 */
import * as THREE from 'three'
import type { ContainerSize } from '../scenario/types'
import { CONTACT_HEIGHT_M, contactShadowUniform } from './contactShadow'
import { CORRUGATION_PITCH_M, HERO_GENERATOR_CONSTANTS as G } from './closeupGeometry'
import { paintNoiseTexture } from './hullPaint'
import { CONTAINER_DIMS } from './sceneModel'

export type BoxPaintLevel = 'body' | 'block' | 'stowed' | 'face' | 'hero'

/** Rib crest and rib foot, as distances from the rib's middle in pitches (`RIB_TOP_HALF`, `RIB_BASE_HALF` in liveries.py). */
export const RIB_CREST = 0.175
export const RIB_FOOT = 0.3
/** Roof sheets are corrugated less deeply than walls (`ROOF_RIB_DEPTH_M` in hero_containers.py). */
export const ROOF_RIB_DEPTH_M = 0.016
/** The roof sheet starts this far inside the ends (`_build_roof` in hero_containers.py). */
export const ROOF_MARGIN_M = 0.12
/** Boxes taller than this are high cubes and carry the height warning; the width of one black and yellow pair. */
const HIGH_CUBE_M = 2.75
const HIGH_CUBE_STRIPE_M = 0.16
/** Largest tilt of a wall sheet from its dents (rise over run). */
const DENT_SLOPE = 0.22
const DOOR_LEAF_M = 1.064
/** Metres of box per pixel over which the fine weathering (runs, rust, patches) fades out. */
const DETAIL_FADE_M = [0.16, 0.32] as const

/** Face codes in the shader; a close-up or hero face on the -Z side carries its code negated. */
export const FACE_CODE = { side: 1, roof: 2, front: 3, door: 4 } as const

/** Gives a box geometry the attribute the shader takes the box's half length and height from. */
export function withBoxSize(geometry: THREE.BufferGeometry, size: ContainerSize): THREE.BufferGeometry {
  const n = geometry.getAttribute('position').count
  const { length, height } = CONTAINER_DIMS[size]
  const data = new Float32Array(n * 2)
  for (let i = 0; i < n; i++) data.set([length / 2, height], i * 2)
  geometry.setAttribute('boxSize', new THREE.BufferAttribute(data, 2))
  return geometry
}

const f = (n: number): string => n.toFixed(4)

const VARYINGS = (io: 'out' | 'in') => /* glsl */ `
${io} vec3 vBoxPos;
flat ${io} vec3 vBoxAxis;
flat ${io} vec4 vBoxOf; // half length, height, code, face`

/** Per level: its attributes, and how it gets the box-local position and `vBoxOf`. */
const VERTEX_BY_LEVEL: Record<BoxPaintLevel, { decl: string; main: string }> = {
  body: {
    decl: 'in vec2 boxSize;',
    main: `vBoxPos = position;
  vBoxOf = vec4( boxSize, fract( liveryIndex ) > 0.0 ? liveryIndex : 0.0, boxFaceOf( normal ) );`,
  },
  block: {
    decl: 'in vec2 boxSize;',
    main: `vBoxPos = position;
  vBoxOf = vec4( boxSize, fract( liveryIndex ) > 0.0 ? liveryIndex : 0.0, boxFaceOf( normal ) );`,
  },
  // a unit cube scaled by its instance matrix
  stowed: {
    decl: '',
    main: `vec3 boxScale = vec3( length( instanceMatrix[0].xyz ), length( instanceMatrix[1].xyz ), length( instanceMatrix[2].xyz ) );
  vBoxPos = ( position + vec3( 0.0, 0.5, 0.0 ) ) * boxScale;
  vBoxOf = vec4( 0.5 * boxScale.x, boxScale.y, 0.0, boxFaceOf( normal ) );`,
  },
  // a unit quad: `boxFace` is half length, height, code and face; the front, door and -Z side are mirrored by the quad's turn
  face: {
    decl: 'in vec4 boxFace;',
    main: `vBoxOf = vec4( boxFace.xyz, abs( boxFace.w ) );
  vec2 boxUv = uv - 0.5;
  if ( vBoxOf.w < 1.5 ) vBoxPos = vec3( 2.0 * boxFace.x * boxUv.x * sign( boxFace.w ), uv.y * boxFace.y, ${f(1.219)} * sign( boxFace.w ) );
  else if ( vBoxOf.w < 2.5 ) vBoxPos = vec3( 2.0 * boxFace.x * boxUv.x, boxFace.y, ${f(-2.438)} * boxUv.y );
  else if ( vBoxOf.w < 3.5 ) vBoxPos = vec3( -boxFace.x, uv.y * boxFace.y, ${f(2.438)} * boxUv.x );
  else vBoxPos = vec3( boxFace.x, uv.y * boxFace.y, ${f(-2.438)} * boxUv.x );`,
  },
  // a hero part, in the box frame; the -Z side is the +Z model turned about the vertical (a negative face code)
  hero: {
    decl: 'in vec2 boxSize;',
    main: `vBoxPos = position * vec3( sign( heroWear.w ), 1.0, sign( heroWear.w ) );
  vBoxOf = vec4( boxSize, heroWear.z, abs( heroWear.w ) );`,
  },
}

const VERTEX_FUNCTIONS = /* glsl */ `
float boxFaceOf( vec3 n ) {
  return n.y > 0.5 ? 2.0 : abs( n.z ) > 0.5 ? 1.0 : n.x > 0.5 ? 4.0 : n.x < -0.5 ? 3.0 : 0.0;
}`

/** The rib axis in view space; a quad has its own frame, turned about on the -Z side. */
const vertexAxis = (level: BoxPaintLevel): string => {
  const door = 'vec3( 0.0, 1.0, 0.0 )'
  const local =
    level === 'face'
      ? `vBoxOf.w > 3.5 ? ${door} : vec3( vBoxOf.w < 1.5 ? sign( boxFace.w ) : 1.0, 0.0, 0.0 )`
      : `vBoxOf.w > 3.5 ? ${door} : vBoxOf.w > 2.5 ? vec3( 0.0, 0.0, 1.0 ) : vec3( 1.0, 0.0, 0.0 )`
  return `vec3 boxAxis = ${local};
#ifdef USE_INSTANCING
  boxAxis = mat3( instanceMatrix ) * boxAxis;
#endif
  vBoxAxis = normalize( normalMatrix * boxAxis );`
}

const fragmentFunctions = (level: BoxPaintLevel): string => /* glsl */ `
uniform sampler2D boxNoise;
float boxSlope = 0.0;
float boxDent = 0.0;
float boxWear = 0.0;
float boxHash( float n ) { return fract( sin( n * 91.3458 + 3.17 ) * 4753.5453 ); }
// height of the corrugation at t pitches: 1 on a crest, 0 in a valley
float boxRib( float t ) {
  return 1.0 - clamp( ( abs( fract( t ) - 0.5 ) - ${f(RIB_CREST)} ) / ${f(RIB_FOOT - RIB_CREST)}, 0.0, 1.0 );
}
// the corrugated panel of this face: where along it, its span, ribs in the span, rib depth, and 1 inside its frame
void boxPanel( out float along, out vec2 span, out float ribs, out float depth, out float inside ) {
  float hl = vBoxOf.x;
  float h = vBoxOf.y;
  float face = vBoxOf.w;
  depth = ${f(G.ribDepthM)};
  float upright = step( ${f(G.railBottomM)}, vBoxPos.y ) * step( vBoxPos.y, h - ${f(G.railTopM)} );
  if ( face < 1.5 ) {
    along = vBoxPos.x; span = vec2( hl - ${f(G.castLengthM)} ) * vec2( -1.0, 1.0 ); inside = upright;
  } else if ( face < 2.5 ) {
    along = vBoxPos.x; span = vec2( hl - ${f(ROOF_MARGIN_M)} ) * vec2( -1.0, 1.0 ); depth = ${f(ROOF_RIB_DEPTH_M)};
    inside = step( abs( vBoxPos.z ), ${f(1.219 - G.railTopM)} ) * step( h - 0.05, vBoxPos.y );
  } else if ( face < 3.5 ) {
    along = vBoxPos.z; span = vec2( ${f(DOOR_LEAF_M)} ) * vec2( -1.0, 1.0 ); inside = upright;
  } else {
    along = vBoxPos.y; span = vec2( ${f(G.railBottomM)}, h - ${f(G.railTopM)} );
    inside = step( abs( vBoxPos.z ), ${f(DOOR_LEAF_M)} )${level === 'body' ? ' * step( vBoxPos.x, hl - 0.02 )' : ''}; // the leaves, not the bars on them
  }
  ribs = face > 3.5 ? ${f(G.doorBands)} : max( 1.0, floor( ( span.y - span.x ) / ${f(CORRUGATION_PITCH_M)} + 0.5 ) );
  inside *= step( span.x, along ) * step( along, span.y );
}
vec3 boxSteel( vec3 paint ) {
  float along, ribs, depth, inside;
  vec2 span;
  boxPanel( along, span, ribs, depth, inside );
  float hl = vBoxOf.x;
  float h = vBoxOf.y;
  float face = vBoxOf.w;
  float pitch = ( span.y - span.x ) / ribs;
  float t = ( along - span.x ) / pitch;
  // filtered over the pixel's own width, so far ribs melt into their mean shade instead of a moire pattern
  float pixel = length( vec2( dFdx( along ), dFdy( along ) ) ) / pitch;
  float fine = 1.0 - smoothstep( 0.4, 0.85, pixel );
  float w = max( pixel, 0.02 );
  float before = boxRib( t - 0.5 * w );
  float after = boxRib( t + 0.5 * w );
  float valley = 1.0 - 0.25 * ( before + 2.0 * boxRib( t ) + after );
  boxSlope = fine * inside * ( before - after ) / w * depth / pitch;
  // a valley sees less sky than a crest; a shallow roof or a wide door band less so
  float dark = face < 1.5 || ( face > 2.5 && face < 3.5 ) ? 0.27 : 0.14;
  float shade = 1.0 - dark * inside * mix( 0.52, valley, fine );
  float code = vBoxOf.z;
  float seedA = boxHash( code );
  float seedB = boxHash( code + 17.0 );
  float seedC = boxHash( code + 41.0 );
  bool roof = face > 1.5 && face < 2.5;
  // the plane of the face in metres: along it, and up it (a roof: across the box); every face and box has its own piece of the noise
  vec2 at = roof ? vBoxPos.xz : face < 1.5 ? vec2( vBoxPos.x + step( 0.0, vBoxPos.z ) * 17.0, vBoxPos.y ) : vec2( vBoxPos.z + face * 9.0, vBoxPos.y );
  vec2 q = at + vec2( seedB, seedC ) * 61.0;
  vec4 broad = texture2D( boxNoise, q * 0.047 );
  // from far away the runs and the rust are finer than a pixel: not read, not drawn
  float metres = max( length( dFdx( q ) ), length( dFdy( q ) ) ); // per pixel, taken before the branch
  float detail = 1.0 - smoothstep( ${f(DETAIL_FADE_M[0])}, ${f(DETAIL_FADE_M[1])}, metres );
  float slant = ( vBoxPos.y + ( roof ? 0.0 : face < 1.5 ? vBoxPos.x : vBoxPos.z ) ) / ${f(HIGH_CUBE_STRIPE_M)};
  float slantPixel = fwidth( slant );
  if ( code > 0.0 ) {
    // years of handling: the sheets are not flat, so the light on them is uneven
    boxDent = ${f(DENT_SLOPE)} * ( broad.b - 0.5 ) * inside;
    if ( h > ${f(HIGH_CUBE_M)} && ! roof ) {
      // the black and yellow height warning at the top corners of a high cube
      float fromEnd = face < 1.5 ? hl - ${f(G.castLengthM)} - abs( vBoxPos.x ) : 1.219 - ${f(G.castWidthM)} - abs( vBoxPos.z );
      float band = step( 0.0, fromEnd ) * step( fromEnd, 0.36 ) * step( h - ${f(G.railTopM)}, vBoxPos.y );
      float yellow = mix( smoothstep( 0.25 - slantPixel, 0.25 + slantPixel, abs( fract( slant ) - 0.5 ) ), 0.5, smoothstep( 0.3, 0.8, slantPixel ) );
      paint = mix( paint, mix( vec3( 0.015 ), vec3( 0.62, 0.40, 0.03 ), yellow ), 0.9 * band );
    }
    float wear = 0.25 + 0.75 * seedA * seedA;
    float up = roof ? 1.0 : clamp( vBoxPos.y / h, 0.0, 1.0 );
    float fromTop = 1.0 - up;
    float patched = 0.0;
    if ( detail > 0.0 && face < 1.5 && seedB > 0.66 ) {
      // a repainted patch between two ribs: it has not chalked yet
      vec2 mid = vec2( ( seedC * 1.4 - 0.7 ) * hl, h * ( 0.28 + 0.4 * boxHash( code + 5.0 ) ) );
      vec2 half2 = vec2( 0.3 + 0.7 * seedA, 0.22 + 0.35 * seedC );
      vec2 edge = half2 - abs( vBoxPos.xy - mid );
      patched = smoothstep( 0.0, 0.03 + pixel * pitch, min( edge.x, edge.y ) ) * step( 0.0, vBoxPos.z * ( seedA - 0.5 ) );
    }
    // sun: the paint chalks, most on the roof and high on the walls
    float chalk = ( roof ? 0.42 : 0.10 + 0.14 * up ) * ( 0.35 + 0.65 * wear ) * ( 0.45 + 1.1 * broad.r ) * ( 1.0 - 0.8 * patched );
    float grey = dot( paint, vec3( 0.2126, 0.7152, 0.0722 ) );
    paint = mix( paint, vec3( 0.55 * grey ) + vec3( 0.135, 0.130, 0.118 ), chalk );
    paint *= 1.0 + 0.16 * ( broad.g - 0.5 );
    float rust = 0.0;
    float run = 0.0;
    if ( detail > 0.0 ) {
      vec4 grain = textureLod( boxNoise, q * 0.31, log2( metres * 0.31 * 256.0 ) - 0.5 );
      vec4 runs = textureLod( boxNoise, vec2( q.x * 0.21, q.y * 0.016 + seedA ), log2( metres * 0.21 * 256.0 ) - 0.5 );
      // rain carries dirt and rust down the walls (across a roof) from the rails
      run = detail * smoothstep( 0.60, 0.88, runs.r ) * ( roof ? 0.7 : 1.0 - smoothstep( 0.05, 0.35 + 0.6 * runs.b, fromTop ) );
      paint *= 1.0 - 0.30 * wear * run * ( 1.0 - patched );
      float rustRun = smoothstep( 0.70, 0.92, runs.g ) * ( roof ? 0.4 : 1.0 - smoothstep( 0.02, 0.10 + 0.5 * runs.a, fromTop ) );
      // rust takes the frame first: rails, posts and castings
      float toEdge = roof ? min( hl - abs( vBoxPos.x ), 1.219 - abs( vBoxPos.z ) )
        : min( min( vBoxPos.y, h - vBoxPos.y ), face < 1.5 ? hl - abs( vBoxPos.x ) : 1.219 - abs( vBoxPos.z ) );
      float frame = 1.0 - smoothstep( 0.05, 0.24, toEdge );
      float spots = smoothstep( 0.88 - 0.24 * frame - 0.10 * wear, 1.04 - 0.24 * frame - 0.10 * wear, 0.62 * grain.r + 0.38 * broad.b );
      rust = detail * clamp( spots * ( 0.45 + 0.55 * frame ) + 0.5 * rustRun, 0.0, 1.0 ) * wear * ( 1.0 - patched );
      paint = mix( paint, mix( vec3( 0.17, 0.066, 0.026 ), vec3( 0.075, 0.034, 0.020 ), grain.g ), 0.75 * rust );
    }
    // road dust low on the walls, dust lying in the roof's valleys
    float dust = roof ? 0.20 * valley * inside * fine + 0.16 * smoothstep( 0.45, 0.8, broad.a ) : 0.16 * ( 1.0 - smoothstep( 0.0, 0.9, vBoxPos.y ) );
    paint = mix( paint, vec3( 0.19, 0.175, 0.15 ), dust * ( 0.4 + 0.6 * wear ) );
    boxWear = clamp( rust + run * 0.4 + chalk + 0.3 * ( broad.g - 0.5 ), 0.0, 1.0 );
  }
  return paint * shade;
}`

/** The frame of a box drawn as a plain block or a flat decal: rail and post edges, corner castings with their holes, a 20 ft box's fork pockets. */
const FRAME_FUNCTIONS = /* glsl */ `
float boxFrame() {
  float hl = vBoxOf.x;
  float h = vBoxOf.y;
  float face = vBoxOf.w;
  float side = face < 1.5 ? vBoxPos.x : vBoxPos.z;
  float half1 = face < 1.5 ? hl : 1.219;
  float post = face < 1.5 ? ${f(G.castLengthM)} : ${f(G.castWidthM)};
  if ( face > 1.5 && face < 2.5 ) return 1.0;
  float px = fwidth( side ) + fwidth( vBoxPos.y );
  float near = 1.0 - smoothstep( 0.05, 0.2, px );
  if ( px > 0.7 ) return 1.0; // too far off for a rail to show
  float inX = half1 - abs( side );
  float inY = min( vBoxPos.y, h - vBoxPos.y );
  float shade = 1.0;
  // the panel is set back: shade under the top rail and beside the posts
  float under = h - ${f(G.railTopM)} - vBoxPos.y;
  if ( inX > post && under > 0.0 ) shade *= 1.0 - 0.38 * ( 1.0 - smoothstep( 0.0, 0.07, under ) );
  if ( vBoxPos.y > ${f(G.railBottomM)} && under > 0.0 && inX > post ) shade *= 1.0 - 0.25 * ( 1.0 - smoothstep( 0.0, 0.05, inX - post ) );
  // castings and the hole in each
  if ( inX < post && inY < 0.118 ) {
    vec2 hole = abs( vec2( inX - 0.5 * post, inY - 0.059 ) );
    shade *= mix( 0.62, hole.x < 0.040 && hole.y < 0.026 ? 0.12 : 0.62, near );
  }
  if ( face < 1.5 && hl < 4.0 && vBoxPos.y < 0.135 && vBoxPos.y > 0.02 && abs( abs( vBoxPos.x ) - 1.025 ) < 0.18 ) shade *= 0.22;
  return shade;
}`

/**
 * Patches `material` for `level`, after any patch it already has (`liveryMaterial`, the contact shadow). The geometry
 * needs the level's attributes: `boxSize` (`withBoxSize`) with `liveryIndex` for `body` and `block`, none for `stowed`,
 * `boxFace` for `face`, `boxSize` and `heroWear` (z code, w face; `heroRenderer.ts`) for `hero`.
 */
export function paintBox(material: THREE.MeshStandardMaterial, level: BoxPaintLevel): void {
  const before = material.onBeforeCompile
  const key = material.customProgramCacheKey()
  const { decl, main } = VERTEX_BY_LEVEL[level]
  const framed = level !== 'body' && level !== 'hero'
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer)
    shader.uniforms.boxNoise = { value: paintNoiseTexture() }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${decl}${VARYINGS('out')}${VERTEX_FUNCTIONS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n  ${main}\n  ${vertexAxis(level)}`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>${VARYINGS('in')}${fragmentFunctions(level)}${framed ? FRAME_FUNCTIONS : ''}`)
      .replace(
        '#include <roughnessmap_fragment>',
        `diffuseColor.rgb = boxSteel( diffuseColor.rgb )${framed ? ' * boxFrame()' : ''};
#include <roughnessmap_fragment>
  roughnessFactor = mix( 0.52, 0.9, boxWear );`,
      )
    // a hero face has its corrugation as geometry: only the dents tilt it
    const slope = level === 'hero' ? 'boxDent' : '( boxSlope + boxDent )'
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>\n  normal = normalize( normal + ${slope} * vBoxAxis );`,
    )
    if (level === 'face') {
      // the box under the decal has the contact shadow; its position here is the quad's, so the same ramp is taken from vBoxPos
      shader.uniforms.contactStrength = contactShadowUniform
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float contactStrength;')
        .replace(
          '#include <opaque_fragment>',
          `outgoingLight *= 1.0 - contactStrength * ( 1.0 - smoothstep( 0.0, ${f(CONTACT_HEIGHT_M)}, vBoxPos.y ) );\n#include <opaque_fragment>`,
        )
    }
  }
  material.customProgramCacheKey = () => `${key}-box-${level}`
}
