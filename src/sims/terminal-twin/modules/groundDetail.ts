/**
 * Breaks up the large flat ground colours in the material's own shader, from the world position: no extra draw call and
 * no geometry. `concrete` gets stains, grain and the joints of 7.5 m slabs (faded out where they would be thinner than a
 * pixel, so they never shimmer), `grass` gets broad light and dark patches, `asphalt` gets faded areas and grain, `country`
 * gets fields, scrub and dark tree clumps.
 */
import type * as THREE from 'three'
import { patchFloodlight, patchLandAtNight } from './floodlight'
import { patchStackShade } from './stackShade'
import { surfaceTextures } from './surfaceTextures'

export type GroundKind = 'concrete' | 'grass' | 'asphalt' | 'country' | 'gravel'

const DETAIL: Record<GroundKind, string> = {
  // the bed of a railway track: single stones close by, an even brown-grey from afar
  gravel: /* glsl */ `
  float close = 1.0 - smoothstep(50.0, 220.0, length(vViewPosition));
  float stone = texture2D(groundNoise, vGround.xz / 2.3).r;
  float grit = texture2D(groundNoise, vGround.zx / 0.9 + 0.37).r;
  diffuseColor.rgb *= 0.55 + 0.6 * texture2D(groundNoise, vGround.xz / 41.0).r + close * (1.4 * (stone - 0.5) + 1.1 * (grit - 0.5));
  diffuseColor.rgb *= mix(vec3(1.0), vec3(1.12, 0.98, 0.84), smoothstep(0.5, 0.62, stone));`,
  concrete: /* glsl */ `
  float broadStain = texture2D(groundNoise, vGround.xz / 90.0).r;
  float stain = texture2D(groundNoise, vGround.zx / 13.0).r;
  diffuseColor.rgb *= 0.58 + 0.34 * broadStain + 0.20 * stain + 0.10 * texture2D(groundNoise, vGround.xz / 3.1).r;
  vec2 slab = vGround.xz / 7.5;
  vec2 pixel = max(fwidth(slab), vec2(0.012));
  float coarse = max(pixel.x, pixel.y);
  vec2 toJoint = abs(fract(slab - 0.5) - 0.5);
  float joint = 1.0 - min(smoothstep(0.0, pixel.x * 1.3, toJoint.x), smoothstep(0.0, pixel.y * 1.3, toJoint.y));
  diffuseColor.rgb *= 1.0 - 0.22 * joint * min(1.0, 0.03 / coarse);
  float slabHash = fract(sin(dot(floor(slab), vec2(12.99, 78.23))) * 4375.5);
  float near = 1.0 - smoothstep(0.03, 0.16, coarse);
  // years of tyres and oil: a dark yard with broad stains, and here and there a slab laid again
  diffuseColor.rgb *= vec3(0.225, 0.240, 0.258) * (0.62 + 0.80 * broadStain);
  diffuseColor.rgb *= 1.0 - 0.5 * smoothstep(0.50, 0.72, 0.6 * stain + 0.4 * broadStain);
  diffuseColor.rgb *= 1.0 + near * (0.10 * (slabHash - 0.5) - 0.18 * step(0.88, slabHash) + 0.16 * step(slabHash, 0.06));`,
  // the height shifts the pattern, so a slope is not streaked from top to bottom
  grass: /* glsl */ `
  float broad = texture2D(groundNoise, (vGround.xz + vGround.y * vec2(3.1, 2.3)) / 2600.0).r;
  float patches = texture2D(groundNoise, (vGround.zx + vGround.y * vec2(1.7, 2.9)) / 610.0).r;
  diffuseColor.rgb *= mix(vec3(0.62, 0.62, 0.66), vec3(1.35, 1.02, 1.0), smoothstep(0.3, 0.7, 0.6 * broad + 0.4 * patches));`,
  asphalt: /* glsl */ `
  diffuseColor.rgb *= 0.55 + 0.45 * texture2D(groundNoise, vGround.xz / 97.0).r + 0.30 * texture2D(groundNoise, vGround.zx / 14.0).r + 0.18 * texture2D(groundNoise, vGround.xz / 1.7).r;`,
  country: /* glsl */ `
  vec2 country = vGround.xz + vGround.y * vec2(1.9, 1.3);
  float field = texture2D(groundNoise, country / 1150.0).r;
  float scrub = texture2D(groundNoise, country.yx / 410.0).r;
  float tuft = texture2D(groundNoise, country / 67.0).r;
  diffuseColor.rgb *= 0.62 + 0.5 * field + 0.28 * tuft;
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.5, 0.62, 0.46), smoothstep(0.5, 0.64, 0.6 * scrub + 0.4 * tuft));`,
}

/** Adds the detail to a built-in lit material (Lambert or Standard) and returns it. */
export function withGroundDetail<T extends THREE.Material>(material: T, kind: GroundKind): T {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.groundNoise = { value: surfaceTextures().noise }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = (modelMatrix * vec4(position, 1.0)).xyz;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGround;\nuniform sampler2D groundNoise;')
      .replace('#include <color_fragment>', `#include <color_fragment>\n${DETAIL[kind]}`)
    if (kind === 'concrete' || kind === 'asphalt') {
      patchFloodlight(shader)
      patchStackShade(shader)
    } else patchLandAtNight(shader) // outside the terminal, or on its edge
  }
  material.customProgramCacheKey = () => `ground-${kind}`
  return material
}
