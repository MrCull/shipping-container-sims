/**
 * Lock & Load Pinia store: glue only. It holds the engine `Shift`, sums the keyboard and the touch scheme (mapped
 * by modules/controls.ts) into axis input, pauses on request and on blur,
 * advances the engine with fixed 120 Hz steps from the frame clock, and exposes the presentation view. Rules live in
 * modules/engine.ts, view logic in modules/presentation.ts.
 */
import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { createKeyboard, type ControlScheme } from '../modules/controls'
import { createShift, STEP_S } from '../modules/engine'
import { levelByNumber } from '../modules/levels'
import { alignerView, bayPlan, edgeLabel, GUIDANCE_SETTINGS, guidanceItems, heightGauge, nudgeDir, settleMarker, travelLineY, type GuidanceSetting } from '../modules/guidance'
import { present } from '../modules/presentation'
import { DEFAULT_VIEW_MODE, nextViewMode, type ViewMode } from '../modules/viewLayout'
import type { AutoTarget, LevelData, LevelResult, Shift, ShiftEvent, ShiftState } from '../types/engine'

/** A frame longer than this (ms) is clamped, so a background tab never runs a burst of steps. */
export const MAX_FRAME_MS = 100

export const useLockAndLoadStore = defineStore('lock-and-load', () => {
  const level = shallowRef<LevelData>(levelByNumber(1))
  let shift: Shift = createShift(level.value)
  /** Bumped every frame that advanced the engine, so computed views re-read the mutable engine state. */
  const version = ref(0)
  const lastResult = ref<LevelResult | null>(null)
  const message = ref('')
  /** Touch control scheme: A, the floating joystick, or B, the trolley and hoist sliders. */
  const scheme = ref<ControlScheme>('joystick')
  let acc = 0
  const keyboard = createKeyboard()
  const touch = { trolley: 0, hoist: 0 }
  /** The camera setting (split by default); input mapping never depends on it. */
  const viewMode = ref<ViewMode>(DEFAULT_VIEW_MODE)

  function setViewMode(mode: ViewMode): void {
    viewMode.value = mode
  }
  function cycleViewMode(): void {
    viewMode.value = nextViewMode(viewMode.value)
  }
  /** The Guidance setting (Full, Light, Off); the ghost box and bay plan always show. */
  const guidance = ref<GuidanceSetting>('full')
  function cycleGuidance(): void {
    guidance.value = GUIDANCE_SETTINGS[(GUIDANCE_SETTINGS.indexOf(guidance.value) + 1) % GUIDANCE_SETTINGS.length]!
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
    keyboard.release()
    touch.trolley = touch.hoist = 0
    message.value = ''
    version.value++
  }

  function sendInput(): void {
    if (shift.state.done || shift.state.paused) return
    const k = keyboard.axes()
    const c = (v: number) => Math.max(-1, Math.min(1, v))
    shift.dispatch({ type: 'input', trolley: c(k.trolley + touch.trolley), hoist: c(k.hoist + touch.hoist) })
  }

  /** A key press (`KeyboardEvent.code`) at time `t` (ms). Returns true when the key was a game key. */
  function keyDown(code: string, t: number, repeat = false): boolean {
    const cmd = keyboard.down(code, t, repeat)
    if (cmd.type === 'pause') setPaused(!shift.state.paused)
    else if (shift.state.paused) return cmd.type !== 'none'
    else if (cmd.type === 'axes') sendInput()
    else if (cmd.type === 'auto') autoMove(cmd.target)
    else if (cmd.type === 'lock') pressLock()
    if (cmd.type === 'auto') sendInput()
    return cmd.type !== 'none'
  }
  function keyUp(code: string): void {
    if (keyboard.up(code).type === 'axes') sendInput()
  }

  /** The touch scheme's axes (joystick or sliders, after their dead zones). */
  function setTouch(trolley: number, hoist: number): void {
    touch.trolley = trolley
    touch.hoist = hoist
    sendInput()
  }

  /** Travel height (flick up, E, double tap) or approach height (flick down, Q). */
  function autoMove(target: AutoTarget): void {
    const r = shift.dispatch({ type: 'auto', target })
    if (!r.ok && r.rejection.code !== 'paused') message.value = r.rejection.message
    version.value++
  }

  /** Releases every control (pause, blur, hidden tab, pointer cancel). */
  function releaseAll(): void {
    keyboard.release()
    touch.trolley = touch.hoist = 0
    sendInput()
  }

  /** Pauses or resumes. Every control is released either way, and the frame clock restarts so resuming never
   * runs a burst of steps. */
  function setPaused(on: boolean): void {
    releaseAll()
    shift.dispatch({ type: 'pause', paused: on })
    acc = 0
    version.value++
  }

  /** The window lost focus or the tab was hidden: release everything and pause a running level. */
  function onBlur(): void {
    releaseAll()
    if (shift.state.running && !shift.state.done) setPaused(true)
  }

  function setScheme(s: ControlScheme): void {
    releaseAll()
    scheme.value = s
  }

  function pressLock(): void {
    const r = shift.dispatch({ type: 'lock' })
    message.value = r.ok ? '' : r.rejection.message
    version.value++
  }

  /** Advances the engine by a frame of `dtMs` in fixed steps. */
  function frame(dtMs: number): void {
    if (shift.state.paused) {
      acc = 0
      return
    }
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
  /** The destination guidance this frame, thinned by the setting and the chapter (modules/guidance.ts). */
  const guide = computed(() => {
    void version.value
    const st = shift.state
    const lv = level.value
    const on = guidanceItems(guidance.value, lv.n)
    return {
      bayPlan: bayPlan(st, lv),
      aligner: on.aligner ? alignerView(st, lv) : null,
      nudge: on.nudges ? nudgeDir(st, lv) : null,
      settle: on.settleMarker ? settleMarker(st, lv) : null,
      travelY: on.travelLine ? travelLineY(st, lv) : null,
      edge: on.edgePointer ? edgeLabel(st) : null,
      gauge: heightGauge(st, lv),
    }
  })

  return {
    level,
    version,
    view,
    lastResult,
    message,
    scheme,
    viewMode,
    guidance,
    cycleGuidance,
    guide,
    setViewMode,
    cycleViewMode,
    engineState,
    onShiftEvent,
    loadLevel,
    keyDown,
    keyUp,
    setTouch,
    autoMove,
    releaseAll,
    setPaused,
    onBlur,
    setScheme,
    pressLock,
    frame,
  }
})
