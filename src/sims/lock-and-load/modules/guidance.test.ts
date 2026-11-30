import { describe, expect, it } from 'vitest'
import type { LevelData, Shift, ShiftState } from '../types/engine'
import { createShift, STEP_S } from './engine'
import { BOX_H, DECK_Y, ROW_X, TRUCK_X } from './geometry'
import {
  ALIGNER_PERFECT_BAND,
  ALIGNER_SEAT_BAND,
  alignerPos,
  alignerView,
  bayPlan,
  chapterOf,
  edgePointer,
  guidanceItems,
  heightGauge,
  nudgeDir,
  settleMarker,
  travelLineY,
} from './guidance'
import { LEVELS } from './levels'

const [L1, L2, L3, L4] = LEVELS as [LevelData, LevelData, LevelData, LevelData]
const GX = ROW_X[4]! // L1's target: Row 03
const at = (shift: Shift, over: Partial<ShiftState>): ShiftState => ({ ...shift.state, ...over })

function lowerToRest(shift: Shift): void {
  shift.dispatch({ type: 'input', trolley: 0, hoist: -0.3 })
  for (let i = 0; i < 2400 && !shift.state.rest; i++) shift.tick(STEP_S)
  shift.dispatch({ type: 'input', trolley: 0, hoist: 0 })
  for (let i = 0; i < 12; i++) shift.tick(STEP_S)
}

describe('alignment bar', () => {
  const s1 = createShift(L1)
  it('hidden far from the target, shown close in', () => {
    expect(alignerView(at(s1, { loadX: GX + 3, trolleyX: GX + 3 }), L1)).toBeNull()
    expect(alignerView(at(s1, { bottomY: DECK_Y + 7.5 }), L1)).toBeNull()
    expect(alignerView(s1.state, L1)).not.toBeNull()
  })
  it('one instruction per situation, both directions', () => {
    const msg = (o: Partial<ShiftState>) => alignerView(at(s1, o), L1)!.message
    expect(msg({ trolleyX: GX + 0.4, loadX: GX + 0.4 })).toBe('◀ Trolley left 0.40 m')
    expect(msg({ trolleyX: GX - 0.62, loadX: GX - 0.62 })).toBe('Trolley right ▶ 0.62 m')
    expect(msg({ trolleyX: GX, loadX: GX + 0.3 })).toBe('Hold, let the swing settle')
    expect(msg({ trolleyX: GX + 0.05, loadX: GX })).toBe('▼ Lower now')
    expect(alignerView(at(s1, { trolleyX: GX, loadX: GX }), L1)!.tone).toBe('go')
  })
  it('resting off the slot: lift then trolley, ◇ hidden, both directions', () => {
    const off = (d: number) =>
      alignerView(at(s1, { trolleyX: GX + d, loadX: GX + d, rest: { kind: 'deck', row: 4, seated: false, offset: d } }), L1)!
    expect(off(0.6)).toMatchObject({ message: 'Lift ▲ a little, then trolley ◀ 0.60 m', tone: 'warn', settle: null })
    expect(off(-0.45).message).toBe('Lift ▲ a little, then trolley ▶ 0.45 m')
    expect(off(-0.45).load).toBeLessThan(50)
  })
  it('seated: Unlock (carrying) and Lock (empty on the truck box)', () => {
    const seated = createShift(L1)
    lowerToRest(seated)
    expect(alignerView(seated.state, L1)).toMatchObject({ message: 'Seated, Unlock', tone: 'go' })
    const pick = createShift(L3)
    lowerToRest(pick)
    expect(alignerView(pick.state, L3)!.message).toBe('Seated, Lock')
  })
  it('the scale is stretched near the centre, with ±25 cm and ±5 cm bands', () => {
    expect(alignerPos(0)).toBe(50)
    expect(alignerPos(1.5)).toBe(100)
    expect(alignerPos(-9)).toBe(0)
    expect(alignerPos(0.25) - 50).toBeGreaterThan(0.25 / 1.5 * 50 * 2)
    expect(ALIGNER_SEAT_BAND).toBeCloseTo(40.8, 1)
    expect(ALIGNER_PERFECT_BAND).toBeCloseTo(18.3, 1)
  })
})

describe('nudges, settle marker, travel line, gauge', () => {
  const s1 = createShift(L1)
  it('nudge arrows only low and off line, or resting off the slot', () => {
    expect(nudgeDir(at(s1, { trolleyX: GX + 0.5, loadX: GX + 0.5 }), L1)).toBeNull() // still 6.5 m up
    expect(nudgeDir(at(s1, { trolleyX: GX + 0.5, loadX: GX + 0.5, bottomY: DECK_Y + 1 }), L1)).toBe('left')
    expect(nudgeDir(at(s1, { trolleyX: GX - 0.5, loadX: GX - 0.5, bottomY: DECK_Y + 1 }), L1)).toBe('right')
    expect(nudgeDir(at(s1, { trolleyX: GX - 0.1, loadX: GX - 0.1, bottomY: DECK_Y + 1 }), L1)).toBeNull()
    const rest = { kind: 'deck' as const, row: 4, seated: false, offset: 0.7 }
    expect(nudgeDir(at(s1, { trolleyX: GX, loadX: GX + 0.7, bottomY: DECK_Y, rest }), L1)).toBe('left')
  })
  it('settle marker under the trolley on the surface below; travel line while carrying', () => {
    expect(settleMarker(at(s1, { trolleyX: GX + 0.3 }), L1)).toEqual({ x: GX + 0.3, y: DECK_Y })
    const s2 = createShift(L2)
    const row = L2.jobs[0]!.target
    const stacked = L2.bay.findIndex((h) => h > 0)
    expect(settleMarker(at(s2, { trolleyX: ROW_X[stacked]!, loadX: ROW_X[row]!, bottomY: DECK_Y + 5 }), L2)!.y).toBe(DECK_Y + BOX_H * L2.bay[stacked]!)
    expect(travelLineY(s1.state, L1)).toBeNull() // hoist only
    expect(travelLineY(s2.state, L2)).toBeGreaterThan(DECK_Y)
    expect(heightGauge(s1.state, L1)).toEqual({ value: '6.5', fill: (6.5 / 14) * 100 })
  })
  it('edge pointer only when the point is off screen, clamped inside the view', () => {
    expect(edgePointer(200, 150, false, 400, 300)).toBeNull()
    const p = edgePointer(900, 150, false, 400, 300)!
    expect(p.x).toBeCloseTo(400 - 34 * 1.6)
    expect(p.y).toBeCloseTo(150)
    expect(p.angle).toBeCloseTo(0)
    expect(edgePointer(200, 150, true, 400, 300)).not.toBeNull()
  })
})

describe('bay plan', () => {
  it('real row labels, target cell and tier, marker over the row (green within ±25 cm)', () => {
    const s1 = createShift(L1)
    const p = bayPlan(s1.state, L1)
    expect(p.title).toBe('Bay 14')
    expect(p.rows.map((r) => r.label)).toEqual(['06', '04', '02', '01', '03', '05'])
    expect(p.target).toEqual({ row: 4, tier: 0 })
    expect(p.head).toBe('Row 03 · Tier 82')
    expect(p.marker).toEqual({ col: 4, hit: true })
    expect(bayPlan(at(s1, { loadX: GX + 0.3 }), L1).marker).toMatchObject({ hit: false })
    expect(bayPlan(at(s1, { loadX: TRUCK_X }), L1).marker).toBe('left')
  })
  it('pick-up on truck while empty; discharge targets the deck box, then the truck', () => {
    const s3 = createShift(L3)
    expect(bayPlan(s3.state, L3).title).toBe('Bay 14 · pick-up on truck')
    expect(bayPlan(s3.state, L3).head).toBe('Row 05 · Tier 82')
    const s4 = createShift(L4)
    expect(bayPlan(s4.state, L4).head).toBe('Row 02 · Tier 84')
    expect(bayPlan(at(s4, { load: { kind: 'std' } }), L4).target).toBeNull()
  })
})

describe('guidance amount', () => {
  it('Full in chapter 1 shows everything; thins after; Light and Off', () => {
    expect(chapterOf(1)).toBe(1)
    expect(chapterOf(6)).toBe(1)
    expect(chapterOf(7)).toBe(2)
    expect(guidanceItems('full', 4)).toEqual({ aligner: true, nudges: true, travelLine: true, settleMarker: true, edgePointer: true })
    expect(guidanceItems('full', 7)).toEqual({ aligner: true, nudges: false, travelLine: false, settleMarker: true, edgePointer: true })
    expect(guidanceItems('light', 1)).toEqual({ aligner: false, nudges: false, travelLine: false, settleMarker: true, edgePointer: true })
    expect(Object.values(guidanceItems('off', 1)).some(Boolean)).toBe(false)
  })
})
