/** The parked lorries and which parked vehicles are drawn how (their look is checked by eye with `pnpm run tt:looks`). */
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { farCarGeometry, nearCarGeometry } from '../modules/parkedCars'
import { createPaintedMaterial } from '../modules/paintedParts'
import { buildParkedTrucks, farTruckGeometry, nearTruckGeometry } from '../modules/parkedTrucks'
import { PORT_PLOTS, portGeometry } from '../terminals/tti-algeciras/townscape'

const { trucks } = portGeometry()
const triangles = (g: THREE.BufferGeometry) => g.index!.count / 3
const build = () => {
  const made: { dispose(): void }[] = []
  const park = buildParkedTrucks(trucks, 0.18, (thing) => (made.push(thing), thing))
  /** The trucks a mesh draws (its first `count`), by index. */
  const drawn = (mesh: THREE.InstancedMesh, count = mesh.count): number[] => {
    const m = new THREE.Matrix4()
    return Array.from({ length: count }, (_, n) => {
      mesh.getMatrixAt(n, m)
      const p = new THREE.Vector3().setFromMatrixPosition(m)
      return trucks.findIndex((t) => Math.abs(t.x - p.x) < 0.01 && Math.abs(t.z - p.z) < 0.01)
    })
  }
  const look = (from: [number, number, number], at: [number, number, number]) => {
    const camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 14_000)
    camera.position.set(...from)
    camera.lookAt(...at)
    camera.updateMatrixWorld()
    park.update(camera)
  }
  /** What the far mesh draws in the shadow pass. */
  const casting = (): number[] => {
    const hook = (when: 'onBeforeShadow' | 'onAfterShadow') => (park.far[when] as () => void)()
    hook('onBeforeShadow')
    const list = drawn(park.far)
    hook('onAfterShadow')
    return list
  }
  return { park, made, drawn, look, casting }
}
const sorted = (list: readonly number[]) => [...list].sort((a, b) => a - b)
const all = trucks.map((_, i) => i)

describe('parked trucks', () => {
  it('is a lorry of legal size on the ground, near and far, and light to draw', () => {
    for (const [g, most] of [[nearTruckGeometry(), 2000], [farTruckGeometry(), 110]] as const) {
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

  it('draws all of them plain from far off, and none when the camera looks away', () => {
    const { park, drawn, look } = build()
    look([300, 600, -300], [300, 0, 520])
    expect(park.near.visible).toBe(false)
    expect(sorted(drawn(park.far))).toEqual(all)
    look([300, 40, 200], [300, 0, -100])
    expect([park.near.visible, park.far.visible]).toEqual([false, false])
  })

  it('details only the near ones, draws each once in its own colour, and lets all in view cast a plain shadow', () => {
    const { park, drawn, look, casting } = build()
    look([300, 30, 440], [300, 0, 520])
    const near = drawn(park.near)
    const far = drawn(park.far)
    expect(near.length).toBeGreaterThan(5)
    expect(far.length).toBeGreaterThan(5)
    expect(new Set([...near, ...far]).size).toBe(near.length + far.length)
    for (const i of near) expect(Math.hypot(trucks[i].x - 300, trucks[i].z - 440)).toBeLessThan(135)
    expect(park.near.castShadow).toBe(false)
    expect(sorted(casting())).toEqual(sorted([...near, ...far]))
    expect(drawn(park.far)).toEqual(far)
    const cab = park.near.geometry.getAttribute('cabPaint')
    near.forEach((i, n) => new THREE.Color(trucks[i].cab).toArray().forEach((v, c) => expect(cab.getComponent(n, c)).toBeCloseTo(v, 5)))
  })

  it('does not flicker between the shapes at the limit', () => {
    const { park, drawn, look } = build()
    const at = trucks[0]
    const isNear = (distance: number) => {
      look([at.x, distance, at.z + 1], [at.x, 0, at.z])
      return drawn(park.near).includes(0)
    }
    expect([125, 115, 125, 140, 125].map(isNear)).toEqual([false, true, true, false, false])
  })

  it('frees all it makes', () => {
    const { park, made } = build()
    for (const m of [park.near, park.far]) for (const part of [m, m.geometry, m.material as THREE.Material]) expect(made.includes(part)).toBe(true)
    for (const m of made) m.dispose()
  })

  it('hooks into the standard material of this three.js version', () => {
    const { vertexShader, fragmentShader } = THREE.ShaderLib.standard
    const shader = { uniforms: {}, vertexShader, fragmentShader }
    createPaintedMaterial().onBeforeCompile(shader as never, null as never)
    expect(shader.vertexShader).toContain('vColor.rgb *= cabPaint;')
    expect(shader.fragmentShader).toContain('float fold =')
    expect(shader.fragmentShader).toContain('roughnessFactor = vFinish.x;')
  })
})

describe('parked cars', () => {
  const { cars } = portGeometry()

  it('is a family car of real size on the ground, seen from outside, near and far', () => {
    for (const [g, most] of [[nearCarGeometry(), 900], [farCarGeometry(), 90]] as const) {
      g.computeBoundingBox()
      const { min, max } = g.boundingBox!
      expect(max.z - min.z).toBeCloseTo(4.38, 1)
      expect(max.y).toBeCloseTo(1.45, 1)
      expect(min.y).toBeGreaterThanOrEqual(-0.001)
      expect(triangles(g)).toBeLessThan(most)
      const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial())
      const hit = (from: [number, number, number], towards: [number, number, number]) =>
        new THREE.Raycaster(new THREE.Vector3(...from), new THREE.Vector3(...towards)).intersectObject(mesh)[0]?.point
      expect(hit([9, 0.5, 0], [-1, 0, 0])!.x).toBeGreaterThan(0.84)
      expect(hit([-9, 0.5, 0], [1, 0, 0])!.x).toBeLessThan(-0.84)
      expect(hit([0, 9, 0.5], [0, -1, 0])!.y).toBeGreaterThan(1.4)
      expect(hit([0, 0.6, -9], [0, 0, 1])!.z).toBeLessThan(-2.1)
      expect(hit([0, 0.6, 9], [0, 0, -1])!.z).toBeGreaterThan(2.1)
    }
  })

  it('fills part of the bays, clear of each other and of the lorries, the same on every load', () => {
    expect(cars.length).toBeGreaterThan(150)
    expect(portGeometry().cars).toEqual(cars)
    for (const [i, a] of cars.entries()) {
      for (const b of cars.slice(i + 1)) expect(Math.abs(a.x - b.x) > 1.95 || Math.abs(a.z - b.z) > 4.6).toBe(true)
      for (const t of trucks) expect(Math.abs(a.x - t.x) > 2.4 || Math.abs(a.z - t.z) > 10.6).toBe(true)
    }
  })
})
