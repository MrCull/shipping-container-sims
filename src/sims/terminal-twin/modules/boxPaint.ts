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
 * Most boxes stay in fair order (the owner asked for less dirt on 2026-11-12, when speckle on every box read as blotches):
 * `wear` spares about half of them, and rust sits on the frame first.
 */
import * as THREE from 'three'
import type { ContainerSize } from '../scenario/types'
import { CONTACT_HEIGHT_M, contactShadowUniform } from './contactShadow'
import { CORRUGATION_PITCH_M, HERO_GENERATOR_CONSTANTS as G } from './closeupGeometry'
import { paintNoiseTexture } from './hullPaint'
import { CONTAINER_DIMS } from './sceneModel'
import { patchFloodlight } from './floodlight'
import { patchStackShade } from './stackShade'

let wearMap: THREE.Texture | null = null
/** Old paint as four maps (red chips, green rust and dirt runs, blue scratches, alpha grime), made by `assets/generators/tt_assets/wear_map.py`; one per page. */
export function wearMapTexture(): THREE.Texture {
  if (wearMap) return wearMap
  wearMap = typeof document === 'undefined' ? new THREE.Texture() : new THREE.TextureLoader().load(WEAR_MAP_URL)
  wearMap.wrapS = wearMap.wrapT = THREE.RepeatWrapping
  wearMap.flipY = false
  return wearMap
}

export type BoxPaintLevel = 'body' | 'block' | 'stowed' | 'face' | 'hero'

const WEAR_MAP_URL = new URL('../assets/textures/container-wear.webp', import.meta.url).href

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
/** Texels per metre of the wear map (1024 px) where it covers 8 m. */
const WEAR_TEXELS_8M = '128.0'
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
flat ${io} vec4 vBoxOf; // half length, height, code, face
flat ${io} vec4 vBoxSeed; // four numbers from 0 to 1, the box's own
float boxHash( float n ) { return fract( sin( n * 91.3458 + 3.17 ) * 4753.5453 ); }`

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
uniform sampler2D boxWearMap;
vec4 boxRibAt = vec4( 0.0 ); // pitches along, 1 on the corrugated panel, rib depth over pitch, 1 where a rib is many pixels wide
float boxSlope = 0.0;
float boxDent = 0.0;
float boxWear = 0.0;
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
  boxRibAt = vec4( t, inside, depth / pitch, 1.0 - smoothstep( 0.10, 0.34, pixel ) );
  float valley = 1.0 - 0.25 * ( before + 2.0 * boxRib( t ) + after );
  boxSlope = fine * inside * ( before - after ) / w * depth / pitch;
  // a valley sees less sky than a crest; a shallow roof or a wide door band less so
  float dark = face < 1.5 || ( face > 2.5 && face < 3.5 ) ? 0.27 : 0.14;
  float shade = 1.0 - dark * inside * mix( 0.52, valley, fine );
  float code = vBoxOf.z;
  float seedA = vBoxSeed.x;
  float seedB = vBoxSeed.y;
  float seedC = vBoxSeed.z;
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
  // the frame of a box is grimier than its panels and reads as a dark outline round every one
  float toEdge = roof ? min( hl - abs( vBoxPos.x ), 1.219 - abs( vBoxPos.z ) )
    : min( min( vBoxPos.y, h - vBoxPos.y ), face < 1.5 ? hl - abs( vBoxPos.x ) : 1.219 - abs( vBoxPos.z ) );
  if ( code > 0.0 ) {
    // years of handling: the sheets are not flat, so the light on them is uneven
    boxDent = ( roof ? 0.10 : ${f(DENT_SLOPE)} ) * ( broad.b - 0.5 ) * inside;
    if ( h > ${f(HIGH_CUBE_M)} && ! roof ) {
      // the black and yellow height warning at the top corners of a high cube
      float fromEnd = face < 1.5 ? hl - ${f(G.castLengthM)} - abs( vBoxPos.x ) : 1.219 - ${f(G.castWidthM)} - abs( vBoxPos.z );
      float band = step( 0.0, fromEnd ) * step( fromEnd, 0.36 ) * step( h - ${f(G.railTopM)}, vBoxPos.y );
      float yellow = mix( smoothstep( 0.25 - slantPixel, 0.25 + slantPixel, abs( fract( slant ) - 0.5 ) ), 0.5, smoothstep( 0.3, 0.8, slantPixel ) );
      paint = mix( paint, mix( vec3( 0.015 ), vec3( 0.62, 0.40, 0.03 ), yellow ), 0.9 * band );
    }
    // how hard a life it had: about half the boxes are in good order, a third are worn, one in eight is in a bad way
    float wear = 0.10 + 0.32 * smoothstep( 0.45, 0.60, seedA ) + 0.58 * smoothstep( 0.86, 0.90, seedA );
    float fade = 0.25 + 0.75 * seedC; // years in the sun, which is not the same thing
    float up = roof ? 1.0 : clamp( vBoxPos.y / h, 0.0, 1.0 );
    float patched = 0.0;
    if ( detail > 0.0 && face < 1.5 && seedB > 0.45 ) {
      // a repainted patch between two ribs: it has not faded yet
      vec2 mid = vec2( ( seedC * 1.4 - 0.7 ) * hl, h * ( 0.28 + 0.4 * boxHash( code + 5.0 ) ) );
      vec2 half2 = vec2( 0.3 + 0.7 * seedA, 0.22 + 0.35 * seedC );
      vec2 edge = half2 - abs( vBoxPos.xy - mid );
      patched = smoothstep( 0.0, 0.03 + pixel * pitch, min( edge.x, edge.y ) ) * step( 0.0, vBoxPos.z * ( seedA - 0.5 ) );
    }
    // no two boxes were painted from one tin, and a wall is welded from sheets that weather a touch differently
    paint *= 0.80 + 0.32 * vBoxSeed.w;
    paint *= 0.97 + 0.06 * boxHash( code + floor( ( at.x + 40.0 ) / 1.2 ) );
    // the sun chalks the paint: a roof goes pale and dull in a few years, a wall mostly near its top
    float chalk = ( roof ? 0.08 + 0.26 * fade : 0.03 + 0.13 * fade * up ) * ( 0.6 + 0.8 * broad.r ) * ( 1.0 - 0.9 * patched );
    float grey = dot( paint, vec3( 0.2126, 0.7152, 0.0722 ) );
    paint = mix( vec3( grey ), paint, 1.0 - ( roof ? 0.20 : 0.12 ) * fade );
    paint = mix( paint, vec3( 0.5 * grey ) + vec3( 0.225, 0.215, 0.195 ), chalk );
    paint *= 1.0 + 0.14 * ( broad.g - 0.5 );
    // rain leaves grime where it stands on a roof and where it runs off
    float stain = smoothstep( 0.52, 0.80, roof ? 0.6 * broad.a + 0.4 * broad.g : broad.g );
    paint = mix( paint, vec3( 0.050, 0.045, 0.040 ), ( roof ? 0.24 + 0.36 * wear : 0.05 + 0.16 * wear ) * stain * ( 1.0 - patched ) );
    float rust = 0.0;
    float run = 0.0;
    if ( detail > 0.0 ) {
      // chips, runs, scratches and grime of a square of old paint (wear_map.py), once at 8 m and once at 2 m
      vec4 worn = textureLod( boxWearMap, q * 0.125, log2( metres * ${WEAR_TEXELS_8M} ) - 0.5 );
      vec4 close = textureLod( boxWearMap, q * 0.5 + 0.37, log2( metres * 512.0 ) - 0.5 );
      float frame = 1.0 - smoothstep( 0.03, 0.22, toEdge );
      float bare = detail * ( 1.0 - patched );
      paint *= 1.0 + bare * ( ( roof ? 0.65 : 0.35 ) + 0.35 * wear ) * ( 0.6 * worn.a + 0.4 * close.a - 0.5 );
      // spreaders and neighbours scrape along the crests
      paint = mix( paint, 0.55 * paint + vec3( 0.16, 0.155, 0.145 ), bare * ( 0.25 + 0.5 * wear ) * max( worn.b, 0.7 * close.b ) * ( 1.0 - 0.8 * valley * inside ) );
      if ( roof ) paint = mix( paint, vec3( 0.040, 0.034, 0.030 ), bare * ( 0.45 + 0.35 * wear ) * smoothstep( 0.30, 0.85, worn.g ) );
      // rust: at the castings, rails and posts first, over the panel only on a box in a bad way
      float limit = 1.02 - 0.20 * wear - ( 0.10 + 0.24 * wear ) * frame;
      float chip = smoothstep( limit - 0.05, limit + 0.03, 0.72 * worn.r + 0.28 * close.r + 0.10 * ( broad.b - 0.5 ) );
      run = bare * wear * smoothstep( 0.35, 0.95, worn.g ) * ( roof ? 0.4 : 0.35 + 0.65 * smoothstep( 0.3, 1.0, up ) );
      paint = mix( paint, paint * vec3( 0.66, 0.44, 0.32 ) + vec3( 0.030, 0.012, 0.004 ), 0.75 * run );
      rust = bare * chip;
      paint = mix( paint, mix( vec3( 0.20, 0.075, 0.028 ), vec3( 0.060, 0.030, 0.019 ), close.a ), 0.92 * rust );
    }
    // the frame, dark with grime and handling; from far off it is thinner than a pixel and melts into the box
    float rim = 1.0 - smoothstep( 0.045, 0.105 + 0.5 * metres, toEdge );
    paint *= 1.0 - ( 0.45 + 0.22 * wear ) * rim * mix( 0.35, 1.0, detail );
    // road dust low on the walls, dust lying in the roof's valleys
    float dust = roof ? 0.12 * valley * inside * fine : 0.12 * ( 1.0 - smoothstep( 0.0, 0.9, vBoxPos.y ) );
    paint = mix( paint, vec3( 0.12, 0.11, 0.095 ), dust * ( 0.4 + 0.6 * wear ) );
    boxWear = clamp( rust + run * 0.4 + ( roof ? 0.5 : 0.35 * fade ) + 0.4 * ( broad.g - 0.5 ), 0.0, 1.0 );
  }
  return paint * shade;
}`

/**
 * The sun at a slant: each rib throws a shadow into the valley beside it. `x` is how far (in pitches) a point stands from the
 * next crest towards the sun; the shadow of that crest falls `rise` rib depths per pitch. Ribs finer than a pixel take the mean.
 */
const RIB_SHADOWS = /* glsl */ `
#if NUM_DIR_LIGHTS > 0
  if ( boxRibAt.y > 0.5 ) {
    vec3 toSun = directionalLights[ 0 ].direction;
    float across = dot( toSun, vBoxAxis );
    float rise = max( dot( toSun, nonPerturbedNormal ), 0.02 ) / max( abs( across ), 0.02 ) / boxRibAt.z;
    float x = fract( ${f(0.5 - RIB_CREST)} - sign( across ) * boxRibAt.x );
    float hidden = smoothstep( 0.0, 0.3, 1.0 - boxRib( boxRibAt.x ) - x * rise ) * step( x, ${f(1 - 2 * RIB_CREST)} );
    float mean = 0.8 * min( 1.0 / rise, ${f(0.9 * (1 - 2 * RIB_CREST))} );
    float sunlit = 1.0 - 0.55 * mix( mean, hidden, boxRibAt.w );
    reflectedLight.directDiffuse *= sunlit;
    reflectedLight.directSpecular *= sunlit;
  }
#endif`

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
    shader.uniforms.boxWearMap = { value: wearMapTexture() }
    patchFloodlight(shader)
    patchStackShade(shader)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${decl}${VARYINGS('out')}${VERTEX_FUNCTIONS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n  ${main}\n  vBoxSeed = vec4( boxHash( vBoxOf.z ), boxHash( vBoxOf.z + 17.0 ), boxHash( vBoxOf.z + 41.0 ), boxHash( vBoxOf.z + 71.0 ) );\n  ${vertexAxis(level)}`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>${VARYINGS('in')}${fragmentFunctions(level)}${framed ? FRAME_FUNCTIONS : ''}`)
      .replace(
        '#include <roughnessmap_fragment>',
        `diffuseColor.rgb = boxSteel( diffuseColor.rgb )${framed ? ' * boxFrame()' : ''};
#include <roughnessmap_fragment>
  roughnessFactor = mix( 0.42, 0.92, boxWear );`,
      )
    // a hero face has its corrugation as geometry: only the dents tilt it
    const slope = level === 'hero' ? 'boxDent' : '( boxSlope + boxDent )'
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>\n  normal = normalize( normal + ${slope} * vBoxAxis );`,
    )
    shader.fragmentShader = shader.fragmentShader.replace('#include <aomap_fragment>', `#include <aomap_fragment>${RIB_SHADOWS}`)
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
