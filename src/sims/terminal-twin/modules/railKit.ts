/**
 * Machines of the rail pad (#564) built from coloured pieces and merged: the reach stacker (`reachStacker.ts`) and the buffer
 * stop. Two levels: the full one up close, and a plain one (`detail: false`) that drops small pieces and round edges for the
 * distance. The trains themselves are models (`trainModels.ts`).
 */
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

const NOISE = `
float rh(vec3 p){p=fract(p*0.3183099+.1);p*=17.0;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float rn(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.0-2.0*f);return mix(mix(mix(rh(i),rh(i+vec3(1,0,0)),f.x),mix(rh(i+vec3(0,1,0)),rh(i+vec3(1,1,0)),f.x),f.y),mix(mix(rh(i+vec3(0,0,1)),rh(i+vec3(1,0,1)),f.x),mix(rh(i+vec3(0,1,1)),rh(i+vec3(1,1,1)),f.x),f.y),f.z);}
float rf(vec3 p){return .5*rn(p)+.25*rn(p*2.1)+.125*rn(p*4.3)+.0625*rn(p*8.7);}`

/** Painted steel with dust, streaks and rust by its place on the machine, so no texture is needed. */
export function weatheredPaint(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.1 })
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRk; varying vec3 vRn;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vRk = transformed; vRn = objectNormal;
        #ifdef USE_INSTANCING
        vRk.x += instanceMatrix[3].x * 0.37;
        #endif`)
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRk; varying vec3 vRn;' + NOISE)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float dust = rf(vRk * vec3(1.3, .9, 1.3));
          float streak = rf(vec3(vRk.x * 7.0, vRk.y * .6, vRk.z * 7.0));
          diffuseColor.rgb *= .80 + .42 * dust;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.15, .125, .10), clamp(clamp(vRn.y, 0.0, 1.0) * .30 + smoothstep(.45, .75, streak) * .22 + smoothstep(1.3, .2, vRk.y) * .30, 0.0, .65));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.20, .085, .045), smoothstep(.60, .72, rf(vRk * 3.7 + 9.0)) * .5);
        }`)
  }
  m.customProgramCacheKey = () => 'rail-paint'
  return m
}

export type V3 = [number, number, number]

/** Pieces smaller than this in every direction are left out of the plain level (m). */
const SMALL_M = 0.45

/** Collects coloured pieces and merges them. */
export class RailKit {
  private readonly pieces: THREE.BufferGeometry[] = []
  private readonly stack: THREE.Matrix4[] = [new THREE.Matrix4()]

  constructor(readonly detail: boolean) {}

  /** Pieces added in `draw` are placed relative to `p`, turned by `r`. */
  at(p: V3, r: V3, draw: () => void): void {
    this.stack.push(this.stack[this.stack.length - 1].clone().multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...r)).setPosition(...p)))
    draw()
    this.stack.pop()
  }

  add(source: THREE.BufferGeometry, colour: string, p: V3 = [0, 0, 0], r: V3 = [0, 0, 0]): void {
    if (!this.detail) {
      source.computeBoundingBox()
      const size = source.boundingBox!.getSize(new THREE.Vector3())
      if (Math.max(size.x, size.y, size.z) < SMALL_M || size.x * size.y * size.z < 0.002) return source.dispose()
    }
    const g = source.index ? source.toNonIndexed() : source
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name)
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...r)).setPosition(...p)).applyMatrix4(this.stack[this.stack.length - 1])
    const c = new THREE.Color(colour)
    const n = g.getAttribute('position').count
    const colours = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) colours.set([c.r, c.g, c.b], i * 3)
    g.setAttribute('color', new THREE.BufferAttribute(colours, 3))
    this.pieces.push(g)
  }

  box(w: number, h: number, d: number, p: V3, colour: string, r: V3 = [0, 0, 0], bevel = 0.03): void {
    this.add(this.detail && bevel > 0.03 ? new RoundedBoxGeometry(w, h, d, 1, Math.min(bevel, w / 2.1, h / 2.1, d / 2.1)) : new THREE.BoxGeometry(w, h, d), colour, p, r)
  }

  cyl(r0: number, r1: number, len: number, p: V3, colour: string, axis: 'x' | 'y' | 'z' = 'y', seg = 20): void {
    this.add(new THREE.CylinderGeometry(r0, r1, len, this.detail ? Math.min(seg, 18) : 8), colour, p, axis === 'x' ? [0, 0, Math.PI / 2] : axis === 'z' ? [Math.PI / 2, 0, 0] : [0, 0, 0])
  }

  bar(a: V3, b: V3, r: number, colour: string, seg = 6): void {
    const [from, to] = [new THREE.Vector3(...a), new THREE.Vector3(...b)]
    const g = new THREE.CylinderGeometry(r, r, from.distanceTo(to), this.detail ? seg : 4)
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize()))
    g.translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2)
    this.add(g, colour)
  }

  ring(radius: number, tube: number, colour: string, p: V3, r: V3 = [0, 0, 0]): void {
    if (this.detail) this.add(new THREE.TorusGeometry(radius, tube, 4, 9), colour, p, r)
  }

  /** An outline in the x-y plane, extruded along z, centred. */
  ext(outline: [number, number][], depth: number, p: V3, colour: string, r: V3 = [0, 0, 0], bevel = 0.02, holes: [number, number][][] = []): void {
    const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)))
    if (this.detail) for (const h of holes) shape.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))))
    const edge = this.detail && bevel >= 0.03 ? bevel : 0
    const g = new THREE.ExtrudeGeometry(shape, { depth: depth - 2 * edge, bevelEnabled: edge > 0, bevelSize: edge, bevelThickness: edge, bevelSegments: 1 })
    g.translate(0, 0, -(depth - 2 * edge) / 2)
    this.add(g, colour, p, r)
  }

  geometry(): THREE.BufferGeometry {
    const g = mergeGeometries(this.pieces)
    for (const piece of this.pieces) piece.dispose()
    return g
  }
}

const dark = '#26282a'

/** The stop at the end of the track, its face at `x` towards +x: raking rails that hold a red and white beam with two buffers. */
export function bufferStop(k: RailKit, x: number, z: number, topM: number): void {
  const rust = '#5a4033'
  for (const s of [-1, 1]) {
    k.box(0.16, 1.35, 0.14, [x - 0.12, topM + 0.55, z + s * 0.875], rust, [0, 0, 0], 0)
    k.bar([x - 0.12, topM + 1.1, z + s * 0.875], [x - 1.9, topM, z + s * 0.875], 0.075, rust)
    k.cyl(0.11, 0.11, 0.4, [x + 0.24, 1.05, z + s * 0.875], dark, 'x', 14)
    k.cyl(0.24, 0.24, 0.06, [x + 0.46, 1.05, z + s * 0.875], '#5d5a55', 'x', 20)
  }
  k.box(0.2, 0.2, 2.1, [x - 1.75, topM + 0.02, z], rust, [0, 0, 0], 0)
  const bars = 7
  for (let i = 0; i < bars; i++) k.box(0.18, 0.42, 2.8 / bars, [x, 1.07, z - 1.4 + ((i + 0.5) * 2.8) / bars], i % 2 ? '#e6e3da' : '#b8231d', [0, 0, 0], 0)
  k.box(0.08, 0.3, 0.3, [x - 0.05, 1.55, z], dark, [0, 0, 0], 0)
  k.cyl(0.09, 0.09, 0.05, [x + 0.01, 1.55, z], '#d4261c', 'x', 14)
}
