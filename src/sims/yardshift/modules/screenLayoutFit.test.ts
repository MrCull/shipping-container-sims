/**
 * Owner round 8, item 2c: tall phones with short stacks. The play surface is capped at the tallest the level can
 * need (full stacks plus crane headroom at full box size), and the spare height goes to the hint and the controls.
 */
import { describe, expect, it } from 'vitest'
import { createShift } from './engine'
import { LEVELS, levelByNumber } from './levels'
import { layoutFor, MAX_BAY_SHARE, present } from './presentation'
import { bandHeights, contains, MAX_CONTROLS_PX, MAX_HINT_PX, MIN_CONTROLS_PX, NO_INSETS, offset, overlaps, screenLayout, surfaceNeed, type Insets, type ScreenLayout } from './screenLayout'
import { yardFit } from './yardGeometry'
import type { Rect } from '../types/presentation'

const CASES: { name: string; box: { width: number; height: number }; insets?: Insets }[] = [
  { name: 'phone 390 under the site header', box: { width: 390, height: 793 } },
  { name: 'phone 390 full screen with safe-area insets', box: { width: 390, height: 844 }, insets: { top: 47, right: 0, bottom: 34, left: 0 } },
  { name: 'tablet 820x1180', box: { width: 820, height: 1129 } },
  { name: 'desktop 1280x720', box: { width: 1280, height: 669 } },
  { name: 'desktop 1920x1080', box: { width: 1920, height: 1029 } },
]

const bands = (l: ScreenLayout): [string, Rect][] => [
  ['hud', l.hud],
  ['queue', l.queue],
  ['incoming', l.incoming],
  ['surface', l.surface],
  ['hint', l.hint],
  ['controls', l.controls],
]

function pairs<T>(xs: T[]): [T, T][] {
  return xs.flatMap((a, i) => xs.slice(i + 1).map((b): [T, T] => [a, b]))
}

const yardOf = (n: number) => {
  const level = levelByNumber(n)!
  return { stacks: level.stacks.length, capacity: level.capacity }
}

/** Concrete over what full stacks plus headroom need at full box size, px. */
function spareConcrete(surface: Rect, yard: { stacks: number; capacity: number }): number {
  const layout = layoutFor(yard.stacks, { width: surface.w, height: surface.h }, yard.capacity)
  const colW = layout.columns[0]!.w
  return layout.yard.h - yardFit(colW, yard.capacity, Infinity).h
}

/** The truck bays at their largest share of the surface below the beam room. */
function baysFull(surface: Rect, yard: { stacks: number; capacity: number }): boolean {
  const layout = layoutFor(yard.stacks, { width: surface.w, height: surface.h }, yard.capacity)
  return layout.road.h >= Math.round((layout.yard.y + layout.yard.h - layout.road.y) * MAX_BAY_SHARE) - 1
}

describe('Yardshift screen layout fitted to the level (owner round 8)', () => {
  it('the controls band always fits 48 px thumb targets', () => {
    for (const w of [390, 820, 1280]) expect(bandHeights(w).controls).toBeGreaterThanOrEqual(MIN_CONTROLS_PX)
    expect(MIN_CONTROLS_PX).toBeGreaterThanOrEqual(48 + 8)
  })

  for (const c of CASES) {
    describe(c.name, () => {
      for (const level of LEVELS) {
        const yard = yardOf(level.number)
        const layout = screenLayout(c.box, c.insets, yard)

        it(`level ${level.number}: bands inside the safe area, no overlaps, hit regions inside the surface`, () => {
          for (const [name, r] of bands(layout)) expect(contains(layout.safe, r), name).toBe(true)
          for (const [[a, ra], [b, rb]] of pairs(bands(layout))) expect(overlaps(ra, rb), `${a} / ${b}`).toBe(false)
          expect(layout.controls.h).toBeGreaterThanOrEqual(MIN_CONTROLS_PX)
          const vm = present(createShift(level).state, { selection: null }, { width: layout.surface.w, height: layout.surface.h })
          const regions = vm.hitRegions.map((r) => offset(r.rect, layout.surface))
          for (const r of regions) expect(contains(layout.surface, r)).toBe(true)
          for (const [a, b] of pairs(regions)) expect(overlaps(a, b)).toBe(false)
        })
      }
    })
  }

  it('level 3 on a 390x844 phone: no big empty concrete, and the hint and controls take the spare height', () => {
    const yard = yardOf(3)
    const plain = screenLayout({ width: 390, height: 793 })
    const fitted = screenLayout({ width: 390, height: 793 }, NO_INSETS, yard)
    expect(spareConcrete(plain.surface, yard)).toBeGreaterThan(40)
    // Owner round 8 review order: the truck bays at their largest share first, then a modest hint (at most 72 px) and
    // 48 to 52 px buttons (controls at most 60 px), and only then concrete: at most two boxes of it (it was over three).
    const boxH = yardFit(layoutFor(yard.stacks, { width: fitted.surface.w, height: fitted.surface.h }, yard.capacity).columns[0]!.w, yard.capacity, Infinity).boxH
    expect(spareConcrete(fitted.surface, yard)).toBeLessThanOrEqual(2 * boxH)
    const bays = layoutFor(yard.stacks, { width: fitted.surface.w, height: fitted.surface.h }, yard.capacity)
    const total = bays.yard.y + bays.yard.h - bays.road.y
    expect(bays.road.h).toBeGreaterThanOrEqual(Math.round(total * MAX_BAY_SHARE) - 1)
    expect(fitted.hint.h).toBe(MAX_HINT_PX)
    expect(fitted.controls.h).toBe(MAX_CONTROLS_PX)
    expect(MAX_HINT_PX).toBeLessThanOrEqual(72)
    expect(MAX_CONTROLS_PX).toBeLessThanOrEqual(60)
    expect(spareConcrete(plain.surface, yard)).toBeGreaterThan(spareConcrete(fitted.surface, yard))
    expect(fitted.surface.h).toBeLessThan(plain.surface.h)
    expect(fitted.hint.h).toBeGreaterThan(plain.hint.h)
    expect(fitted.controls.h).toBeGreaterThan(plain.controls.h)
    // The fitted surface is still the hero.
    for (const [name, r] of bands(fitted)) if (name !== 'surface') expect(fitted.surface.h, name).toBeGreaterThan(r.h)
  })

  it('a short window keeps the plain layout: no spare, nothing moves', () => {
    const yard = yardOf(5)
    const box = { width: 1280, height: 669 }
    if (screenLayout(box).surface.h <= surfaceNeed(screenLayout(box).surface.w, yard)) {
      expect(screenLayout(box, NO_INSETS, yard)).toEqual(screenLayout(box))
    }
    expect(screenLayout({ width: 390, height: 300 }, NO_INSETS, yard).surface.h).toBeGreaterThanOrEqual(200)
  })

  it('surfaceNeed gives full bays and full-size boxes, and one pixel less does not', () => {
    for (const level of LEVELS) {
      const yard = yardOf(level.number)
      const need = surfaceNeed(390, yard)
      expect(spareConcrete({ x: 0, y: 0, w: 390, h: need }, yard)).toBeGreaterThanOrEqual(0)
      const below = { x: 0, y: 0, w: 390, h: need - 1 }
      expect(spareConcrete(below, yard) < 0 || !baysFull(below, yard)).toBe(true)
      expect(baysFull({ x: 0, y: 0, w: 390, h: need }, yard)).toBe(true)
    }
  })
})


