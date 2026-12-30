/**
 * The material of painted buildings (`modules/meshPainter.ts`): window rows and cladding ribs drawn in the shader, so a
 * block of flats is a box and not a texture. Far away, where a window is smaller than a pixel, the pattern fades to its
 * average tone and never shimmers. After dark some windows are lit.
 */
import * as THREE from 'three'
import { patchFloodlight } from './floodlight'
import { FACADE } from './meshPainter'

/**
 * The polygon offset keeps painted ground (parking bays, kerbs) over the slab it lies on when the camera is kilometres away.
 * `daylight` is shared with the sky (1 by day, 0 at night).
 */
export function createFacadeMaterial(daylight: { value: number }): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -4 })
  material.name = 'facade'
  material.onBeforeCompile = (shader) => {
    shader.uniforms.facadeDaylight = daylight
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 facade;\nvarying vec3 vFacade;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFacade = facade;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFacade;\nuniform float facadeDaylight;')
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
  vec2 pane = vFacade.xy / vec2(3.6, 3.2);
  vec2 paneWidth = fwidth(pane);
  float glass = 0.0;
  float litPane = 0.0;
  if (abs(vFacade.z - ${FACADE.windows}.0) < 0.5) {
    vec2 inPane = abs(fract(pane) - 0.5);
    vec2 edge = 1.0 - smoothstep(vec2(0.24, 0.26) - paneWidth * 0.5, vec2(0.24, 0.26) + paneWidth * 0.5, inPane);
    float sharp = 1.0 - smoothstep(0.35, 0.9, max(paneWidth.x, paneWidth.y));
    glass = mix(0.17, edge.x * edge.y, sharp);
    float chance = fract(sin(dot(floor(pane), vec2(12.99, 78.23)) + dot(diffuseColor.rgb, vec3(91.0, 47.0, 23.0))) * 4375.5);
    litPane = mix(0.35, step(0.65, chance), sharp);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.075, 0.1), 0.8 * glass);
  } else if (abs(vFacade.z - ${FACADE.cladding}.0) < 0.5) {
    float rib = fwidth(vFacade.x);
    diffuseColor.rgb *= 1.0 + 0.14 * sin(vFacade.x * 6.2832) * (1.0 - smoothstep(0.2, 0.6, rib));
  }
  // no floodlights outside the terminal, but the truck park beside the truck road lies under its lamps
  float lampLit = floodGlow > 0.0 ? min(1.0, 2.0 * lampHere()) : 0.0;
  diffuseColor.rgb *= mix(0.35 + 0.65 * facadeDaylight, 1.0, lampLit);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += vec3(1.0, 0.68, 0.34) * 0.9 * glass * litPane * (1.0 - facadeDaylight);')
    patchFloodlight(shader)
  }
  material.customProgramCacheKey = () => 'facade'
  return material
}
