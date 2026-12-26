/**
 * TT-R03: keyboard camera. The keymap (camera actions present, dashboard on B, no key bound twice) and the pure
 * pose stepper that turns held keys into pan, orbit, tilt and zoom.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cameraKeyFor, cameraMotion, SHORTCUT_HELP, shortcutFor, type CameraKey } from '../modules/shortcuts'
import { FAST_PAN, PAN_MIN_DISTANCE_M, stepCameraPose, type CameraLimits, type CameraPose } from '../modules/cameraKeys'

const key = (k: string, extra: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean; target: EventTarget | null }> = {}) => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  target: null,
  ...extra,
})

describe('keymap', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('maps every camera action', () => {
    const cases: [string, CameraKey][] = [
      ['w', 'forward'], ['W', 'forward'], ['ArrowUp', 'forward'],
      ['s', 'back'], ['S', 'back'], ['ArrowDown', 'back'],
      ['a', 'left'], ['A', 'left'], ['ArrowLeft', 'left'],
      ['d', 'right'], ['D', 'right'], ['ArrowRight', 'right'],
      ['q', 'turnLeft'], ['Q', 'turnLeft'], ['e', 'turnRight'], ['E', 'turnRight'],
      ['PageUp', 'tiltUp'], ['PageDown', 'tiltDown'],
      ['=', 'zoomIn'], ['+', 'zoomIn'],
      ['-', 'zoomOut'], ['_', 'zoomOut'],
    ]
    for (const [k, action] of cases) expect(cameraKeyFor(key(k)), k).toBe(action)
  })

  it('puts the dashboard on B and frees D', () => {
    expect(shortcutFor(key('b'))).toEqual({ kind: 'dashboard' })
    expect(shortcutFor(key('d'))).toBeNull()
  })

  it('binds no key as both a camera key and a shortcut', () => {
    for (const k of ['q', 'e', 'Q', 'E', 'PageUp', 'PageDown', 'w', 'a', 's', 'd', 'W', 'A', 'S', 'D', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', '=', '+', '-', '_']) {
      expect(shortcutFor(key(k)), `${k} is a camera key`).toBeNull()
    }
    for (const k of ['b', 'f', 'n', 'o', 'l', 'i', 'p', 'k', 'y', 'g', 'v', '.', '?', ' ', '0', '1', 'Escape']) {
      expect(cameraKeyFor(key(k)), `${k} is a shortcut`).toBeNull()
    }
  })

  it('ignores modifiers and typing targets', () => {
    class FakeElement {
      isContentEditable = false
    }
    class FakeInput extends FakeElement {}
    vi.stubGlobal('HTMLElement', FakeElement)
    vi.stubGlobal('HTMLInputElement', FakeInput)
    vi.stubGlobal('HTMLTextAreaElement', class {})
    vi.stubGlobal('HTMLSelectElement', class {})
    expect(cameraKeyFor(key('w', { ctrlKey: true }))).toBeNull()
    expect(cameraKeyFor(key('w', { metaKey: true }))).toBeNull()
    expect(cameraKeyFor(key('w', { altKey: true }))).toBeNull()
    expect(cameraKeyFor(key('w', { target: new FakeInput() as unknown as EventTarget }))).toBeNull()
    expect(cameraKeyFor(key('w', { target: new FakeElement() as unknown as EventTarget }))).toBe('forward')
  })

  it('leaves Esc to the one ordered Esc stack (#169), still listed in the help', () => {
    expect(shortcutFor(key('Escape'))).toBeNull()
    expect(shortcutFor(key('Esc'))).toBeNull()
    expect(SHORTCUT_HELP.map((r) => r.keys)).toContain('shortcuts.key.esc')
  })

  it('lists the camera keys in the help', () => {
    const actions = SHORTCUT_HELP.map((r) => r.action)
    for (const a of ['shortcuts.camPan', 'shortcuts.camFast', 'shortcuts.camOrbit', 'shortcuts.camTilt', 'shortcuts.camZoom']) expect(actions).toContain(a)
    const dashboard = SHORTCUT_HELP.find((r) => r.action === 'shortcuts.dashboard')
    expect(dashboard?.keys).toBe('shortcuts.key.b')
  })
})

describe('cameraMotion', () => {
  const none = { forward: 0, right: 0, orbit: 0, tilt: 0, zoom: 0, fast: false }
  const motion = (keys: CameraKey[], shift = false) => cameraMotion(new Set(keys), shift)

  it('gives every key pair its own axis, and Shift only the faster pan', () => {
    expect(motion(['forward', 'right'])).toEqual({ ...none, forward: 1, right: 1 })
    expect(motion(['back', 'left'], true)).toEqual({ ...none, forward: -1, right: -1, fast: true })
    expect(motion(['turnLeft', 'tiltUp', 'zoomIn'])).toEqual({ ...none, orbit: 1, tilt: 1, zoom: 1 })
    expect(motion(['turnRight', 'tiltDown', 'zoomOut'])).toEqual({ ...none, orbit: -1, tilt: -1, zoom: -1 })
    expect(motion(['forward', 'back', 'turnLeft', 'turnRight'])).toEqual(none)
  })
})

describe('stepCameraPose', () => {
  const limits: CameraLimits = { minDistance: 8, maxDistance: 3500, minPolar: 0.01, maxPolar: Math.PI / 2.05 }
  const pose: CameraPose = { target: { x: 0, y: 0, z: 0 }, distance: 100, azimuth: 0, polar: 1 }
  const idle = { forward: 0, right: 0, orbit: 0, tilt: 0, zoom: 0, fast: false }

  it('does nothing without motion', () => {
    expect(stepCameraPose(pose, idle, 0.5, limits)).toEqual(pose)
  })

  it('pans forward along the heading (away from the camera) on the ground plane', () => {
    const next = stepCameraPose(pose, { ...idle, forward: 1 }, 1, limits)
    expect(next.target.z).toBeLessThan(0) // azimuth 0 puts the camera on +z looking toward -z
    expect(next.target.x).toBeCloseTo(0)
    expect(next.target.y).toBe(0)
    const turned = stepCameraPose({ ...pose, azimuth: Math.PI / 2 }, { ...idle, forward: 1 }, 1, limits)
    expect(turned.target.x).toBeLessThan(0)
    expect(turned.target.z).toBeCloseTo(0)
  })

  it('pans right of the heading', () => {
    expect(stepCameraPose(pose, { ...idle, right: 1 }, 1, limits).target.x).toBeGreaterThan(0)
  })

  it('scales pan speed with distance and time', () => {
    const near = stepCameraPose({ ...pose, distance: 50 }, { ...idle, forward: 1 }, 1, limits)
    const far = stepCameraPose({ ...pose, distance: 500 }, { ...idle, forward: 1 }, 1, limits)
    expect(Math.abs(far.target.z)).toBeCloseTo(Math.abs(near.target.z) * 10)
    const half = stepCameraPose(pose, { ...idle, forward: 1 }, 0.5, limits)
    expect(Math.abs(half.target.z)).toBeCloseTo(Math.abs(stepCameraPose(pose, { ...idle, forward: 1 }, 1, limits).target.z) / 2)
  })

  it('pans no faster diagonally than straight on', () => {
    const next = stepCameraPose(pose, { ...idle, forward: 1, right: 1 }, 1, limits)
    const straight = stepCameraPose(pose, { ...idle, forward: 1 }, 1, limits)
    expect(Math.hypot(next.target.x, next.target.z)).toBeCloseTo(Math.abs(straight.target.z), 6)
  })

  it('pans faster with Shift, and turns, tilts and zooms no faster', () => {
    const fast = { ...idle, fast: true }
    expect(stepCameraPose(pose, { ...fast, forward: 1 }, 1, limits).target.z).toBeCloseTo(FAST_PAN * stepCameraPose(pose, { ...idle, forward: 1 }, 1, limits).target.z, 6)
    const others = { orbit: 1, tilt: 1, zoom: 1 }
    expect(stepCameraPose(pose, { ...fast, ...others }, 0.1, limits)).toEqual(stepCameraPose(pose, { ...idle, ...others }, 0.1, limits))
  })

  it('turns the view left on Q: what was ahead moves to the right', () => {
    const next = stepCameraPose(pose, cameraMotion(new Set<CameraKey>(['turnLeft']), false), 0.5, limits)
    expect(-Math.sin(next.azimuth)).toBeLessThan(0) // from looking toward -z, the heading swings toward -x, the left
  })

  it('keeps a walking pace close up', () => {
    const z = (distance: number): number => stepCameraPose({ ...pose, distance }, { ...idle, forward: 1 }, 1, limits).target.z
    expect(z(3)).toBeCloseTo(z(PAN_MIN_DISTANCE_M), 6)
  })

  it('orbits the azimuth and keeps the target and distance', () => {
    const next = stepCameraPose(pose, { ...idle, orbit: 1 }, 0.5, limits)
    expect(next.azimuth).toBeGreaterThan(pose.azimuth)
    expect(next.target).toEqual(pose.target)
    expect(next.distance).toBe(pose.distance)
  })

  it('tilts within the polar limits', () => {
    expect(stepCameraPose(pose, { ...idle, tilt: 1 }, 0.1, limits).polar).toBeGreaterThan(pose.polar)
    expect(stepCameraPose(pose, { ...idle, tilt: 1 }, 100, limits).polar).toBe(limits.maxPolar)
    expect(stepCameraPose(pose, { ...idle, tilt: -1 }, 100, limits).polar).toBe(limits.minPolar)
  })

  it('zooms within the distance range', () => {
    expect(stepCameraPose(pose, { ...idle, zoom: 1 }, 0.5, limits).distance).toBeLessThan(100)
    expect(stepCameraPose(pose, { ...idle, zoom: -1 }, 0.5, limits).distance).toBeGreaterThan(100)
    expect(stepCameraPose(pose, { ...idle, zoom: 1 }, 1000, limits).distance).toBe(limits.minDistance)
    expect(stepCameraPose(pose, { ...idle, zoom: -1 }, 1000, limits).distance).toBe(limits.maxDistance)
  })
})
