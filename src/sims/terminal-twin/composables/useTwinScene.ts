/**
 * Terminal Twin's own Three.js view (the shared useThreeScene is too limited:
 * far plane, no OrbitControls). Owns renderer, camera, controls and the
 * animation loop. Each frame it ticks the playback clock, syncs the store and,
 * unless a flat-out run is in progress, poses and renders the scene.
 * Nothing Three.js-related is put in Vue reactivity.
 */
import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue'
import * as THREE from 'three'
import { useFilmTone } from '../modules/filmTone'
import { startUploadFrame, useSteadyShadowEdges } from '../modules/sunShadow'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { applyPinchStep, groundPointUnder, type CanvasPoint, type PinchLimits } from '../modules/pinchGesture'
import { ORBIT_MIN_DISTANCE_M, sceneCamera } from '../modules/sceneCamera'
import { MAX_POLAR, maxPolarFor, orbitDamping, pivotAt, SURFACE_MIN_DISTANCE_M, SurfaceDrag, zoomAboutSurface } from '../modules/surfaceCamera'
import { DOM_DELTA_PIXEL, TRACKPAD_PINCH_GAIN, WHEEL_ANCHOR_RANGE, WheelZoom } from '../modules/wheelZoom'
import { NO_OVERLAYS } from '../modules/overlays'
import { containerSurface, entitySurface, gatehouseSurface, pickEntity, picksGatehouse, type Ray } from '../modules/picking'
import { cameraMotion } from '../modules/shortcuts'
import { stepCameraPose, type CameraPose } from '../modules/cameraKeys'
import { viewPresetPose, type ViewPresetName } from '../modules/viewPresets'
import { hourOfDay } from '../modules/atmosphere'
import { DrawSchedule } from '../modules/drawSchedule'
import { GpuFrameTimer } from '../modules/gpuTimer'
import { openingCamera, SceneDriver } from '../modules/sceneDriver'
import { SceneRenderer } from '../modules/sceneRenderer'
import type { SceneModel } from '../modules/sceneModel'
import { AutoQuality, FpsMeter, markStepForRung, orbitSpeedFor, PAUSED_DETAIL_SETTLE_MS, pausedDetailProfile, profileFor, profileForRung, type QualityProfile } from '../modules/quality'
import type { HeroMarkStep } from '../modules/markStep'
import { usePerfStore } from '../store/perfStore'
import { useTwinStore, type Picked, type RenderInfo } from '../store/twinStore'
import { t } from '../i18n/messages'
import { loadScenery, sceneryNow } from '../terminals/looks'

function webglAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas')
    return !!(canvas.getContext('webgl2') || canvas.getContext('webgl'))
  } catch {
    return false
  }
}

const ORIGIN = { x: 0, y: 0, z: 0 }
/** Ground within this range (m) of the camera is always worth zooming to, however close the orbit target is. */
const GROUND_RANGE_M = 100
/** How far ahead (m) a tap label stands when the finger touched nothing solid, inside a crane's box. */
const TAP_AHEAD_M = 30

export function useTwinScene(host: Ref<HTMLElement | null>) {
  const store = useTwinStore()
  const perf = usePerfStore()
  const meter = new FpsMeter()
  const auto = new AutoQuality((rung) => perf.setRung(rung, true))
  const frustum = new THREE.Frustum()
  const viewProjection = new THREE.Matrix4()
  let appliedKey: string | null = null
  let lastReportAt = 0
  let gpuTimer: GpuFrameTimer | null = null
  /** Smoothed main-thread ms per frame (pose + render submit). */
  let cpuMs = 0
  /** The part of it spent posing the scene (`view.update`), without the render submit. */
  let poseMs = 0
  let lastSetting = perf.setting
  /** Auto's paused-detail boost (`pausedDetailProfile`): the sim is paused and the camera has stopped. */
  let pausedDetail = false
  let lastPoseKey = ''
  /** What the last frame showed besides the camera: a change redraws an idle view at once. */
  let lastContentKey = ''
  const drawSchedule = new DrawSchedule()
  let lastCameraMoveAt = 0
  const webglFailed = ref(false)
  let renderer: THREE.WebGLRenderer | null = null
  let camera: THREE.PerspectiveCamera | null = null
  let controls: OrbitControls | null = null
  /** The shared scene-construction path (modules/sceneDriver.ts): the same one the headless scene uses in Node. */
  const driver = new SceneDriver((model) => new SceneRenderer(model, { scenery: sceneryNow(model.config) ?? undefined }))
  let view: SceneRenderer | null = null
  let sceneryAskedFor: SceneModel | null = null
  let frame = 0
  let stopSoundListening: (() => void) | null = null
  /** Frames updated, and drawn unless `?render=off` (dev API: proves the view keeps animating). */
  let framesRendered = 0
  /** Draw calls and triangles of the last frame (main + shadow pass). */
  let lastRender = { calls: 0, triangles: 0 }
  let resizeObserver: ResizeObserver | null = null

  function resize(): void {
    const el = host.value
    if (!el || !renderer || !camera) return
    const w = Math.max(1, el.clientWidth)
    const h = Math.max(1, el.clientHeight)
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    drawSchedule.wake(performance.now()) // setSize clears the canvas
  }

  /** Puts the effective quality profile in force: shadows, render resolution, and the scene's own LOD settings. */
  function applyQuality(): void {
    if (!renderer) return
    const profile = profileInForce()
    appliedKey = forceKey()
    renderer.shadowMap.enabled = profile.shadows
    renderer.setPixelRatio(Math.min(window.devicePixelRatio * profile.resolutionScale, 2))
    resize()
    view?.setQuality(profile)
    view?.setHeroMarkStep(markStepInForce())
  }

  /** Auto puts its ladder rung in force (#261); a manual level is its own profile, with sharp hero markings. */
  function profileInForce(): QualityProfile {
    if (perf.setting !== 'auto') return profileFor(perf.effective)
    const profile = profileForRung(perf.rung)
    return pausedDetail ? pausedDetailProfile(profile) : profile
  }

  function markStepInForce(): HeroMarkStep {
    return perf.setting === 'auto' && !pausedDetail ? markStepForRung(perf.rung) : 'sharp'
  }

  function forceKey(): string {
    return `${perf.setting === 'auto' ? 'auto' : perf.effective}:${perf.rung}:${pausedDetail}`
  }

  function aim(target: { x: number; y: number; z: number }, keepOffset: boolean, distanceM?: number, openingOffset?: { x: number; y: number; z: number } | null): void {
    if (!camera || !controls) return
    const offset = keepOffset
      ? camera.position.clone().sub(controls.target)
      : new THREE.Vector3(openingOffset?.x ?? 95, openingOffset?.y ?? 70, openingOffset?.z ?? 115)
    if (distanceM !== undefined) offset.setLength(Math.max(ORBIT_MIN_DISTANCE_M, distanceM))
    placeCamera(target, offset)
  }

  const wheelZoom = new WheelZoom() // pending mouse-wheel zoom, see onWheel

  /** Every pose writer goes through here: a set pose is final, so any wheel zoom still easing in is dropped. */
  function placeCamera(target: { x: number; y: number; z: number }, offset: THREE.Vector3): void {
    if (!camera || !controls) return
    wheelZoom.clear()
    moveCamera(target, offset)
  }

  function moveCamera(target: { x: number; y: number; z: number }, offset: THREE.Vector3): void {
    if (!camera || !controls) return
    controls.maxPolarAngle = MAX_POLAR // the floor limit in force belongs to the old pose
    controls.target.set(target.x, target.y, target.z)
    camera.position.copy(controls.target).add(offset)
    controls.update()
  }

  /** Follow camera: moves camera and target together onto `centre`, keeping the offset and any wheel zoom in progress. */
  function recentre(centre: { x: number; y: number; z: number }): void {
    if (!camera || !controls) return
    const offset = camera.position.clone().sub(controls.target)
    if (offset.length() < ORBIT_MIN_DISTANCE_M) offset.setLength(ORBIT_MIN_DISTANCE_M) // the centre is inside the entity
    controls.target.set(centre.x, centre.y, centre.z)
    camera.position.copy(controls.target).add(offset)
    controls.update()
  }
  const offsetScratch = new THREE.Vector3()
  const sphericalScratch = new THREE.Spherical()

  /** The orbit camera as target, distance, heading and angle from straight up. */
  function readPose(): CameraPose | null {
    if (!camera || !controls) return null
    sphericalScratch.setFromVector3(offsetScratch.copy(camera.position).sub(controls.target))
    return {
      target: { x: controls.target.x, y: controls.target.y, z: controls.target.z },
      distance: sphericalScratch.radius,
      azimuth: sphericalScratch.theta,
      polar: sphericalScratch.phi,
    }
  }

  function writePose(pose: CameraPose): void {
    sphericalScratch.set(pose.distance, pose.polar, pose.azimuth)
    placeCamera(pose.target, offsetScratch.setFromSpherical(sphericalScratch))
  }

  let lastFrameMs = 0

  /** Seconds since the previous frame (0 on the first, at most 0.1 after a stall). */
  function frameDt(nowMs: number): number {
    const dt = lastFrameMs === 0 ? 0 : Math.min((nowMs - lastFrameMs) / 1000, 0.1)
    lastFrameMs = nowMs
    return dt
  }

  /** Held camera keys (TT-R03) move the camera every frame, by elapsed time, so the speed does not depend on the frame rate. */
  let keysZooming = false
  function applyCameraKeys(dt: number): void {
    if (store.cameraKeys.held.size === 0) keysZooming = false
    if (!controls || store.cameraKeys.held.size === 0 || dt === 0) return
    const pose = readPose()
    if (!pose) return
    const motion = cameraMotion(store.cameraKeys.held, store.cameraKeys.shift)
    if (motion.zoom !== 0 && !keysZooming) {
      pivotOnSurface()
      Object.assign(pose, readPose())
    }
    keysZooming = motion.zoom !== 0
    const next = stepCameraPose(pose, motion, dt, {
      minDistance: controls.minDistance,
      maxDistance: controls.maxDistance,
      minPolar: 0.01,
      maxPolar: controls.maxPolarAngle,
    })
    // not placeCamera: the wheel works while a key is held
    sphericalScratch.set(next.distance, next.polar, next.azimuth)
    moveCamera(next.target, offsetScratch.setFromSpherical(sphericalScratch))
  }

  function canvasPoint(e: { clientX: number; clientY: number }): CanvasPoint {
    const rect = renderer!.domElement.getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }

  /** The nearest container face or ground point under a canvas pixel, or null (sky, or ground too far off to head for). */
  function surfaceUnder(p: CanvasPoint): THREE.Vector3 | null {
    const controller = store.controller()
    if (!renderer || !camera || !controls || !controller?.model) return null
    const { clientWidth: w, clientHeight: h } = renderer.domElement
    if (w === 0 || h === 0) return null
    camera.updateMatrixWorld()
    const raycaster = new THREE.Raycaster()
    raycaster.setFromCamera(new THREE.Vector2((p.x / w) * 2 - 1, 1 - (p.y / h) * 2), camera)
    const { origin, direction } = raycaster.ray
    const box = containerSurface(controller.model, controller.displayTime, { origin, dir: direction })
    const range = Math.max(GROUND_RANGE_M, WHEEL_ANCHOR_RANGE * camera.position.distanceTo(controls.target))
    const ground = groundPointUnder(camera, p, w, h, 0, new THREE.Vector3(), range)
    if (box !== null && (!ground || box < ground.distanceTo(origin))) return raycaster.ray.at(box, new THREE.Vector3())
    return ground
  }

  /**
   * Brings the orbit target to the surface at screen centre, so orbit, pan and zoom speeds fit what the user looks at. A
   * target left up in the air (the opening view's, a crane followed earlier) would stop a zoom that far above the ground.
   */
  function pivotOnSurface(): void {
    if (!renderer || !camera || !controls || store.following) return
    const centre = surfaceUnder({ x: renderer.domElement.clientWidth / 2, y: renderer.domElement.clientHeight / 2 })
    if (centre) pivotAt(camera, controls.target, Math.max(controls.minDistance, camera.position.distanceTo(centre)))
  }

  /** The ray through a viewport point (client coordinates), or null without a view. */
  function rayAt(clientX: number, clientY: number): Ray | null {
    if (!renderer || !camera) return null
    const rect = renderer.domElement.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return null
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -(((clientY - rect.top) / rect.height) * 2 - 1))
    const raycaster = new THREE.Raycaster()
    raycaster.setFromCamera(ndc, camera)
    const { origin, direction } = raycaster.ray
    return { origin: { x: origin.x, y: origin.y, z: origin.z }, dir: { x: direction.x, y: direction.y, z: direction.z } }
  }

  /** What a click at a viewport point lands on at the displayed time: an entity, the gatehouse, or nothing. */
  function hitAt(clientX: number, clientY: number): Picked {
    const controller = store.controller()
    const ray = controller?.model ? rayAt(clientX, clientY) : null
    if (!controller?.model || !ray) return { id: null, gatehouse: false }
    const id = pickEntity(controller.model, controller.displayTime, ray)
    return picksGatehouse(controller.model, controller.displayTime, ray, id) ? { id: null, gatehouse: true } : { id, gatehouse: false }
  }

  /** The entity under a viewport point (client coordinates) at the displayed time, or null. */
  const pickAt = (clientX: number, clientY: number): string | null => hitAt(clientX, clientY).id

  /** The pointer over the gatehouse shows that it can be clicked (a few box tests, no search through the containers). */
  function onHover(e: PointerEvent): void {
    if (!renderer || e.pointerType === 'touch' || e.buttons !== 0) return
    const model = store.controller()?.model
    const ray = model?.landside ? rayAt(e.clientX, e.clientY) : null
    const over = !!model && !!ray && gatehouseSurface(model, ray) !== null
    const title = over ? t('gatehouse.open') : ''
    if (renderer.domElement.title === title) return
    renderer.domElement.title = title
    renderer.domElement.style.cursor = over ? 'pointer' : ''
  }

  /** Viewport (client) coordinates of an entity's centre, or null if it is not in the scene or off screen. */
  function screenPoint(entityId: string): { x: number; y: number } | null {
    const controller = store.controller()
    const centre = controller?.model?.entityCentre(entityId, controller.displayTime)
    if (!renderer || !camera || !centre) return null
    camera.updateMatrixWorld()
    const p = new THREE.Vector3(centre.x, centre.y, centre.z).project(camera)
    if (p.z > 1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1) return null
    const rect = renderer.domElement.getBoundingClientRect()
    return { x: rect.left + ((p.x + 1) / 2) * rect.width, y: rect.top + ((1 - p.y) / 2) * rect.height }
  }

  /** Where the finger met the tapped thing, from its centre (the gatehouse stands still: from the origin). */
  const tapOffset = new THREE.Vector3()
  const tapPoint = new THREE.Vector3()

  function tappedCentre(picked: Picked): { x: number; y: number; z: number } | null {
    const controller = store.controller()
    return picked.id === null ? ORIGIN : (controller?.model?.entityCentre(picked.id, controller.displayTime) ?? null)
  }

  /** A finger tapped something: its label stands at the point touched and moves with the machine and the view. */
  function showTap(e: PointerEvent, picked: Picked): void {
    const controller = store.controller()
    const ray = rayAt(e.clientX, e.clientY)
    const centre = tappedCentre(picked)
    if (!controller?.model || !camera || !ray || !centre) return
    const dist = picked.id === null ? gatehouseSurface(controller.model, ray) : entitySurface(controller.model, picked.id, controller.displayTime, ray)
    const { origin: o, dir: d } = ray
    // close to a crane the camera is inside its box: take what is under the finger, or a point ahead
    if (dist && dist > camera.near) tapOffset.set(o.x + d.x * dist, o.y + d.y * dist, o.z + d.z * dist)
    else tapOffset.copy(surfaceUnder(canvasPoint(e)) ?? { x: o.x + d.x * TAP_AHEAD_M, y: o.y + d.y * TAP_AHEAD_M, z: o.z + d.z * TAP_AHEAD_M })
    tapOffset.sub(centre)
    store.showTapped(picked)
    placeTapLabel()
  }

  function placeTapLabel(): void {
    const centre = store.tapped && tappedCentre(store.tapped)
    if (!centre || !camera || !renderer) return store.placeTapped(null)
    const p = tapPoint.copy(tapOffset).add(centre).project(camera)
    if (p.z > 1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1) return store.placeTapped(null)
    const { clientWidth: w, clientHeight: h } = renderer.domElement
    store.placeTapped({ x: ((p.x + 1) / 2) * w, y: ((1 - p.y) / 2) * h })
  }

  // A click (little movement, short press) selects; a drag orbits and must not. A finger only names what it touched: on a
  // tablet a stray touch is easily a tap, so the inspector waits for a tap on the label (TapLabel.vue).
  let pressed: { x: number; y: number; at: number } | null = null
  function onPointerDown(e: PointerEvent): void {
    pressed = e.isPrimary ? { x: e.clientX, y: e.clientY, at: performance.now() } : null // a two-finger gesture never selects
  }
  function onPointerUp(e: PointerEvent): void {
    const p = pressed
    pressed = null
    if (!p || e.button !== 0) return
    if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 5 || performance.now() - p.at > 600) return
    const picked = hitAt(e.clientX, e.clientY)
    if (e.pointerType !== 'mouse' && (picked.id !== null || picked.gatehouse)) showTap(e, picked)
    else store.openPicked(picked)
  }

  // Two-finger gestures (phones): map-style pinch and pan from modules/pinchGesture, in place of OrbitControls' own,
  // which slid the scene sideways while zooming. OrbitControls keeps one finger (orbit) and the mouse.
  const touches = new Map<number, { x: number; y: number }>()
  let pinchPrev: { mid: { x: number; y: number }; spread: number } | null = null
  let pinchSurface: THREE.Vector3 | null = null
  function pinchState(): { mid: { x: number; y: number }; spread: number } | null {
    if (touches.size !== 2 || !renderer) return null
    const rect = renderer.domElement.getBoundingClientRect()
    const [a, b] = [...touches.values()]
    return {
      mid: { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top },
      spread: Math.hypot(a.x - b.x, a.y - b.y),
    }
  }
  function onTouchDown(e: PointerEvent): void {
    if (e.pointerType !== 'touch') return
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
    pinchPrev = pinchState()
    pinchSurface = null
    if (!pinchPrev || !camera || !controls || store.following) return
    pivotOnSurface()
    pinchSurface = surfaceUnder(pinchPrev.mid) ?? controls.target.clone()
    drag.begin(camera, controls.target, pinchPrev.mid, pinchSurface)
  }
  function onTouchMove(e: PointerEvent): void {
    if (e.pointerType !== 'touch' || !touches.has(e.pointerId)) return
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const now = pinchState()
    if (!now || !pinchPrev || !camera || !controls || !renderer) return
    const { clientWidth: w, clientHeight: h } = renderer.domElement
    const ratio = pinchPrev.spread > 0 ? now.spread / pinchPrev.spread : 1
    if (controls.enabled && pinchSurface && !store.following) {
      zoomAboutSurface(camera, controls.target, pinchSurface, ratio, controls)
      drag.move(camera, controls.target, now.mid, w, h)
      controls.update()
    } else if (controls.enabled && applyPinchStep(camera, controls.target, pinchPrev.mid, now.mid, ratio, w, h, followLimits())) controls.update()
    pinchPrev = now
  }
  function onTouchUp(e: PointerEvent): void {
    if (!touches.delete(e.pointerId)) return
    pinchPrev = pinchState()
    pinchSurface = null
  }

  /** Zoom limits while following: the target is inside the entity, so the camera stays farther off. */
  function followLimits(): PinchLimits {
    return { minDistance: ORBIT_MIN_DISTANCE_M, maxDistance: controls!.maxDistance }
  }

  // Right-button drag: pans with the grabbed point under the cursor (OrbitControls' own let it slip in low views).
  const drag = new SurfaceDrag()
  let panPointer: number | null = null
  function onPanDown(e: PointerEvent): void {
    if (e.pointerType === 'touch' || e.button !== 2 || !camera || !controls?.enabled) return
    panPointer = e.pointerId
    const at = canvasPoint(e)
    drag.begin(camera, controls.target, at, surfaceUnder(at))
  }
  function onPanMove(e: PointerEvent): void {
    if (e.pointerId !== panPointer || !camera || !controls?.enabled || !renderer) return
    store.releaseFollow() // as the pan keys do
    drag.move(camera, controls.target, canvasPoint(e), renderer.domElement.clientWidth, renderer.domElement.clientHeight)
  }
  function onPanUp(e: PointerEvent): void {
    if (e.pointerId !== panPointer) return
    if (e.type === 'pointerup' && e.button !== 2) return
    panPointer = null
    pivotOnSurface()
  }

  // Double click: glide in to what was clicked, keeping heading and tilt.
  function onDoubleClick(e: MouseEvent): void {
    if (!camera || !controls?.enabled || !renderer || store.following) return
    const surface = surfaceUnder(canvasPoint(e))
    if (!surface) return
    pivotOnSurface()
    wheelZoom.glideTo(surface, camera.position.distanceTo(surface))
  }

  // Mouse wheel (spec #293, modules/wheelZoom.ts; why not OrbitControls': docs/rendering-3d.md, Camera controls).
  // Registered before OrbitControls, so stopping it here keeps the wheel from OrbitControls' zoom.
  function onWheel(e: WheelEvent): void {
    e.stopImmediatePropagation()
    e.preventDefault() // the page must not scroll under the view
    if (!controls?.enabled || !renderer) return
    const at = canvasPoint(e)
    const pinching = e.ctrlKey && e.deltaMode === DOM_DELTA_PIXEL && Math.abs(e.deltaY) < 50 // a mouse notch is 100
    const deltaY = pinching ? e.deltaY * TRACKPAD_PINCH_GAIN : e.deltaY
    if (store.following) return wheelZoom.add(deltaY, e.deltaMode, at)
    if (wheelZoom.continuesAt(at)) return wheelZoom.add(deltaY, e.deltaMode, at, wheelZoom.heading)
    if (!wheelZoom.active) pivotOnSurface() // a search through every box: once per zoom
    wheelZoom.add(deltaY, e.deltaMode, at, surfaceUnder(at) ?? controls.target.clone())
  }
  function drainWheelZoom(dt: number): void {
    if (!wheelZoom.active || !camera || !controls || !renderer) return
    if (!controls.enabled) return wheelZoom.clear()
    const { clientWidth: w, clientHeight: h } = renderer.domElement
    wheelZoom.step(camera, controls.target, w, h, store.following ? followLimits() : controls, dt)
  }

  function rebuild(model: SceneModel | null): void {
    store.positional.update(ORIGIN, []) // the old scene's voices end with it
    driver.sync(model, profileInForce(), markStepInForce())
    view = driver.view
    if (!view) return
    if (renderer) view.attachRenderer(renderer)
    const opening = openingCamera(view)
    aim(opening.target, false, undefined, opening.offset)
  }

  /**
   * Draws the scene as last updated and records the draw calls and triangles; null before the view exists. The shadow map
   * is drawn only when due (`modules/sunShadow.ts`); `withShadows` draws it whatever has changed.
   */
  function draw(withShadows: boolean): RenderInfo | null {
    if (!renderer || !camera || !view) return null
    camera.updateMatrixWorld()
    renderer.shadowMap.needsUpdate = view.updateShadow(camera, `${lastPoseKey}|${lastContentKey}`, withShadows)
    if (perf.benchmark !== null) gpuTimer?.begin()
    startUploadFrame(renderer)
    renderer.render(view.scene, camera)
    gpuTimer?.end()
    lastRender = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }
    return { ...lastRender }
  }

  function loop(now: number): void {
    frame = requestAnimationFrame(loop)
    const controller = store.controller()
    controller?.tick(now)
    store.sync()
    if (!renderer || !camera || !controller) return
    if (controller.model !== driver.model) {
      const { model } = controller
      // asked for once per model; the view is built on the first frame after it is here
      if (model && !sceneryNow(model.config)) {
        if (sceneryAskedFor !== model) void loadScenery(model.config)
        sceneryAskedFor = model
        return
      }
      rebuild(model)
    }
    if (!view || controller.busy) return
    const dt = frameDt(now)
    applyCameraKeys(dt)
    drainWheelZoom(dt)
    if (store.following && store.selectedId) {
      // Follow camera (F): keep the selection centred, keeping the user's viewing offset.
      const centre = controller.model?.entityCentre(store.selectedId, controller.displayTime)
      if (centre) recentre(centre)
      else if (controller.model?.truckPhase(store.selectedId, controller.displayTime) !== 'waiting') store.toggleFollow() // a truck still to arrive keeps the camera where it is; otherwise the followed entity left the scene (a truck exited the gate): release, the view stays put
    }
    // close to the target a swipe would swing the view round too fast: orbit speed falls with the distance
    if (controls) {
      const radius = camera.position.distanceTo(controls.target)
      controls.rotateSpeed = orbitSpeedFor(radius)
      controls.dampingFactor = orbitDamping(dt)
      controls.maxPolarAngle = maxPolarFor(controls.target.y, radius, controls.getPolarAngle())
    }
    controls?.update()
    camera.updateMatrixWorld()
    if (store.tapped) placeTapLabel()
    // the outline shows which machine the label names
    const outlinedId = store.tapped?.id ?? store.selectedId
    // Auto, paused, camera stopped: nothing moves, so frame time is free and the close-up detail goes up (#still)
    const poseKey = `${camera.position.x},${camera.position.y},${camera.position.z},${camera.quaternion.x},${camera.quaternion.y},${camera.quaternion.z}`
    const cameraMoved = poseKey !== lastPoseKey
    if (cameraMoved) {
      lastPoseKey = poseKey
      lastCameraMoveAt = now
    }
    const boost = perf.setting === 'auto' && perf.pausedDetail && controller.paused && now - lastCameraMoveAt >= PAUSED_DETAIL_SETTLE_MS
    if (boost !== pausedDetail) {
      pausedDetail = boost
      perf.pausedDetailActive = boost
      if (!boost) auto.reset(perf.rung) // the boosted frames say nothing about the rung
    }
    frustum.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    const cpuStart = performance.now()
    driver.frame({
      displayTime: controller.displayTime,
      // O (overlaysVisible) is the master switch over the individual 3D overlays.
      overlays: store.overlaysVisible ? store.overlays : NO_OVERLAYS,
      colourBy: store.colourBy,
      robDisplay: store.robDisplay,
      // Time of day: the sun follows the sim clock (re-applied when the clock moves a minute or the lock changes).
      hour: hourOfDay(store.choice.startDateTime, controller.displayTime),
      lockDaylight: store.lockDaylight,
      live: !controller.paused,
      selectedId: outlinedId,
      cameraPosition: camera.position,
      frustum,
      screen: { camera, width: host.value?.clientWidth || 1, height: host.value?.clientHeight || 1 },
      formatNumber: (n) => store.fmt.number(n, 0),
    })
    store.positional.update(camera.position, view.soundSources())
    const poseDone = performance.now()
    poseMs = poseMs === 0 ? poseDone - cpuStart : poseMs * 0.9 + (poseDone - cpuStart) * 0.1
    if ((import.meta.env.DEV || import.meta.env.MODE === 'smoke') && perf.debugLoadMs > 0) {
      const until = performance.now() + perf.debugLoadMs
      while (performance.now() < until) {
        /* dev-only artificial frame cost */
      }
    }
    // `?render=off` (#322): the whole update above still runs; only the draw is skipped (`renderOnce` draws on demand)
    // Paused with nothing changing, the draws thin out; the few that remain redraw the shadows too, so a model that has just loaded gets its shadow
    if (!controller.paused) view.advanceSurface(dt)
    const contentKey = `${controller.displayTime}|${store.overlaysVisible}|${JSON.stringify(store.overlays)}|${store.colourBy}|${store.robDisplay}|${store.lockDaylight}|${outlinedId}`
    const moving = !controller.paused || cameraMoved || contentKey !== lastContentKey || !view.heroSettled() || perf.benchmark !== null
    lastContentKey = contentKey
    const wasIdle = drawSchedule.idle
    const drawDue = drawSchedule.due(now, moving)
    if (perf.renderEnabled && drawDue) draw(drawSchedule.idle)
    cpuMs = cpuMs === 0 ? performance.now() - cpuStart : cpuMs * 0.9 + (performance.now() - cpuStart) * 0.1
    framesRendered++
    // quality: measure this frame, let Auto judge, apply a changed level on the next frame
    meter.frame(now)
    if (perf.setting !== lastSetting) {
      if (perf.setting === 'auto') auto.reset(perf.rung)
      lastSetting = perf.setting
    }
    if (perf.setting === 'auto' && auto.rung !== perf.rung) auto.reset(perf.rung) // the dev API forced a rung
    auto.setFpsThresholds(perf.debugAuto?.down ?? null, perf.debugAuto?.up ?? null)
    if (wasIdle && !drawSchedule.idle) auto.reset(perf.rung) // the undrawn frames say nothing about the rung either
    if (perf.setting === 'auto' && !pausedDetail && !drawSchedule.idle) auto.frame(now)
    if (appliedKey !== forceKey()) applyQuality()
    if (now - lastReportAt >= 250) {
      lastReportAt = now
      perf.report({ fps: meter.fps, calls: lastRender.calls, triangles: lastRender.triangles, cpuMs, poseMs, closeup: view?.closeupCount() ?? 0, closeupFaces: view?.closeupFaceCount() ?? 0, heroFaces: view?.heroFaceCount() ?? 0, heroEquipment: view?.heroEquipmentCount() ?? 0, ...(view?.poseCounters() ?? { boxesPosed: 0, instanceBytes: 0 }) })
    }
  }

  onMounted(() => {
    const el = host.value
    if (el && webglAvailable()) {
      try {
        renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
        gpuTimer = new GpuFrameTimer(renderer.getContext() as WebGL2RenderingContext)
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
        renderer.shadowMap.enabled = true
        renderer.shadowMap.type = THREE.PCFShadowMap
        renderer.shadowMap.autoUpdate = false // drawn when due, see draw()
        useFilmTone(renderer)
        useSteadyShadowEdges()
        renderer.outputColorSpace = THREE.SRGBColorSpace
        el.appendChild(renderer.domElement)
        renderer.domElement.classList.add('tt-canvas')
        camera = sceneCamera(1)
        // before OrbitControls connects: onWheel stops the event so only it zooms on the wheel (middle-drag still dollies)
        renderer.domElement.addEventListener('wheel', onWheel, { passive: false })
        controls = new OrbitControls(camera, renderer.domElement)
        controls.enableDamping = true
        controls.minDistance = SURFACE_MIN_DISTANCE_M
        controls.maxDistance = 3500
        controls.maxPolarAngle = MAX_POLAR
        controls.mouseButtons.RIGHT = null // onPan* below
        // Map-like handling (phones especially): a pan slides the target along the ground instead of lifting it into the
        // air (an elevated target makes later orbits and pinches swing).
        controls.screenSpacePanning = false
        // two fingers are handled by onTouch* below (an unknown TOUCH value leaves OrbitControls idle)
        controls.touches.TWO = -1 as unknown as THREE.TOUCH
        renderer.domElement.addEventListener('pointerdown', onPanDown)
        window.addEventListener('pointermove', onPanMove)
        window.addEventListener('pointerup', onPanUp)
        window.addEventListener('pointercancel', onPanUp)
        renderer.domElement.addEventListener('dblclick', onDoubleClick)
        renderer.domElement.addEventListener('pointerdown', onTouchDown)
        window.addEventListener('pointermove', onTouchMove)
        window.addEventListener('pointerup', onTouchUp)
        window.addEventListener('pointercancel', onTouchUp)
        renderer.domElement.addEventListener('pointerdown', onPointerDown)
        renderer.domElement.addEventListener('pointerup', onPointerUp)
        renderer.domElement.addEventListener('pointermove', onHover)
        applyQuality()
        resizeObserver = new ResizeObserver(resize)
        resizeObserver.observe(el)
      } catch (err) {
        console.warn('Terminal Twin: WebGL initialisation failed', err)
        renderer = null
        webglFailed.value = true
      }
    } else {
      webglFailed.value = true
    }
    store.attachView({
      cameraTo(entityId, distanceM) {
        const controller = store.controller()
        const centre = controller?.model?.entityCentre(entityId, controller.displayTime)
        if (!centre) return false
        aim(centre, true, distanceM)
        return true
      },
      viewPreset(preset: ViewPresetName) {
        const model = store.controller()?.model
        if (!model || !camera || !controls) return false
        const pose = viewPresetPose(model, preset, camera.aspect)
        if (!pose) return false
        const offset = new THREE.Vector3(pose.direction.x, pose.direction.y, pose.direction.z).multiplyScalar(pose.distanceM)
        placeCamera(pose.target, offset)
        return true
      },
      pickAt,
      setHeroMarkStep: (step) => view?.setHeroMarkStep(step),
      get heroMarkStep() {
        return view?.heroMarkStep ?? 'sharp'
      },
      screenPoint,
      cameraPose: readPose,
      setCameraPose: writePose,
      heroSettled: () => view?.heroSettled() ?? true,
      renderOnce() {
        const info = draw(true)
        if (info) perf.report({ ...perf.stats, calls: info.calls, triangles: info.triangles })
        return info
      },
      takeGpuTimes: () => gpuTimer?.take() ?? null,
      stats: () => (view ? { ...view.stats(), frames: framesRendered, render: { ...lastRender } } : null),
      liveries: () => view?.renderedLiveries() ?? null,
      rigs: () => view?.renderedRigs() ?? null,
      drawBreakdown: () => (view ? view.drawBreakdown(frustum) : null),
      atmosphere: () => view?.atmosphereState() ?? null,
    })
    stopSoundListening = store.positional.listen()
    frame = requestAnimationFrame(loop)
  })

  onBeforeUnmount(() => {
    cancelAnimationFrame(frame)
    stopSoundListening?.()
    resizeObserver?.disconnect()
    store.attachView(null)
    store.positional.update(ORIGIN, [])
    driver.dispose()
    view = null
    renderer?.domElement.removeEventListener('pointerdown', onPointerDown)
    renderer?.domElement.removeEventListener('pointerup', onPointerUp)
    renderer?.domElement.removeEventListener('pointermove', onHover)
    renderer?.domElement.removeEventListener('pointerdown', onPanDown)
    window.removeEventListener('pointermove', onPanMove)
    window.removeEventListener('pointerup', onPanUp)
    window.removeEventListener('pointercancel', onPanUp)
    renderer?.domElement.removeEventListener('dblclick', onDoubleClick)
    renderer?.domElement.removeEventListener('pointerdown', onTouchDown)
    renderer?.domElement.removeEventListener('wheel', onWheel)
    window.removeEventListener('pointermove', onTouchMove)
    window.removeEventListener('pointerup', onTouchUp)
    window.removeEventListener('pointercancel', onTouchUp)
    controls?.dispose()
    renderer?.dispose()
    renderer?.domElement.remove()
    renderer = null
  })

  return { webglFailed }
}
