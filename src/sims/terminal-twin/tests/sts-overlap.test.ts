/** Hoist and trolley together (`kinematics.sts.overlap`, `engine/stsOverlap.ts`): high over the ship, clear of shuttles over the quay. */
import { describe, expect, it } from 'vitest'
import { DEFAULT_STS_KINEMATICS as K } from '../scenario/builder'
import { loweringStart, planSegment, positionAt, QUAY_CLEAR_HOIST_M, trolleyStart, type MotionSegment } from '../engine'

const at = (s: MotionSegment, start: number, t: number): number => positionAt({ ...s, t0: start, t1: start + s.t1 - s.t0 }, t)

/** Checks the path at every tenth of a second from 0 to `end`. */
function checkPath(trolley: (t: number) => number, hoist: (t: number) => number, end: number, laneZ: number): void {
  for (let t = 0; t <= end; t += 0.1) {
    if (trolley(t) < 1.9) expect(hoist(t), `over the ship at ${t}`).toBeGreaterThanOrEqual(49.9)
    else if (trolley(t) < laneZ - 3.1) expect(hoist(t), `over the quay at ${t}`).toBeGreaterThanOrEqual(QUAY_CLEAR_HOIST_M - 0.1)
  }
}

describe('hoist and trolley together', () => {
  it.each([37.2, 43, 48.8])('lowers on the way to the lane at %d m and lifts on the way back, sooner than one after the other', (laneZ) => {
    const inward = planSegment('S', 'trolley', -25, laneZ, 0, K.trolley)
    const down = planSegment('S', 'hoist', 50, 2.6, 0, K.hoistLoaded)
    const lower = loweringStart(inward, down)
    expect(lower).toBeLessThan(inward.t1 - 5)
    checkPath((t) => positionAt(inward, t), (t) => at(down, lower, t), lower + down.t1, laneZ)

    for (const profile of [K.hoistEmpty, K.hoistLoaded]) {
      const up = planSegment('S', 'hoist', 2.6, 50, 0, profile)
      const outward = planSegment('S', 'trolley', laneZ, -25, 0, K.trolley)
      const go = trolleyStart(up, outward)
      expect(go).toBeLessThan(up.t1 - 5)
      checkPath((t) => at(outward, go, t), (t) => positionAt(up, t), go + outward.t1, laneZ)
    }
  })

  it('stays one after the other over the ship', () => {
    const out = planSegment('S', 'trolley', 37.2, -25, 0, K.trolley)
    expect(loweringStart(out, planSegment('S', 'hoist', 50, 10, 0, K.hoistEmpty))).toBe(out.t1)
  })
})
