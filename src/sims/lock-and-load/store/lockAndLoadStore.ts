/**
 * Lock & Load Pinia store: glue only. It holds the engine `Shift`, turns keys and the joystick into axis input,
 * advances the engine with fixed 120 Hz steps from the frame clock, and exposes the presentation view. Rules live in
 * modules/engine.ts, view logic in modules/presentation.ts.
 */
import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { createShift, STEP_S } from '../modules/engine'
import { levelByNumber } from '../modules/levels'
import { present } from '../modules/presentation'
import { DEFAULT_VIEW_MODE, nextViewMode, type ViewMode } from '../modules/viewLayout'
import type { LevelData, LevelResult, Shift, ShiftEvent, ShiftState } from '../types/engine'

/** A frame longer than this (ms) is clamped, so a background tab never runs a burst of steps. */
export const MAX_FRAME_MS = 100

export const useLockAndLoadStore = defineStore('lock-and-load', () => {
  const level = shallowRef<LevelData>(levelByNumber(1))
  let shift: Shift = createShift(level.value)
  /** Bumped every frame that advanced the engine, so computed views re-read the mutable engine state. */
  const version = ref(0)
  const lastResult = ref<LevelResult | null>(null)
  const message = ref('')
  let acc = 0
  const keys = { up: false, down: false }
  let joystickY = 0
  /** The camera setting (split by default); input mapping never depends on it. */
  const viewMode = ref<ViewMode>(DEFAULT_VIEW_MODE)

  function setViewMode(mode: ViewMode): void {
    viewMode.value = mode
  }
  function cycleViewMode(): void {
    viewMode.value = nextViewMode(viewMode.value)
  }

  /** Listeners to every engine event of every shift (audio and haptics, LL10). */
  const eventListeners = new Set<(e: ShiftEvent) => void>()
  /** Subscribe to the engine's events across level loads; returns the unsubscribe. */
  function onShiftEvent(listener: (e: ShiftEvent) => void): () => void {
    eventListeners.add(listener)
    return () => eventListeners.delete(listener)
  }

  function attach(): void {
    shift.onEvent((e) => {
      if (e.type === 'levelComplete') lastResult.value = e.result
      for (const l of eventListeners) l(e)
    })
  }
  attach()

  function loadLevel(n: number): void {
    level.value = levelByNumber(n)
    shift = createShift(level.value)
    attach()
    acc = 0
    keys.up = keys.down = false
    joystickY = 0
    message.value = ''
    version.value++
  }

  function sendInput(): void {
    if (shift.state.done) return
    const hoist = Math.max(-1, Math.min(1, (keys.up ? 1 : 0) - (keys.down ? 1 : 0) + joystickY))
    shift.dispatch({ type: 'input', trolley: 0, hoist })
  }

  function setKey(dir: 'up' | 'down', down: boolean): void {
    keys[dir] = down
    sendInput()
  }

  /** The joystick's vertical axis, -1 (down) to 1 (up). */
  function setJoystick(y: number): void {
    joystickY = y
    sendInput()
  }

  /** Releases every control (blur, hidden tab). */
  function releaseAll(): void {
    keys.up = keys.down = false
    joystickY = 0
    sendInput()
  }

  function pressLock(): void {
    const r = shift.dispatch({ type: 'lock' })
    message.value = r.ok ? '' : r.rejection.message
    version.value++
  }

  /** Advances the engine by a frame of `dtMs` in fixed steps. */
  function frame(dtMs: number): void {
    acc += Math.min(MAX_FRAME_MS, Math.max(0, dtMs)) / 1000
    while (acc >= STEP_S) {
      shift.tick(STEP_S)
      acc -= STEP_S
    }
    version.value++
  }

  /** The live engine state (mutated in place each step; read it every frame, never keep it). */
  function engineState(): ShiftState {
    return shift.state
  }

  const view = computed(() => {
    void version.value
    return present(shift.state, level.value)
  })

  return {
    level,
    version,
    view,
    lastResult,
    message,
    viewMode,
    setViewMode,
    cycleViewMode,
    engineState,
    onShiftEvent,
    loadLevel,
    setKey,
    setJoystick,
    releaseAll,
    pressLock,
    frame,
  }
})
