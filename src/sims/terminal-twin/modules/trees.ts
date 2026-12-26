/** Many low-poly trees in one instanced draw call: a trunk, a crown and a dark patch of ground that seats it. */
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

export interface TreeSpot {
  x: number
  y: number
  z: number
  /** Height (m). */
  height: number
  /** 0 to 1: turns the tree and picks its green. */
  variety: number
}

/** One tree of unit height, crown shaded from its underside to its top. */
export function treeGeometry(): THREE.BufferGeometry {
  const crown = new THREE.IcosahedronGeometry(0.36, 0).scale(1, 0.95, 1).translate(0, 0.62, 0)
  const trunk = new THREE.CylinderGeometry(0.03, 0.045, 0.36, 3, 1, true).toNonIndexed().translate(0, 0.18, 0)
  const patch = new THREE.CircleGeometry(0.42, 6).rotateX(-Math.PI / 2).toNonIndexed().translate(0, 0.02, 0)
  const paint = (g: THREE.BufferGeometry, tone: (y: number) => readonly [number, number, number]) => {
    const y = g.getAttribute('position')
    const colours = Array.from({ length: y.count }, (_, i) => tone(y.getY(i))).flat()
    g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
    g.deleteAttribute('uv')
    return g
  }
  const parts = [
    paint(crown, (y) => { const k = 0.45 + 0.75 * THREE.MathUtils.smoothstep(y, 0.3, 0.95); return [k, k, k] }),
    paint(trunk, () => [0.9, 0.55, 0.45]),
    paint(patch, () => [0.35, 0.35, 0.35]),
  ]
  const merged = mergeGeometries(parts)!
  for (const p of parts) p.dispose()
  return merged
}

export function buildTrees(spots: readonly TreeSpot[], material: THREE.Material): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(treeGeometry(), material, spots.length)
  const matrix = new THREE.Matrix4()
  const turn = new THREE.Quaternion()
  const up = new THREE.Vector3(0, 1, 0)
  const light = new THREE.Color('#7f9150')
  const dark = new THREE.Color('#465f33')
  const colour = new THREE.Color()
  spots.forEach((s, i) => {
    const width = s.height * (0.85 + 0.5 * s.variety)
    matrix.compose(new THREE.Vector3(s.x, s.y, s.z), turn.setFromAxisAngle(up, s.variety * 40), new THREE.Vector3(width, s.height, width))
    mesh.setMatrixAt(i, matrix)
    mesh.setColorAt(i, colour.lerpColors(dark, light, s.variety))
  })
  mesh.computeBoundingSphere()
  return mesh
}
