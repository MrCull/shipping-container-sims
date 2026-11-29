/**
 * Lock & Load view layout and camera aims: pure numbers (no DOM, timers or Three.js), so the camera system is
 * testable in milliseconds. The renderer (craneScene.ts) applies them; the HUD reads the cab panel rectangle.
 * Values come from the prototype's `liveRender` and `aimCamera` (docs/prototypes/lock-and-load/).
 *
 * Layout contract (LL6 builds the alignment bar and height gauge to it): `layoutViews(...).cabPanel` is the cab
 * view's rectangle in CSS pixels from the top-left of the game area in split view, and the full game area in a
 * single view. The renderer returns it from every `frame`.
 */
import { BOOM_Y } from './geometry'

/** The player's view setting: split (side plus cab, the default) or one full-screen view. */
export type ViewMode = 'split' | 'side' | 'close' | 'cab'
export const VIEW_MODES: readonly ViewMode[] = ['split', 'side', 'close', 'cab']
export const DEFAULT_VIEW_MODE: ViewMode = 'split'
export const nextViewMode = (m: ViewMode): ViewMode => VIEW_MODES[(VIEW_MODES.indexOf(m) + 1) % VIEW_MODES.length]!

/** A camera kind: the split view's side camera is framed tighter than the full-screen side view. */
export type CameraKind = 'splitSide' | 'side' | 'close' | 'cab'

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}
export interface ViewPass {
  camera: CameraKind
  rect: Rect
}
export interface ViewLayout {
  mode: ViewMode
  landscape: boolean
  passes: ViewPass[]
  /** Where the cab HUD (alignment bar, height gauge) goes: the cab pass in split view, else the full screen. */
  cabPanel: Rect
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

/** 1 within 3 m of the target across the quay, falling to 0 at 13 m. */
export const nearness = (dx: number): number => clamp(1 - (Math.abs(dx) - 3) / 10, 0, 1)

/** The side view's share of the split: more room while travelling, half and half near the target. */
export function splitRatioTarget(dxToTarget: number | null, landscape: boolean): number {
  const near = dxToTarget === null ? 0 : nearness(dxToTarget)
  return landscape ? 0.62 - 0.12 * near : 0.56 - 0.06 * near
}

/** Eases `current` toward `target` by `ratePerFrame` of the gap per 60 Hz frame, frame-rate independent. */
export function easeToward(current: number, target: number, ratePerFrame: number, dt: number): number {
  return current + (target - current) * (1 - Math.pow(1 - ratePerFrame, Math.max(0, dt) * 60))
}

/**
 * The dark gutter between the split's two panes, in CSS pixels. Nothing is drawn there: the HUD frames each pane
 * (rounded corners, the cab pane's monitor look) and the gutter shows the frame's navy, so the two views never read
 * as one picture (owner feedback on desktop, #402).
 */
export const SPLIT_GUTTER = 10

export function layoutViews(mode: ViewMode, width: number, height: number, splitRatio: number): ViewLayout {
  const landscape = width >= height
  const full: Rect = { x: 0, y: 0, w: width, h: height }
  if (mode !== 'split') return { mode, landscape, passes: [{ camera: mode, rect: full }], cabPanel: full }
  let side: Rect
  let cab: Rect
  const G = SPLIT_GUTTER / 2
  if (landscape) {
    const sw = Math.round(width * splitRatio)
    side = { x: 0, y: 0, w: sw - G, h: height }
    cab = { x: sw + G, y: 0, w: width - sw - G, h: height }
  } else {
    const sh = Math.round(height * splitRatio)
    side = { x: 0, y: 0, w: width, h: sh - G }
    cab = { x: 0, y: sh + G, w: width, h: height - sh - G }
  }
  return {
    mode,
    landscape,
    passes: [
      { camera: 'splitSide', rect: side },
      { camera: 'cab', rect: cab },
    ],
    cabPanel: cab,
  }
}

/** Cab zoom 0..1: rises over the last 8 m above the landing surface while within 5 m of the target. */
export function cabZoomTarget(dxToTarget: number, heightAboveSurface: number): number {
  return Math.abs(dxToTarget) < 5 ? clamp(1 - heightAboveSurface / 8, 0, 1) : 0
}

/** Full zoom narrows the cab's field of view by this share. */
export const CAB_ZOOM_NARROWING = 0.38
export const cabFov = (aspect: number, zoom: number): number => (aspect > 1 ? 33 : 60) * (1 - CAB_ZOOM_NARROWING * zoom)

/** The cab camera centres midway between the trolley and the box, so the box stays in frame and the swing shows. */
export const cabCentreX = (trolleyX: number, loadX: number): number => (trolleyX + loadX) / 2

/** Where a side camera looks across the quay: split and close lean toward the target, side gently follows. */
export function focusX(camera: CameraKind, loadX: number, targetX: number | null): number {
  const t = targetX ?? loadX
  if (camera === 'close') return loadX * 0.7 + t * 0.3
  if (camera === 'splitSide') return loadX * 0.6 + t * 0.4
  return loadX * 0.35 + 3 * 0.65
}

/** The height a side camera looks at, or null for the view's fixed height. */
export function focusY(camera: CameraKind, bottomY: number, targetSurfaceY: number | null): number | null {
  if (camera === 'close') return clamp(bottomY - 1, 4, 16)
  if (camera === 'splitSide') return clamp(Math.max(bottomY, targetSurfaceY ?? 0) + 1.5, 7, 15)
  return null
}

const SIDE_VIEWS = {
  splitSide: { yaw: -14, pitch: 12, fov: 15, spanL: 40, spanP: 36, ty: 9 },
  side: { yaw: -14, pitch: 13, fov: 15, spanL: 56, spanP: 31, ty: 11 },
  close: { yaw: -34, pitch: 26, fov: 24, spanL: 33, spanP: 21, ty: 6 },
} as const

export type Vec3 = [number, number, number]
export interface CameraAim {
  position: Vec3
  target: Vec3
  up: Vec3
  fov: number
  far: number
  fogNear: number
  fogFar: number
  /** Fade the near-side crane steel (legs and portal beams in front of the work plane). */
  fadeNear: boolean
}

/**
 * The camera pose for a pass. Side views use a long lens from the near side; `fx`, `fy` are the focus (see
 * `focusX`, `focusY`). The cab looks straight down from the trolley at `fx` (the cab centre) with `cabZoom`.
 */
export function aimCamera(camera: CameraKind, aspect: number, fx: number, fy: number | null, cabZoom: number): CameraAim {
  if (camera === 'cab') {
    return {
      position: [fx, BOOM_Y - 2.1, 2.4],
      target: [fx, 0, -0.3],
      up: [0, 0, -1],
      fov: cabFov(aspect, cabZoom),
      far: 600,
      fogNear: 170,
      fogFar: 380,
      fadeNear: false,
    }
  }
  const v = SIDE_VIEWS[camera]
  const span = aspect > 1 ? v.spanL : v.spanP
  const hf = 2 * Math.atan(Math.tan((v.fov * Math.PI) / 360) * aspect)
  const d = span / 2 / Math.tan(hf / 2)
  const yaw = (v.yaw * Math.PI) / 180
  const p = (v.pitch * Math.PI) / 180
  const ty = fy ?? v.ty
  return {
    position: [fx + d * Math.sin(yaw) * Math.cos(p), ty + d * Math.sin(p), d * Math.cos(yaw) * Math.cos(p)],
    target: [fx, ty, 0],
    up: [0, 1, 0],
    fov: v.fov,
    far: d + 600,
    fogNear: d + 90,
    fogFar: d + 330,
    fadeNear: true,
  }
}

/** Single-view switches blend over this many seconds (ease in-out). */
export const BLEND_S = 0.45
export const easeInOut = (t: number): number => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2)

/** Quality tiers, best first: shadows go first, then the cab view renders at half resolution. */
export interface QualityTier {
  shadows: boolean
  cabScale: number
}
export const QUALITY_TIERS: readonly QualityTier[] = [
  { shadows: true, cabScale: 1 },
  { shadows: false, cabScale: 1 },
  { shadows: false, cabScale: 0.5 },
]
/** Frame rate below which quality steps down. */
export const MIN_FPS = 45

/**
 * Steps quality down when the frame rate stays below `MIN_FPS`: frames are counted in 1 s windows after a 1 s
 * warm-up (shader compiles); two slow windows in a row step down one tier. A frame over 0.5 s (a hidden tab) resets
 * the window and is not counted. It never steps back up, so the picture does not flicker between tiers.
 */
export function createQualityGovernor(): { sample(dt: number): number; tier(): number } {
  let tier = 0
  let warm = 1
  let windowT = 0
  let frames = 0
  let slow = 0
  return {
    sample(dt) {
      if (dt > 0.5) {
        windowT = frames = 0
        return tier
      }
      if (warm > 0) {
        warm -= dt
        return tier
      }
      windowT += dt
      frames++
      if (windowT >= 1) {
        slow = frames / windowT < MIN_FPS ? slow + 1 : 0
        windowT = frames = 0
        if (slow >= 2 && tier < QUALITY_TIERS.length - 1) {
          tier++
          slow = 0
        }
      }
      return tier
    },
    tier: () => tier,
  }
}
