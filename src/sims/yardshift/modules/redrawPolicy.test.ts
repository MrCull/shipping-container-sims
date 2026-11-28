import { describe, expect, it } from 'vitest'
import { createShift } from './engine'
import { LEVELS } from './levels'
import { layoutFor, present } from './presentation'
import { canvasKey, frameDelay, IDLE_FRAME_MS, MAX_DPR, redrawMode, staticKey } from './redrawPolicy'

const vp = { width: 390, height: 560 }
const viewOf = (n: number) => {
  const shift = createShift(LEVELS[n - 1]!)
  return { shift, vm: present(shift.state, { selection: null }, vp) }
}

describe('Yardshift canvas redraw policy (battery, round 9 B2)', () => {
  it('the canvas key ignores what the canvas never draws (clocks, HUD, hint) and sees what it does', () => {
    const { vm } = viewOf(2)
    const clocksOnly = {
      ...vm,
      clocks: { ...vm.clocks, shift: { ...vm.clocks.shift, text: '0:01', fraction: 0.01 } },
      hint: 'x',
      hud: { ...vm.hud, score: '99' },
    }
    expect(canvasKey(clocksOnly, null)).toBe(canvasKey(vm, null))
    const selected = { ...vm, containers: vm.containers.map((c, i) => (i === 0 ? { ...c, selected: true } : c)) }
    expect(canvasKey(selected, null)).not.toBe(canvasKey(vm, null))
    expect(canvasKey({ ...vm, dimYard: !vm.dimYard }, null)).not.toBe(canvasKey(vm, null))
    const move = { action: { type: 'collect' as const, from: 0 }, from: 0, to: -1, durationMs: 900, progress: 0.2 }
    expect(canvasKey(vm, move)).not.toBe(canvasKey(vm, { ...move, progress: 0.3 }))
  })

  it('a clock tick in play does not change the canvas key', () => {
    const { shift } = viewOf(2)
    const before = canvasKey(present(shift.state, { selection: null }, vp), null)
    shift.tick(100)
    expect(canvasKey(present(shift.state, { selection: null }, vp), null)).toBe(before)
  })

  it('the static layer is keyed by size, layout, dpr and the urgent receipt bay only', () => {
    const layout = layoutFor(4, vp, 3)
    const a = staticKey(390, 560, 2, layout, 3, false)
    expect(staticKey(390, 560, 2, layout, 3, false)).toBe(a)
    expect(staticKey(390, 560, 2, layout, 3, true)).not.toBe(a)
    expect(staticKey(390, 561, 2, layout, 3, false)).not.toBe(a)
    expect(staticKey(390, 560, 1, layout, 3, false)).not.toBe(a)
  })

  it('mode: any screen over the yard or a pause holds; a finished shift only settles its effects', () => {
    expect(redrawMode({ overlay: true, paused: false, playing: true })).toBe('held')
    expect(redrawMode({ overlay: false, paused: true, playing: true })).toBe('held')
    expect(redrawMode({ overlay: false, paused: false, playing: false })).toBe('settle')
    expect(redrawMode({ overlay: false, paused: false, playing: true })).toBe('live')
  })

  it('frames: live effects every frame, the idle bob at about 30 fps, nothing when held or still', () => {
    const live = { live: true, idle: true }
    const idle = { live: false, idle: true }
    const none = { live: false, idle: false }
    expect(frameDelay('live', live)).toBe(0)
    expect(frameDelay('live', idle)).toBe(IDLE_FRAME_MS)
    expect(IDLE_FRAME_MS).toBeGreaterThanOrEqual(30)
    expect(IDLE_FRAME_MS).toBeLessThanOrEqual(40)
    expect(frameDelay('live', none)).toBeNull()
    expect(frameDelay('held', live)).toBeNull()
    expect(frameDelay('settle', live)).toBe(0)
    expect(frameDelay('settle', idle)).toBeNull()
    expect(MAX_DPR).toBe(2)
  })
})
