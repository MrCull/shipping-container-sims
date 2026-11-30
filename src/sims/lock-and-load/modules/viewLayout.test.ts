import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  aimCamera,
  cabFov,
  cabZoomTarget,
  createQualityGovernor,
  DEFAULT_VIEW_MODE,
  layoutViews,
  SPLIT_GUTTER,
  nextViewMode,
  QUALITY_TIERS,
  splitRatioTarget,
  VIEW_MODES,
} from './viewLayout'

describe('view mode setting', () => {
  it('starts in split view and cycles Split, Side, Close, Cab', () => {
    expect(DEFAULT_VIEW_MODE).toBe('split')
    expect(VIEW_MODES).toEqual(['split', 'side', 'close', 'cab'])
    expect(nextViewMode('split')).toBe('side')
    expect(nextViewMode('cab')).toBe('split')
  })

  it('split: landscape puts side left and cab right; portrait side on top and cab below, a gutter apart; the cab panel is the cab pass', () => {
    expect(SPLIT_GUTTER).toBe(10)
    const land = layoutViews('split', 800, 400, 0.62)
    expect(land.passes.map((p) => p.camera)).toEqual(['splitSide', 'cab'])
    expect(land.passes[0]!.rect).toEqual({ x: 0, y: 0, w: 491, h: 400 })
    expect(land.passes[1]!.rect).toEqual({ x: 501, y: 0, w: 299, h: 400 })
    expect(land.cabPanel).toEqual(land.passes[1]!.rect)

    const port = layoutViews('split', 400, 800, 0.56)
    expect(port.passes[0]!.rect).toEqual({ x: 0, y: 0, w: 400, h: 443 })
    expect(port.passes[1]!.rect).toEqual({ x: 0, y: 453, w: 400, h: 347 })
    expect(port.cabPanel).toEqual(port.passes[1]!.rect)
  })

  it('single views are one full-screen pass and the cab panel is the full screen', () => {
    for (const mode of ['side', 'close', 'cab'] as const) {
      const l = layoutViews(mode, 800, 400, 0.62)
      expect(l.passes).toEqual([{ camera: mode, rect: { x: 0, y: 0, w: 800, h: 400 } }])
      expect(l.cabPanel).toEqual({ x: 0, y: 0, w: 800, h: 400 })
    }
  })
})

describe('split ratio by distance to the target', () => {
  it('landscape: about 62% for the side view while travelling, easing to 50% near the target', () => {
    expect(splitRatioTarget(30, true)).toBeCloseTo(0.62)
    expect(splitRatioTarget(null, true)).toBeCloseTo(0.62)
    expect(splitRatioTarget(8, true)).toBeCloseTo(0.56)
    expect(splitRatioTarget(2, true)).toBeCloseTo(0.5)
    expect(splitRatioTarget(-2, true)).toBeCloseTo(0.5)
  })

  it('portrait: the side view on top keeps 56% travelling and 50% near the target', () => {
    expect(splitRatioTarget(30, false)).toBeCloseTo(0.56)
    expect(splitRatioTarget(0, false)).toBeCloseTo(0.5)
  })
})

describe('cab zoom by height above the landing surface', () => {
  it('zooms in as the box nears its landing surface, only when over the target', () => {
    expect(cabZoomTarget(0, 10)).toBe(0)
    expect(cabZoomTarget(0, 8)).toBe(0)
    expect(cabZoomTarget(0, 4)).toBeCloseTo(0.5)
    expect(cabZoomTarget(0, 0)).toBe(1)
    expect(cabZoomTarget(6, 0)).toBe(0)
  })

  it('full zoom narrows the field of view by about 38%', () => {
    expect(cabFov(2, 0)).toBe(33)
    expect(cabFov(0.5, 0)).toBe(60)
    expect(cabFov(2, 1) / cabFov(2, 0)).toBeCloseTo(0.62)
  })

  it('the cab camera rides at the trolley height, looks down and fades no near steel; side views fade it', () => {
    const cab = aimCamera('cab', 1, 10, null, 0)
    expect(cab.position[0]).toBe(10)
    expect(cab.target[1]).toBeLessThan(cab.position[1] - 20)
    expect(cab.fadeNear).toBe(false)
    expect(aimCamera('side', 2, 0, null, 0).fadeNear).toBe(true)
    expect(aimCamera('close', 2, 0, 6, 0).fov).toBe(24)
  })
})

describe('quality tiers', () => {
  const run = (g: ReturnType<typeof createQualityGovernor>, fps: number, seconds: number) => {
    for (let i = 0; i < fps * seconds; i++) g.sample(1 / fps)
  }

  it('steady 60 fps keeps full quality', () => {
    const g = createQualityGovernor()
    run(g, 60, 10)
    expect(g.tier()).toBe(0)
    expect(QUALITY_TIERS[0]).toEqual({ shadows: true, cabScale: 1 })
  })

  it('below 45 fps shadows drop first, then the cab view resolution', () => {
    const g = createQualityGovernor()
    run(g, 30, 4)
    expect(QUALITY_TIERS[g.tier()]!.shadows).toBe(false)
    expect(QUALITY_TIERS[g.tier()]!.cabScale).toBe(1)
    run(g, 30, 4)
    expect(QUALITY_TIERS[g.tier()]).toEqual({ shadows: false, cabScale: 0.5 })
    run(g, 30, 10)
    expect(g.tier()).toBe(QUALITY_TIERS.length - 1)
  })

  it('a single long frame (a hidden tab) never steps down', () => {
    const g = createQualityGovernor()
    run(g, 60, 2)
    g.sample(3)
    run(g, 60, 3)
    expect(g.tier()).toBe(0)
  })
})

describe('view layout purity', () => {
  it('imports no DOM, timers, Three.js or Date.now', () => {
    const src = readFileSync(new URL('./viewLayout.ts', import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '')
    expect(src).not.toMatch(/from 'three'|Date\.now|performance\.now|setTimeout|setInterval|requestAnimationFrame|\bwindow\.|\bdocument\./)
  })
})
