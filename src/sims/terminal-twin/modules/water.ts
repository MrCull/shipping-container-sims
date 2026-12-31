/**
 * The sea and the channel: a flat plane whose shader adds moving waves, mirrors the sky (`modules/skyDome.ts`) and the
 * sun, and takes the sun's shadows (a ship darkens the water beside it). One material for every water plane, one draw
 * call each, no reflection pass; at night it mirrors the terminal's lamps from their light maps (`floodlight.ts`). Display colours like the sky, so far water meets the horizon without a seam.
 *
 * `createWakeMaterial` draws what a ship under way does to it, as a thin layer over the sea (`vesselWake.ts`): only the foam, the
 * pale water and the light her waves add or take away. The sea below is not shaded again, and its own program knows nothing of it.
 */
import * as THREE from 'three'
import { LAMP_GLSL, lampUniforms } from './floodlight'
import { SKY_GLSL, type SkyUniforms } from './skyDome'
import { surfaceTextures } from './surfaceTextures'

const SEA_GLSL = /* glsl */ `
/** The terminal's lamps as the sea mirrors them after dark: where a mirrored ray meets the height of the lamps, is there one? */
float lampsMirrored(vec3 from, vec3 ray) {
  float rise = max(ray.y, 0.03);
  float masts = mastLight(from.xz + ray.xz * (33.0 / rise));
  masts *= masts;
  masts *= masts;
  vec2 high = from.xz + ray.xz * (50.0 / rise);
  float cranes = quayAt(high.x).g * smoothstep(-85.0, -50.0, high.y) * (1.0 - smoothstep(0.0, 25.0, high.y));
  if (from.z < 0.0 && ray.z > 0.001) {
    // a ship alongside stands before the masts
    float reach = -from.z / ray.z;
    if (reach * rise < 32.0) masts *= 1.0 - quayAt(from.x + ray.x * reach).b;
  }
  return masts + 0.7 * cranes;
}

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
  vec3 deep = waterTint * mix(vec3(0.07, 0.25, 0.35), vec3(0.12, 0.36, 0.44), gust) * mix(0.12, 1.0, skyDaylight) * mix(0.6, 1.0, lit);
  vec3 colour = mix(deep, skyColour(bounce) * 0.94, mirror);
  colour += lit * skyDaylight * vec3(0.55, 0.51, 0.43) * pow(max(dot(bounce, sunDirection), 0.0), 220.0);
  if (floodGlow > 0.0) colour += floodGlow * (0.1 + mirror) * lampsMirrored(vWorld, bounce) * vec3(1.0, 0.8, 0.52);
  colour = mix(colour, skyHorizon, 0.85 * smoothstep(1500.0, 14000.0, away));
  gl_FragColor = vec4(colour, 1.0);
}`

/**
 * What a ship does to the water at a pixel: adds to the waves' slope and says how much foam and stirred-up pale water
 * lies there. `kind` picks the part of the patch; the attributes are `vesselWake.ts`'s.
 */
const WAKE_GLSL = /* glsl */ `
varying float vKind;
varying vec4 vFlow;
varying vec4 vShape;
struct Wake { vec2 slope; float foam; float pale; };

/** One train of waves: its slope along the way it runs, gone where a wave is too small on screen to draw (grain: metres of water per pixel). */
float waveTrain(float metres, float lengthM, float grain) {
  float turn = 6.2832 / lengthM;
  return cos(metres * turn) * (1.0 - smoothstep(0.7, 2.4, grain * turn));
}

/** A tiling map laid over so many metres of water. The mip level is given, so it may be read inside a branch, and only once. */
vec4 laid(sampler2D map, vec2 at, float metres, vec2 drift, float level) {
  return textureLod(map, at / metres + surfaceTime * drift, level - log2(metres));
}

Wake wakeAt(vec2 at, vec2 atX, vec2 atY) {
  Wake wake = Wake(vec2(0.0), 0.0, 0.0);
  float strength = vFlow.z;
  vec2 spread = vec2(length(atX), length(atY));
  float grain = max(spread.x, spread.y);
  float level = 0.5 * log2(spread.x * spread.y) + 8.0; // of a map one metre wide: 256 pixels are 8 levels
  if (vKind < 1.5 && strength < 0.004) return wake;
  float broken = laid(noiseMap, at, 47.0, vec2(0.002), level).r;
  if (vKind < 0.5) {
    // the bow wave: two arms that open out astern, each a few short crests set back like a feather
    float side = abs(vFlow.x);
    float run = vFlow.y;
    float width = 7.0 + 0.055 * run;
    float off = side - (vShape.z * smoothstep(-2.0, 38.0, run) + 0.34 * run);
    float arm = exp(-off * off / (width * width));
    float inner = 0.32 * smoothstep(0.0, 25.0, run) * (1.0 - smoothstep(-width, width, off));
    float crest = waveTrain(run * 0.82 + side * 0.57 + (broken - 0.5) * 7.0, 13.0, grain);
    vec2 across = vec2(-vShape.y, vShape.x) * sign(vFlow.x);
    wake.slope = normalize(across * 0.82 - vShape.xy * 0.57) * crest * (arm + inner) * strength * 0.5;
    wake.foam = strength * arm * (exp(-run / 60.0) + 0.62 * exp(-run / 300.0) * smoothstep(0.0, 0.8, crest));
  } else if (vKind < 1.5) {
    // the propeller's wash: a pale, foaming lane that widens and dies away behind the stern
    float side = abs(vFlow.x) / vShape.z;
    float lane = 1.0 - smoothstep(0.45, 1.0, side + (broken - 0.5) * 0.5);
    float edge = exp(-pow((side - 0.68) * 5.0, 2.0));
    float fresh = exp(-vFlow.w / 45.0);
    wake.pale = strength * lane * (0.35 + 0.65 * fresh);
    wake.foam = strength * (lane * (0.18 + 0.85 * fresh) + edge * 0.35);
    wake.slope = vShape.xy * waveTrain(vFlow.y, 11.0, grain) * lane * strength * 0.2;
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
    vec2 outward = vec2(away.x * vShape.z - away.y * vShape.w, away.x * vShape.w + away.y * vShape.z) / max(gap, 0.5); // from the ship's frame to the scene's
    wake.slope = outward * waveTrain(gap + (broken - 0.5) * 24.0 - surfaceTime * 1.6, 12.0, grain) * swell * (1.0 - bone) * push * 0.34;
    if (push * jets > 0.01) wake.slope += (laid(waveMap, at, 13.0, vec2(0.03, -0.04), level).rg - 0.5) * push * jets * 0.8;
  }
  float amount = clamp(wake.foam, 0.0, 1.0);
  wake.foam = 0.0;
  if (amount > 0.01) {
    // foam lies in lace and patches, not as a coat of paint
    float lace = 0.6 * laid(noiseMap, at, 23.0, vec2(0.004), level).r
      + 0.4 * laid(noiseMap, at.yx, 7.3, vec2(-0.006), level).r;
    wake.foam = min(1.0, amount * 2.5) * smoothstep(0.66 - 0.42 * amount, 0.86 - 0.34 * amount, lace);
  }
  wake.pale = clamp(wake.pale, 0.0, 1.0) * (0.55 + 0.6 * broken);
  return wake;
}

/** The sea's colour without its small waves: deep water and the sky it mirrors. */
vec3 seaColour(vec3 normal, vec3 view, vec3 deep) {
  float mirror = min(0.03 + 0.97 * pow(1.0 - max(dot(normal, view), 0.0), 5.0), 0.72);
  vec3 bounce = reflect(-view, normal);
  bounce.y = abs(bounce.y) + 0.02;
  return mix(deep, skyColour(normalize(bounce)) * 0.94, mirror);
}

void main() {
  vec2 at = vWorld.xz;
  Wake wake = wakeAt(at, dFdx(at), dFdy(at));
  float white = 0.88 * wake.foam;
  float pale = 0.72 * wake.pale;
  float steep = dot(wake.slope, wake.slope);
  if (max(white, pale) < 0.01 && steep < 0.00002) discard; // most of the patch is still water: leave it to the sea
  vec3 view = cameraPosition - vWorld;
  float away = length(view);
  view /= away;
  // what is laid over the sea: colour times cover, and cover
  vec4 layer = vec4(0.0);
  if (steep > 0.00002) {
    // the light a wave adds to the calm sea, or takes from it
    vec3 deep = waterTint * vec3(0.095, 0.305, 0.395) * mix(0.12, 1.0, skyDaylight);
    vec3 calm = seaColour(vec3(0.0, 1.0, 0.0), view, deep);
    // its faces turned to the sun and away from it differ from above too, where the mirror shows little
    vec3 waves = seaColour(normalize(vec3(wake.slope.x, 1.0, wake.slope.y)), view, deep * (1.0 + 1.1 * dot(wake.slope, normalize(sunDirection.xz + 1e-4))));
    vec3 change = waves - calm;
    layer.a = clamp(-dot(change, vec3(0.333)) / max(dot(calm, vec3(0.333)), 0.001), 0.0, 0.6);
    layer.rgb = max(change + layer.a * calm, 0.0);
  }
  if (max(white, pale) >= 0.01) {
    // shade on white water is blue
    vec3 light = mix(0.10, 1.0, skyDaylight) * mix(vec3(0.44, 0.57, 0.66), vec3(1.0), getShadowMask());
    pale *= 1.0 - white;
    layer = layer * (1.0 - white - pale) + vec4((vec3(0.90, 0.94, 0.95) * white + vec3(0.36, 0.58, 0.60) * pale) * light, white + pale);
  }
  // into the haze like the sea
  float haze = 0.85 * smoothstep(1500.0, 14000.0, away);
  gl_FragColor = vec4(mix(layer.rgb, skyHorizon * layer.a, haze), layer.a);
}`

export function createWaterMaterial(sky: SkyUniforms): THREE.ShaderMaterial {
  return waterMaterial(sky, false)
}

/** The layer a ship lays over the sea (`vesselWake.ts` makes the geometry). */
export function createWakeMaterial(sky: SkyUniforms): THREE.ShaderMaterial {
  return waterMaterial(sky, true)
}

function waterMaterial(sky: SkyUniforms, wake: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: wake ? 'wake' : 'water',
    defines: wake ? { WAKE: '' } : {},
    // the patch lies in the plane of the sea: drawn over it, never into the depth buffer
    ...(wake && { transparent: true, premultipliedAlpha: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }),
    // the light uniforms are this material's own (three.js fills them); the sky's are shared by reference
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), ...sky, ...lampUniforms, waveMap: { value: surfaceTextures().waves } },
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
    fragmentShader: `
varying vec3 vWorld;
uniform sampler2D waveMap;
uniform vec3 waterTint;
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${SKY_GLSL}
${wake ? '' : LAMP_GLSL}
${wake ? WAKE_GLSL : SEA_GLSL}`,
  })
}
