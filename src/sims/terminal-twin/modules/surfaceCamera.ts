/**
 * Camera moves about the surface the user points at (a container face or the ground), for the wheel, the pinch, the
 * zoom keys, double click and the right-button pan. Why not about the orbit target alone: docs/rendering-3d.md, Camera
 * controls. Pure functions on a camera and its orbit target; `useTwinScene` finds the surface and wires the events.
 */
import * as THREE from 'three'
import type { CanvasPoint, PinchLimits } from './pinchGesture'
import { SCENE_CAMERA } from './sceneCamera'

/** Closest a zoom brings the camera to the surface it heads for (m): a container then about fills the view's height. */
export const SURFACE_MIN_DISTANCE_M = 3
/** Lowest a zoom or a tilt takes the camera above the ground (m): the near clip plane would cut the ground open lower down. */
export const CAMERA_MIN_HEIGHT_M = SCENE_CAMERA.near
/** Steepest tilt towards the horizon, radians from straight up. */
export const MAX_POLAR = Math.PI / 2.05
/** Double click glides to this distance from the point clicked (m): one container and its neighbours. */
export const DOUBLE_CLICK_DISTANCE_M = 12

/** Share of an orbit drag applied per 1/60 s: the view keeps up with the mouse and settles in about a quarter second. */
const ORBIT_DAMPING_PER_60TH = 0.2
/** A drag grabs the ground itself only where the cursor ray falls at least this steeply (unit ray's y); flatter, a pixel is many metres. */
const GRAB_MIN_FALL = 0.1
/** Mid-drag the ray may flatten to this before the pan waits for the cursor to come back down. */
const GRAB_HOLD_FALL = 0.05

/** OrbitControls' damping factor for a frame of `dtSeconds`, so an orbit settles in the same wall time at any frame rate. */
export function orbitDamping(dtSeconds: number): number {
  return 1 - (1 - ORBIT_DAMPING_PER_60TH) ** (dtSeconds * 60)
}

/** The polar limit that keeps an orbit about a target at height `targetY` above the ground; never less than the `polar` in force, so it moves no pose already set. */
export function maxPolarFor(targetY: number, radius: number, polar: number): number {
  const atFloor = Math.acos(THREE.MathUtils.clamp((CAMERA_MIN_HEIGHT_M - targetY) / Math.max(radius, 1e-6), -1, 1))
  return Math.max(polar, Math.min(MAX_POLAR, atFloor))
}

/** Slides the orbit target along the view ray to `distance` from the camera; what is on screen does not change. */
export function pivotAt(camera: THREE.PerspectiveCamera, target: THREE.Vector3, distance: number): void {
  target.sub(camera.position).setLength(distance).add(camera.position)
}

/**
 * Zooms by `ratio` (above 1 is in) about a surface point: camera and target scale about it, so it keeps its place on
 * screen and the view does not turn. Stops `SURFACE_MIN_DISTANCE_M` short of the surface. Returns true when it moved.
 */
export function zoomAboutSurface(camera: THREE.PerspectiveCamera, target: THREE.Vector3, surface: THREE.Vector3, ratio: number, limits: PinchLimits): boolean {
  if (!(ratio > 0) || !Number.isFinite(ratio)) return false
  const distance = camera.position.distanceTo(surface)
  const radius = camera.position.distanceTo(target)
  if (distance === 0 || radius === 0) return false
  const scale = ratio > 1
    ? Math.max(1 / ratio, Math.min(1, SURFACE_MIN_DISTANCE_M / distance))
    : Math.min(1 / ratio, Math.max(1, limits.maxDistance / radius))
  if (Math.abs(scale - 1) < 1e-9) return false
  const view = target.clone().sub(camera.position)
  camera.position.sub(surface).multiplyScalar(scale).add(surface)
  camera.position.y = Math.max(camera.position.y, CAMERA_MIN_HEIGHT_M)
  target.copy(camera.position).add(view.setLength(THREE.MathUtils.clamp(radius * scale, limits.minDistance, limits.maxDistance)))
  camera.updateMatrixWorld()
  return true
}

/**
 * Drag panning over the ground: the point grabbed stays under the cursor. In a view too flat for that (or with no
 * surface grabbed) the pan follows the cursor at the scale of the grabbed point's distance, as OrbitControls does.
 */
export class SurfaceDrag {
  private grabbed: THREE.Vector3 | null = null
  private depth = 0
  private last: CanvasPoint = { x: 0, y: 0 }
  private readonly ray = new THREE.Raycaster()

  begin(camera: THREE.PerspectiveCamera, target: THREE.Vector3, at: CanvasPoint, surface: THREE.Vector3 | null): void {
    this.last = { ...at }
    this.depth = camera.position.distanceTo(surface ?? target)
    const steep = surface !== null && camera.position.y - surface.y >= GRAB_MIN_FALL * this.depth
    this.grabbed = steep ? surface.clone() : null
  }

  /** Moves camera and target along the ground for the cursor now at `at`, on a canvas of `width` by `height` px. */
  move(camera: THREE.PerspectiveCamera, target: THREE.Vector3, at: CanvasPoint, width: number, height: number): void {
    if (width <= 0 || height <= 0) return
    camera.updateMatrixWorld()
    const shift = new THREE.Vector3()
    if (this.grabbed) {
      this.ray.setFromCamera(new THREE.Vector2((at.x / width) * 2 - 1, 1 - (at.y / height) * 2), camera)
      const { origin, direction } = this.ray.ray
      if (direction.y > -GRAB_HOLD_FALL) return
      const now = direction.clone().multiplyScalar((this.grabbed.y - origin.y) / direction.y).add(origin)
      shift.subVectors(this.grabbed, now).setY(0)
    } else {
      const metresPerPx = (2 * this.depth * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / height
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0)
      const forward = new THREE.Vector3(0, 1, 0).cross(right)
      shift.addScaledVector(right, (this.last.x - at.x) * metresPerPx).addScaledVector(forward, (at.y - this.last.y) * metresPerPx)
    }
    this.last = { ...at }
    camera.position.add(shift)
    target.add(shift)
    camera.updateMatrixWorld()
  }
}
