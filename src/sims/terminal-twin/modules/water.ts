/**
 * The sea and the channel: a flat plane whose shader adds moving waves, mirrors the sky (`modules/skyDome.ts`) and the
 * sun, and takes the sun's shadows (a ship darkens the water beside it). One material for every water plane, one draw
 * call each, no reflection pass. Display colours like the sky, so far water meets the horizon without a seam.
 */
import * as THREE from 'three'
import { SKY_GLSL, type SkyUniforms } from './skyDome'
import { surfaceTextures } from './surfaceTextures'

export function createWaterMaterial(sky: SkyUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: 'water',
    // the light uniforms are this material's own (three.js fills them); the sky's are shared by reference
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), ...sky, waveMap: { value: surfaceTextures().waves } },
    lights: true,
    toneMapped: false,
    vertexShader: /* glsl */ `
varying vec3 vWorld;
#include <common>
#include <shadowmap_pars_vertex>
void main() {
  #include <beginnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #include <project_vertex>
  #include <worldpos_vertex>
  #include <shadowmap_vertex>
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
}`,
    fragmentShader: /* glsl */ `
varying vec3 vWorld;
uniform sampler2D waveMap;
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${SKY_GLSL}
void main() {
  vec3 view = cameraPosition - vWorld;
  float away = length(view);
  view /= away;
  // small waves near the camera; from afar only long ones, so the tiles do not show as a pattern
  float far = smoothstep(250.0, 1100.0, away);
  vec2 small = texture2D(waveMap, vWorld.xz / 31.0 + surfaceTime * vec2(0.018, 0.011)).rg - 0.5;
  vec2 medium = texture2D(waveMap, vWorld.zx / 143.0 - surfaceTime * vec2(0.006, 0.009)).rg - 0.5;
  vec2 large = texture2D(waveMap, mat2(0.8, 0.6, -0.6, 0.8) * vWorld.xz / 911.0 + surfaceTime * 0.002).rg - 0.5;
  float gust = texture2D(noiseMap, vWorld.xz / 1900.0).r;
  vec2 slope = (small * 0.5 * (1.0 - far) + medium * 0.6 * (1.0 - 0.88 * far) + large * 0.22 * far) * (0.35 + 0.75 * gust);
  vec3 normal = normalize(vec3(slope.x, 1.0, slope.y));

  float mirror = min(0.03 + 0.97 * pow(1.0 - max(dot(normal, view), 0.0), 5.0), 0.72);
  vec3 bounce = reflect(-view, normal);
  bounce.y = abs(bounce.y) + 0.02;
  bounce = normalize(bounce);
  float lit = getShadowMask();
  vec3 deep = mix(vec3(0.07, 0.25, 0.35), vec3(0.12, 0.36, 0.44), gust) * mix(0.12, 1.0, skyDaylight) * mix(0.6, 1.0, lit);
  vec3 colour = mix(deep, skyColour(bounce) * 0.94, mirror);
  colour += lit * skyDaylight * vec3(0.55, 0.51, 0.43) * pow(max(dot(bounce, sunDirection), 0.0), 220.0);
  colour = mix(colour, skyHorizon, 0.85 * smoothstep(1500.0, 14000.0, away));
  gl_FragColor = vec4(colour, 1.0);
}`,
  })
}
