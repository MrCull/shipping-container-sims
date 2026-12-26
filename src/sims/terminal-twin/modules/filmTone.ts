/**
 * The picture's colour response: the AgX curve (bright colours fade to white as on film, instead of turning into flat
 * patches) with contrast and saturation put back, so painted steel stays strong. No render pass: it is the tone mapping of
 * every lit material, so it runs for every pixel and is written short: three.js's `AgXToneMapping` with its two input
 * matrices multiplied into one and gamma 2.2 as a polynomial.
 */
import * as THREE from 'three'

const EXPOSURE = 1.6
const CONTRAST = 1.45
const SATURATION = 1.22
export const STOCK_TONE_HOOK = 'vec3 CustomToneMapping( vec3 color ) { return color; }'

/** three.js's constants (tonemapping_pars_fragment), column by column: linear sRGB to Rec. 2020, then the AgX inset. */
const TO_REC2020 = new THREE.Matrix3().fromArray([0.6274, 0.0691, 0.0164, 0.3293, 0.9195, 0.088, 0.0433, 0.0113, 0.8956])
const INSET = new THREE.Matrix3().fromArray([0.856627153315983, 0.137318972929847, 0.11189821299995, 0.0951212405381588, 0.761241990602591, 0.0767994186031903, 0.0482516061458583, 0.101439036467562, 0.811302368396859])

const mat3 = (m: THREE.Matrix3): string => `mat3( ${m.elements.map((e) => e.toFixed(6)).join(', ')} )`

const FILM_TONE_GLSL = /* glsl */ `
vec3 filmLinear( vec3 v ) { return v * v * ( 0.76 + 0.24 * v ); } // about v to the power 2.2
vec3 CustomToneMapping( vec3 color ) {
  vec3 v = ${mat3(INSET.clone().multiply(TO_REC2020))} * ( toneMappingExposure * color );
  v = agxDefaultContrastApprox( clamp( ( log2( max( v, 1e-10 ) ) + 12.47393 ) / 16.5, 0.0, 1.0 ) );
  v = mat3( 1.1271006, -0.1413298, -0.1413298, -0.1106066, 1.1578237, -0.1106066, -0.0164939, -0.0164939, 1.2519364 ) * v; // the AgX outset
  v = LINEAR_REC2020_TO_LINEAR_SRGB * filmLinear( max( v, 0.0 ) );
  v = pow( clamp( v, 0.0, 1.0 ), vec3( ${(CONTRAST / 2.2).toFixed(4)} ) );
  float grey = dot( v, vec3( 0.2126, 0.7152, 0.0722 ) );
  return filmLinear( clamp( mix( vec3( grey ), v, ${SATURATION.toFixed(2)} ), 0.0, 1.0 ) );
}`

/** Call before the first draw. */
export function useFilmTone(renderer: THREE.WebGLRenderer): void {
  THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(STOCK_TONE_HOOK, FILM_TONE_GLSL)
  renderer.toneMapping = THREE.CustomToneMapping
  renderer.toneMappingExposure = EXPOSURE
}
