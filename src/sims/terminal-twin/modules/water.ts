/**
 * The sea and the channel: a flat plane whose shader adds moving waves, mirrors the sky (`modules/skyDome.ts`) and the
 * sun, and takes the sun's shadows (a ship darkens the water beside it). One material for every water plane, one draw
 * call each, no reflection pass. Display colours like the sky, so far water meets the horizon without a seam.
 *
 * `createWakeMaterial` is the same water, disturbed: the patch drawn over the sea round a ship under way (`vesselWake.ts`).
 * Its shading is compiled in by `#define WAKE`, so the sea itself pays nothing for it.
 */
import * as THREE from 'three'
import { SKY_GLSL, type SkyUniforms } from './skyDome'
import { surfaceTextures } from './surfaceTextures'

/**
 * What a ship does to the water at a pixel: adds to the waves' slope and says how much foam and stirred-up pale water
 * lies there, and how much of it all shows. `kind` picks the part of the patch; the attributes are `vesselWake.ts`'s.
 */
const WAKE_GLSL = /* glsl */ `
varying float vKind;
varying vec4 vFlow;
varying vec4 vShape;
struct Wake { vec2 slope; float foam; float pale; float cover; };

/** One train of waves: its slope along the way it runs, gone where a wave is too small on screen to draw. */
float waveTrain(float metres, float lengthM) {
  float phase = metres * 6.2832 / lengthM;
  return cos(phase) * (1.0 - smoothstep(0.7, 2.4, fwidth(phase)));
}

Wake wakeAt(vec2 at) {
  Wake wake = Wake(vec2(0.0), 0.0, 0.0, 0.0);
  float broken = texture2D(noiseMap, at / 47.0 + surfaceTime * 0.002).r;
  float strength = vFlow.z;
  if (vKind < 0.5) {
    // the bow wave: two arms that open out astern, each a few short crests set back like a feather
    float side = abs(vFlow.x);
    float run = vFlow.y;
    float width = 7.0 + 0.055 * run;
    float off = side - (vShape.z * smoothstep(-2.0, 38.0, run) + 0.34 * run);
    float arm = exp(-off * off / (width * width));
    float inner = 0.32 * smoothstep(0.0, 25.0, run) * (1.0 - smoothstep(-width, width, off));
    float crest = waveTrain(run * 0.82 + side * 0.57 + (broken - 0.5) * 7.0, 13.0);
    vec2 across = vec2(-vShape.y, vShape.x) * sign(vFlow.x);
    wake.slope = normalize(across * 0.82 - vShape.xy * 0.57) * crest * (arm + inner) * strength * 0.5;
    wake.foam = strength * arm * (exp(-run / 60.0) + 0.62 * exp(-run / 300.0) * smoothstep(0.0, 0.8, crest));
    wake.cover = min(1.0, 1.6 * (arm + inner) * min(1.0, strength * 3.0));
  } else if (vKind < 1.5) {
    // the propeller's wash: a pale, foaming lane that widens and dies away behind the stern
    float side = abs(vFlow.x) / vShape.z;
    float lane = 1.0 - smoothstep(0.45, 1.0, side + (broken - 0.5) * 0.5);
    float edge = exp(-pow((side - 0.68) * 5.0, 2.0));
    float fresh = exp(-vFlow.w / 45.0);
    wake.pale = strength * lane * (0.35 + 0.65 * fresh);
    wake.foam = strength * (lane * (0.18 + 0.85 * fresh) + edge * 0.35);
    wake.slope = vShape.xy * waveTrain(vFlow.y, 11.0) * lane * strength * 0.2;
    wake.cover = min(1.0, 1.4 * (1.0 - smoothstep(0.7, 1.0, side)) * min(1.0, strength * 2.5));
  } else {
    // round the hull: the wave at the bow and along the plating, and the water pushed about as she goes sideways
    vec2 size = vShape.xy;
    float along = vFlow.x / size.x;
    float half_ = size.y * 0.5 * (1.0 - 0.94 * pow(smoothstep(0.80, 1.0, along), 1.7)) * (1.0 - 0.15 * smoothstep(0.06, 0.0, along));
    vec2 away = vec2(max(vFlow.x - size.x, 0.0) - max(-vFlow.x, 0.0), sign(vFlow.y) * max(abs(vFlow.y) - half_, 0.0));
    float gap = length(away);
    float ahead = strength;
    float sideways = vFlow.w;
    float push = abs(sideways);
    float lee = step(0.0, -sideways * vFlow.y); // 1 on the side she comes from
    float beside = exp(-gap / 5.0);
    float bone = smoothstep(0.80, 0.97, along) * exp(-gap / 7.0);
    // the thrusters at bow and stern throw their jets out on the side she comes from
    float jetWidth = 13.0 + 0.3 * gap;
    float fore = (vFlow.x - size.x * 0.86) / jetWidth;
    float aft = (vFlow.x - size.x * 0.05) / (jetWidth * 1.3);
    float jets = lee * (exp(-fore * fore) + exp(-aft * aft)) * exp(-gap / 55.0) * (1.0 - smoothstep(62.0, 84.0, gap));
    float swell = exp(-gap / 38.0) * (1.0 - smoothstep(62.0, 84.0, gap));
    wake.foam = ahead * (0.95 * bone + 0.38 * beside) + push * (0.75 * beside + 1.1 * jets);
    wake.pale = push * min(1.0, jets + 0.55 * swell) + ahead * 0.3 * beside;
    wake.slope = away / max(gap, 0.5) * waveTrain(gap + (broken - 0.5) * 24.0 - surfaceTime * 1.6, 12.0) * swell * (1.0 - bone) * push * 0.34;
    wake.slope += (texture2D(waveMap, at / 13.0 + surfaceTime * vec2(0.03, -0.04)).rg - 0.5) * push * jets * 0.8;
    wake.cover = min(1.0, 1.5 * (swell * push + jets * push + (bone + beside) * ahead));
  }
  // foam lies in lace and patches, not as a coat of paint
  float lace = 0.6 * texture2D(noiseMap, at / 23.0 + surfaceTime * 0.004).r + 0.4 * texture2D(noiseMap, at.yx / 7.3 - surfaceTime * 0.006).r;
  float amount = clamp(wake.foam, 0.0, 1.0);
  wake.foam = min(1.0, amount * 2.5) * smoothstep(0.66 - 0.42 * amount, 0.86 - 0.34 * amount, lace);
  wake.pale = clamp(wake.pale, 0.0, 1.0) * (0.55 + 0.6 * broken);
  return wake;
}`

export function createWaterMaterial(sky: SkyUniforms): THREE.ShaderMaterial {
  return waterMaterial(sky, false)
}

/** The water a ship disturbs, laid over the sea's own (`vesselWake.ts` makes the geometry). */
export function createWakeMaterial(sky: SkyUniforms): THREE.ShaderMaterial {
  return waterMaterial(sky, true)
}

function waterMaterial(sky: SkyUniforms, wake: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: wake ? 'wake' : 'water',
    defines: wake ? { WAKE: '' } : {},
    // the patch lies in the plane of the sea: drawn over it, never into the depth buffer
    ...(wake && { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }),
    // the light uniforms are this material's own (three.js fills them); the sky's are shared by reference
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), ...sky, waveMap: { value: surfaceTextures().waves } },
    lights: true,
    toneMapped: false,
    vertexShader: /* glsl */ `
varying vec3 vWorld;
#ifdef WAKE
attribute float kind;
attribute vec4 flow;
attribute vec4 shape;
varying float vKind;
varying vec4 vFlow;
varying vec4 vShape;
#endif
#include <common>
#include <shadowmap_pars_vertex>
void main() {
  #ifdef WAKE
  vKind = kind;
  vFlow = flow;
  vShape = shape;
  #endif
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
#ifdef WAKE
${WAKE_GLSL}
#endif
void main() {
  #ifdef WAKE
  Wake wake = wakeAt(vWorld.xz);
  if (max(wake.cover, wake.foam) < 0.02) discard; // most of the patch is still water: leave it to the sea
  #endif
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
  #ifdef WAKE
  slope = slope * (1.0 - 0.5 * wake.pale) + wake.slope;
  #endif
  vec3 normal = normalize(vec3(slope.x, 1.0, slope.y));

  float mirror = min(0.03 + 0.97 * pow(1.0 - max(dot(normal, view), 0.0), 5.0), 0.72);
  vec3 bounce = reflect(-view, normal);
  bounce.y = abs(bounce.y) + 0.02;
  bounce = normalize(bounce);
  float lit = getShadowMask();
  vec3 deep = mix(vec3(0.07, 0.25, 0.35), vec3(0.12, 0.36, 0.44), gust) * mix(0.12, 1.0, skyDaylight) * mix(0.6, 1.0, lit);
  #ifdef WAKE
  vec3 light = mix(0.10, 1.0, skyDaylight) * mix(vec3(0.44, 0.57, 0.66), vec3(1.0), lit); // shade on white water is blue
  deep *= 1.0 + 1.1 * dot(wake.slope, normalize(sunDirection.xz + 1e-4)); // the wave faces turned to the light and away from it, which a mirror seen from above does not show
  deep = mix(deep, vec3(0.36, 0.58, 0.60) * light, 0.72 * wake.pale);
  #endif
  vec3 colour = mix(deep, skyColour(bounce) * 0.94, mirror);
  colour += lit * skyDaylight * vec3(0.55, 0.51, 0.43) * pow(max(dot(bounce, sunDirection), 0.0), 220.0);
  #ifdef WAKE
  colour = mix(colour, vec3(0.90, 0.94, 0.95) * light, 0.88 * wake.foam);
  #endif
  colour = mix(colour, skyHorizon, 0.85 * smoothstep(1500.0, 14000.0, away));
  #ifdef WAKE
  gl_FragColor = vec4(colour, max(wake.cover, wake.foam));
  #else
  gl_FragColor = vec4(colour, 1.0);
  #endif
}`,
  })
}
