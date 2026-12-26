/** The parked lorries and how parked vehicles are split for drawing (their look is checked by eye with `pnpm run tt:looks`). */
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { buildParkedTrucks, createParkedTruckMaterial, farTruckGeometry, nearTruckGeometry, type ParkedTruck } from '../modules/parkedTrucks'
import { PORT_PLOTS, portGeometry } from '../terminals/tti-algeciras/townscape'

const { trucks } = portGeometry()
const triangles = (g: THREE.BufferGeometry) => g.index!.count / 3
const build = (list: readonly ParkedTruck[]) => {
  const made: { dispose(): void }[] = []
  const group = buildParkedTrucks(list, 0.18, (thing) => (made.push(thing), thing))
  group.updateMatrixWorld(true)
  return { group, made, lods: group.children as THREE.LOD[] }
}

describe('parked trucks', () => {
  it('is a lorry of legal size on the ground, near and far, and light to draw', () => {
    for (const [g, most] of [[nearTruckGeometry(), 1_400], [farTruckGeometry(), 150]] as const) {
      g.computeBoundingBox()
      const { min, max } = g.boundingBox!
      expect(max.z - min.z).toBeGreaterThan(16)
      expect(max.z - min.z).toBeLessThan(16.7)
      expect(max.y).toBeLessThan(4.1)
      expect(min.y).toBeGreaterThanOrEqual(-0.001)
      expect(min.y).toBeLessThan(0.1)
      expect(triangles(g)).toBeLessThan(most)
    }
  })

  it('shows its wheels, sides, front, back and roof from outside', () => {
    const mesh = new THREE.Mesh(nearTruckGeometry(), new THREE.MeshBasicMaterial())
    const hit = (from: [number, number, number], towards: [number, number, number]) =>
      new THREE.Raycaster(new THREE.Vector3(...from), new THREE.Vector3(...towards)).intersectObject(mesh)[0]?.point
    for (const side of [-1, 1]) {
      for (const z of [-6.9, -3.2, 3.1, 4.41, 5.72]) expect(hit([side * 9, 0.5, z + 0.4], [-side, 0, 0])!.x * side, `wheel ${z}`).toBeGreaterThan(1.2)
      expect(hit([side * 9, 3, 0], [-side, 0, 0])!.x * side).toBeGreaterThan(1.27)
    }
    expect(hit([0, 2.4, -20], [0, 0, 1])!.z).toBeLessThan(-8)
    expect(hit([0.5, 2.4, 20], [0, 0, -1])!.z).toBeGreaterThan(8.2)
    expect(hit([0, 20, 2], [0, -1, 0])!.y).toBeGreaterThan(3.9)
  })

  it('stands on the truck park, apart from the next, the same on every load', () => {
    expect(trucks.length).toBeGreaterThan(50)
    expect(portGeometry().trucks).toEqual(trucks)
    const { x, z, length, width } = PORT_PLOTS.truckPark
    for (const t of trucks) expect(Math.abs(t.x - x) < length / 2 - 1.5 && Math.abs(t.z - z) < width / 2 - 8.5).toBe(true)
    for (const [i, a] of trucks.entries()) for (const b of trucks.slice(i + 1)) expect(Math.abs(a.x - b.x) > 2.9 || Math.abs(a.z - b.z) > 17).toBe(true)
  })

  it('draws every truck once, in few clusters, with its own colours, and frees all it makes', () => {
    const { group, made, lods } = build(trucks)
    expect(lods.length).toBeLessThanOrEqual(6)
    const at = new THREE.Matrix4()
    for (const level of [0, 1]) {
      const seen = new Map<string, number[]>()
      for (const lod of lods) {
        const mesh = lod.levels[level].object as THREE.InstancedMesh
        const cab = mesh.geometry.getAttribute('cabPaint')
        for (let i = 0; i < mesh.count; i++) {
          mesh.getMatrixAt(i, at)
          const p = new THREE.Vector3().setFromMatrixPosition(at.premultiply(mesh.matrixWorld))
          seen.set(`${p.x.toFixed(2)},${p.z.toFixed(2)}`, [cab.getX(i), cab.getY(i), cab.getZ(i)])
        }
      }
      expect(seen.size).toBe(trucks.length)
      for (const t of trucks) {
        const colour = new THREE.Color(t.cab).toArray()
        seen.get(`${t.x.toFixed(2)},${t.z.toFixed(2)}`)!.forEach((v, i) => expect(v).toBeCloseTo(colour[i], 5))
      }
    }
    group.traverse((o) => {
      const m = o as THREE.Mesh
      if (m.isMesh) for (const part of [m.geometry, m.material as THREE.Material]) expect(made.includes(part)).toBe(true)
    })
    for (const m of made) m.dispose()
  })

  it('draws the plain shape from far off', () => {
    const { lods } = build(trucks)
    const camera = new THREE.PerspectiveCamera()
    const shown = (distance: number) => {
      camera.position.copy(lods[0].position).add(new THREE.Vector3(0, distance, 0))
      camera.updateMatrixWorld()
      lods[0].update(camera)
      return lods[0].levels.findIndex((l) => l.object.visible)
    }
    expect([shown(60), shown(600), shown(60)]).toEqual([0, 1, 0])
  })

  it('hooks into the standard material of this three.js version', () => {
    const { vertexShader, fragmentShader } = THREE.ShaderLib.standard
    const shader = { uniforms: {}, vertexShader, fragmentShader }
    createParkedTruckMaterial().onBeforeCompile(shader as never, null as never)
    expect(shader.vertexShader).toContain('vColor.rgb *= cabPaint;')
    expect(shader.fragmentShader).toContain('float fold =')
    expect(shader.fragmentShader).toContain('roughnessFactor = vFinish.x;')
  })
})
