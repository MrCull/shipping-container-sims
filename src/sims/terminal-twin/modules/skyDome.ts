/**
 * The visible sky: a gradient from the horizon to the zenith, a glow round the sun and slow clouds, in one draw call. It
 * is drawn after everything opaque and at the far plane, so only the pixels nothing else covers are shaded.
 *
 * Colours are display values (sRGB, no tone mapping): at the horizon they equal the fog, which three.js also blends in
 * display space, so distant ground and water fade into the sky without a seam. The water mirrors the same sky
 * (`modules/water.ts`) through the same uniforms, so both follow the time of day together.
 */
import * as THREE from 'three'
import { surfaceTextures } from './surfaceTextures'

export type SkyUniforms = {
  skyHorizon: { value: THREE.Vector3 }
  skyZenith: { value: THREE.Vector3 }
  /** Unit vector towards the sun. */
  sunDirection: { value: THREE.Vector3 }
  /** 0 at night to 1 by day: the sun's glow, the clouds and the water's own colour fade with it. */
  skyDaylight: { value: number }
  /** Seconds the clouds and waves have moved. */
  surfaceTime: { value: number }
  /** Multiplies the water's own colour: a terminal on a brown river (`TerminalScenery.waterTint`). */
  waterTint: { value: THREE.Vector3 }
  noiseMap: { value: THREE.Texture }
}

export function createSkyUniforms(): SkyUniforms {
  return {
    skyHorizon: { value: new THREE.Vector3(0.8, 0.86, 0.91) },
    skyZenith: { value: new THREE.Vector3(0.22, 0.45, 0.74) },
    sunDirection: { value: new THREE.Vector3(0, 1, 0) },
    skyDaylight: { value: 1 },
    surfaceTime: { value: 0 },
    waterTint: { value: new THREE.Vector3(1, 1, 1) },
    noiseMap: { value: surfaceTextures().noise },
  }
}

/** Writes a colour's display (sRGB) values into a uniform. */
export function setDisplayColour(target: THREE.Vector3, colour: THREE.Color): void {
  const c = colour.clone().convertLinearToSRGB()
  target.set(c.r, c.g, c.b)
}

/** GLSL: `skyColour(direction)`, the sky without clouds. */
export const SKY_GLSL = /* glsl */ `
uniform vec3 skyHorizon;
uniform vec3 skyZenith;
uniform vec3 sunDirection;
uniform float skyDaylight;
uniform float surfaceTime;
uniform sampler2D noiseMap;
vec3 skyColour(vec3 direction) {
  vec3 colour = mix(skyHorizon, skyZenith, 1.0 - exp(-max(direction.y, 0.0) * 3.6));
  float sun = max(dot(direction, sunDirection), 0.0);
  return colour + skyDaylight * vec3(1.0, 0.86, 0.62) * (0.22 * pow(sun, 8.0) + 0.35 * pow(sun, 90.0));
}`

export function createSkyDome(uniforms: SkyUniforms): THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> {
  const material = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    toneMapped: false,
    vertexShader: /* glsl */ `
varying vec3 vDirection;
void main() {
  vDirection = position;
  // rotation only: the dome is always centred on the camera, and w as depth puts it at the far plane
  gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0)).xyww;
}`,
    fragmentShader: /* glsl */ `
varying vec3 vDirection;
${SKY_GLSL}
void main() {
  vec3 direction = normalize(vDirection);
  vec3 colour = skyColour(direction);
  if (direction.y > 0.01) {
    vec2 p = direction.xz / (direction.y + 0.12);
    float n = 0.65 * texture2D(noiseMap, p * 0.055 + surfaceTime * 0.0004).r + 0.35 * texture2D(noiseMap, p * 0.19 - surfaceTime * 0.0006).r;
    float cover = smoothstep(0.50, 0.72, n) * smoothstep(0.01, 0.16, direction.y);
    vec3 cloud = mix(skyHorizon * 1.15, vec3(0.97, 0.975, 0.98), skyDaylight) - 0.10 * smoothstep(0.6, 0.85, n) * skyDaylight;
    colour = mix(colour, cloud, 0.8 * cover);
  }
  gl_FragColor = vec4(colour, 1.0);
}`,
  })
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), material)
  dome.name = 'sky'
  dome.frustumCulled = false
  dome.renderOrder = 900 // last of the opaque things
  return dome
}
