/**
 * Many parked vehicles of one shape, cheap to draw: split along x into clusters, each a `THREE.LOD` of two instanced
 * meshes. Clusters out of view are not drawn, and far ones draw a plainer shape. One draw call per cluster in view.
 */
import * as THREE from 'three'

export interface ParkedSpot {
  x: number
  z: number
  /** Rotation about +Y (rad). */
  yaw: number
}

/** Length of a cluster along x (m). */
const CLUSTER_M = 90
/** Camera distance from a cluster's middle beyond which its plain shape is drawn (m). */
const FAR_M = 230
/** A cluster turns detailed again only this share nearer, so it does not flicker at the limit. */
const HYSTERESIS = 0.1

type Track = <T extends { dispose(): void }>(thing: T) => T

export interface ParkedShape {
  name: string
  near: THREE.BufferGeometry
  far: THREE.BufferGeometry
  material: THREE.Material
  /** Height of the ground they stand on (m). */
  y: number
  /** Colours a mesh; `members` are the indices into the spots, in instance order. */
  paint(mesh: THREE.InstancedMesh, members: readonly number[]): void
}

export function buildParkedClusters(spots: readonly ParkedSpot[], shape: ParkedShape, track: Track): THREE.Group {
  const group = new THREE.Group()
  group.name = shape.name
  const clusters = new Map<number, number[]>()
  spots.forEach((s, i) => {
    const key = Math.floor(s.x / CLUSTER_M)
    clusters.set(key, [...(clusters.get(key) ?? []), i])
  })
  const matrix = new THREE.Matrix4()
  for (const members of clusters.values()) {
    const box = new THREE.Box3().setFromPoints(members.map((i) => new THREE.Vector3(spots[i].x, shape.y, spots[i].z)))
    const lod = new THREE.LOD()
    box.getCenter(lod.position)
    for (const [source, distance] of [[shape.near, 0], [shape.far, FAR_M]] as const) {
      // its own geometry, so `paint` can add attributes per instance; the vertices are shared
      const geometry = track(new THREE.BufferGeometry())
      for (const [name, attribute] of Object.entries(source.attributes)) geometry.setAttribute(name, attribute)
      geometry.setIndex(source.index)
      const mesh = track(new THREE.InstancedMesh(geometry, shape.material, members.length))
      members.forEach((i, n) => {
        const s = spots[i]
        mesh.setMatrixAt(n, matrix.makeRotationY(s.yaw).setPosition(s.x - lod.position.x, 0, s.z - lod.position.z))
      })
      shape.paint(mesh, members)
      mesh.castShadow = mesh.receiveShadow = true
      lod.addLevel(mesh, distance, HYSTERESIS)
    }
    group.add(lod)
  }
  return group
}
