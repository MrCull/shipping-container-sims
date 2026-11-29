/**
 * Lock & Load control mapping (presentation layer): pure functions and small state machines that turn the two touch
 * schemes and the keyboard into engine commands. Scheme A is one floating joystick (x travels the trolley, y hoists);
 * scheme B is a trolley slider and a hoist slider. Both have dead zones and a flick gesture: a quick push up starts
 * the travel-height move, a quick push down the approach-height move. Times are passed in (ms), so there are no
 * timers or DOM here; the Vue components feed pointer positions and `performance.now()`.
 */
import type { AutoTarget } from '../types/engine'

export type ControlScheme = 'joystick' | 'sliders'

/** Joystick and slider dead zones (fraction of full travel). */
export const JOY_DEAD = 0.14
export const SLIDER_DEAD = 0.12
/** A flick: released within this (ms), pushed past `FLICK_PUSH`, and (joystick) never past `FLICK_SIDE` sideways. */
export const FLICK_MS = 280
export const FLICK_PUSH = 0.7
export const FLICK_SIDE = 0.55
/** Two presses of up within this (ms) are a double tap (travel height). */
export const DOUBLE_TAP_MS = 300

/** Zero inside the dead zone, then rescaled so the edge of the dead zone is 0 and full travel is 1. */
export function deadZone(v: number, dz: number): number {
  const a = Math.min(1, Math.abs(v))
  return a < dz ? 0 : (Math.sign(v) * (a - dz)) / (1 - dz)
}

/** Joystick knob offset (screen px, y down) from where the touch began, within `radius`: the clamped knob position
 * and the engine axes (trolley +1 waterside to the right, hoist +1 up). */
export function joystickAxes(dx: number, dy: number, radius: number) {
  const d = Math.hypot(dx, dy)
  const k = d > radius ? radius / d : 1
  const nx = (dx * k) / radius
  const ny = (-dy * k) / radius
  return { knobX: dx * k, knobY: dy * k, nx, ny, trolley: deadZone(nx, JOY_DEAD), hoist: deadZone(ny, JOY_DEAD) }
}

/** A slider position as a fraction 0..1 along it (left to right, or top to bottom) to its raw value -1..1 (right and
 * up positive) and its axis output. */
export function sliderAxis(fraction: number, axis: 'trolley' | 'hoist') {
  const f = Math.max(0, Math.min(1, fraction))
  const v = axis === 'trolley' ? f * 2 - 1 : -(f * 2 - 1)
  return { value: v, output: deadZone(v, SLIDER_DEAD) }
}

/** Tracks one press for a flick. `sample` takes the raw normalised position (before the dead zone). */
export interface FlickTracker {
  start(t: number): void
  sample(nx: number, ny: number): void
  /** The flick's target, or null. A cancelled press (pointer cancel, lost capture, blur) never flicks. */
  end(t: number, cancelled?: boolean): AutoTarget | null
}

export function createFlick(): FlickTracker {
  let t0 = 0
  let maxY = 0
  let minY = 0
  let maxX = 0
  let active = false
  return {
    start(t) {
      t0 = t
      maxY = minY = maxX = 0
      active = true
    },
    sample(nx, ny) {
      maxY = Math.max(maxY, ny)
      minY = Math.min(minY, ny)
      maxX = Math.max(maxX, Math.abs(nx))
    },
    end(t, cancelled = false) {
      const was = active
      active = false
      if (!was || cancelled || t - t0 >= FLICK_MS || maxX >= FLICK_SIDE) return null
      if (maxY > FLICK_PUSH) return 'travel'
      if (minY < -FLICK_PUSH) return 'approach'
      return null
    },
  }
}

/** What a key press asks for. */
export type KeyCommand =
  | { type: 'axes' }
  | { type: 'auto'; target: AutoTarget }
  | { type: 'lock' }
  | { type: 'pause' }
  | { type: 'none' }

const KEY_DIR: Record<string, 'left' | 'right' | 'up' | 'down'> = {
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
}

/** Keyboard state: arrows or WASD to axes, a double tap of up (or E) for travel height, Q for approach height,
 * Space, Enter or L to lock, P or Escape to pause. After a double tap the held up key no longer hoists (it would
 * cancel the move it started) until both vertical keys are up. */
export function createKeyboard() {
  const held = new Set<'left' | 'right' | 'up' | 'down'>()
  let lastUp = -Infinity
  let ignoreY = false
  return {
    axes(): { trolley: number; hoist: number } {
      const trolley = (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0)
      const hoist = ignoreY ? 0 : (held.has('up') ? 1 : 0) - (held.has('down') ? 1 : 0)
      return { trolley, hoist }
    },
    down(code: string, t: number, repeat = false): KeyCommand {
      if (code === 'KeyP' || code === 'Escape') return { type: 'pause' }
      const dir = KEY_DIR[code]
      if (dir) {
        if (repeat) return { type: 'none' }
        held.add(dir)
        if (dir === 'up') {
          const double = t - lastUp < DOUBLE_TAP_MS
          lastUp = t
          if (double) {
            ignoreY = true
            return { type: 'auto', target: 'travel' }
          }
        }
        return { type: 'axes' }
      }
      if (code === 'KeyE') return { type: 'auto', target: 'travel' }
      if (code === 'KeyQ') return { type: 'auto', target: 'approach' }
      if (code === 'Space' || code === 'Enter' || code === 'KeyL') return { type: 'lock' }
      return { type: 'none' }
    },
    up(code: string): KeyCommand {
      const dir = KEY_DIR[code]
      if (!dir) return { type: 'none' }
      held.delete(dir)
      if (!held.has('up') && !held.has('down')) ignoreY = false
      return { type: 'axes' }
    },
    release(): void {
      held.clear()
      ignoreY = false
      lastUp = -Infinity
    },
  }
}
export type Keyboard = ReturnType<typeof createKeyboard>
