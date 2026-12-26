// Camera moves about the surface under the cursor: zoom, orbit floor, drag panning.
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { cameraAtPose, canvasPixelOf } from '../modules/sceneCamera'
import {
  CAMERA_MIN_HEIGHT_M, DOUBLE_CLICK_DISTANCE_M, MAX_POLAR, maxPolarFor, orbitDamping, pivotAt, SURFACE_MIN_DISTANCE_M, SurfaceDrag, zoomAboutSurface,
} from '../modules/surfaceCamera'
import { DOM_DELTA_PIXEL, WheelZoom } from '../modules/wheelZoom'

const W = 1200
const H = 700
const LIMITS = { minDistance: SURFACE_MIN_DISTANCE_M, maxDistance: 3500 }

function rig(polar: number, distance: number, targetY = 0): { camera: THREE.PerspectiveCamera; target: THREE.Vector3 } {
  const target = new THREE.Vector3(50, targetY, -20)
  return { camera: cameraAtPose({ target, distance, azimuth: 0.7, polar }, W, H), target }
}

const viewDir = (camera: THREE.PerspectiveCamera, target: THREE.Vector3): THREE.Vector3 => target.clone().sub(camera.position).normalize()

describe('zoomAboutSurface', () => {
  it('reaches a box on the ground even when the orbit target hangs 30 m up, without turning or sliding off it', () => {
    const { camera, target } = rig(1, 120, 30)
    const box = new THREE.Vector3(40, 1.3, -30)
    const dir = viewDir(camera, target)
    const at = canvasPixelOf(camera, box, W, H)
    for (let i = 0; i < 60; i++) zoomAboutSurface(camera, target, box, 1.2, LIMITS)
    expect(camera.position.distanceTo(box)).toBeCloseTo(SURFACE_MIN_DISTANCE_M, 6)
    expect(viewDir(camera, target).angleTo(dir)).toBeLessThan(1e-6)
    const now = canvasPixelOf(camera, box, W, H)
    expect(Math.hypot(now.x - at.x, now.y - at.y)).toBeLessThan(0.5)
    expect(zoomAboutSurface(camera, target, box, 1.2, LIMITS)).toBe(false) // there: nothing left to slide
  })

  it('never goes below the lowest camera height', () => {
    const { camera, target } = rig(1.5, 40)
    for (let i = 0; i < 60; i++) zoomAboutSurface(camera, target, new THREE.Vector3(50, 0, -20), 1.2, LIMITS)
    expect(camera.position.y).toBeGreaterThanOrEqual(CAMERA_MIN_HEIGHT_M)
  })

  it('zooms back out to the farthest distance and stops', () => {
    const { camera, target } = rig(1, 5)
    for (let i = 0; i < 200; i++) zoomAboutSurface(camera, target, new THREE.Vector3(50, 0, -20), 0.8, LIMITS)
    expect(camera.position.distanceTo(target)).toBeCloseTo(LIMITS.maxDistance, 3)
  })
})

describe('double click', () => {
  it('glides to its distance from the point clicked, and stays when already nearer', () => {
    const { camera, target } = rig(1, 200)
    const box = new THREE.Vector3(60, 1.3, -30)
    const zoom = new WheelZoom()
    zoom.glideTo(box, camera.position.distanceTo(box))
    for (let i = 0; i < 300 && zoom.active; i++) zoom.step(camera, target, W, H, LIMITS, 1 / 60)
    expect(zoom.active).toBe(false)
    expect(camera.position.distanceTo(box)).toBeCloseTo(DOUBLE_CLICK_DISTANCE_M, 3)
    zoom.glideTo(box, 6)
    expect(zoom.active).toBe(false)
  })
})

describe('WheelZoom over a surface', () => {
  it('carries on with the same surface only while the zoom runs and the cursor rests', () => {
    const zoom = new WheelZoom()
    zoom.add(-100, DOM_DELTA_PIXEL, { x: 10, y: 10 }, new THREE.Vector3(1, 0, 1))
    expect(zoom.continuesAt({ x: 11, y: 10 })).toBe(true)
    expect(zoom.continuesAt({ x: 40, y: 10 })).toBe(false)
    zoom.clear()
    expect(zoom.continuesAt({ x: 10, y: 10 })).toBe(false)
  })
})

describe('orbit', () => {
  it('moves the orbit target along the view without moving the camera', () => {
    const { camera, target } = rig(1, 100, 8)
    const dir = viewDir(camera, target)
    const from = camera.position.clone()
    pivotAt(camera, target, 30)
    expect(camera.position.distanceTo(from)).toBe(0)
    expect(camera.position.distanceTo(target)).toBeCloseTo(30, 9)
    expect(viewDir(camera, target).angleTo(dir)).toBeLessThan(1e-6)
  })

  it('tilts no lower than the lowest camera height, and leaves a lower pose already set alone', () => {
    const polar = maxPolarFor(0, 3, 1)
    expect(3 * Math.cos(polar)).toBeCloseTo(CAMERA_MIN_HEIGHT_M, 9)
    expect(maxPolarFor(0, 300, 1)).toBe(MAX_POLAR)
    expect(maxPolarFor(0, 3, 1.5)).toBe(1.5)
  })

  it('settles in the same wall time at 30 and 60 fps', () => {
    expect((1 - orbitDamping(1 / 60)) ** 2).toBeCloseTo(1 - orbitDamping(1 / 30), 9)
  })
})

describe('SurfaceDrag', () => {
  for (const polar of [0.5, 1.2, 1.4]) {
    it(`keeps the grabbed point under the cursor at ${polar} rad from straight up`, () => {
      const { camera, target } = rig(polar, 60)
      const grabbed = new THREE.Vector3(48, 1.3, -18)
      const start = canvasPixelOf(camera, grabbed, W, H)
      const height = camera.position.y
      const drag = new SurfaceDrag()
      drag.begin(camera, target, start, grabbed)
      for (let i = 1; i <= 10; i++) drag.move(camera, target, { x: start.x + i * 8, y: start.y + i * 10 }, W, H)
      const end = canvasPixelOf(camera, grabbed, W, H)
      expect(Math.hypot(end.x - start.x - 80, end.y - start.y - 100)).toBeLessThan(0.5)
      expect(camera.position.y).toBe(height)
    })
  }

  it('does not leap in a view along the ground: 10 px is a few metres at most', () => {
    const { camera, target } = rig(1.52, 60)
    const from = camera.position.clone()
    const drag = new SurfaceDrag()
    drag.begin(camera, target, { x: 600, y: 350 }, target.clone())
    drag.move(camera, target, { x: 600, y: 340 }, W, H)
    const moved = camera.position.distanceTo(from)
    expect(moved).toBeGreaterThan(0.1)
    expect(moved).toBeLessThan(3)
  })
})
