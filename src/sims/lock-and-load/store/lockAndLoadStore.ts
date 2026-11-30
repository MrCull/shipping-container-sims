/**
 * Lock & Load Pinia store: glue only. It holds the engine `Shift`, sums the keyboard and the touch scheme (mapped
 * by modules/controls.ts) into axis input, pauses on request and on blur,
 * advances the engine with fixed 120 Hz steps from the frame clock, and exposes the presentation view. Rules live in
 * modules/engine.ts, view logic in modules/presentation.ts.
 */
import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { trackEvent } from '@/utils/analytics'
import { createAutopilot, type Autopilot } from '../modules/autopilot'
import { createKeyboard, type ControlScheme } from '../modules/controls'
import { createShift, STEP_S } from '../modules/engine'
import { S } from '../modules/strings'
import { presentLevelSelect, startScreen, VISIT_KEY, type StartScreen } from '../modules/levelSelect'
import { levelByNumber } from '../modules/levels'
import { learn, thumbHint as hintFor, type Control } from '../modules/onboarding'
import { alignerView, bayPlan, edgeLabel, GUIDANCE_SETTINGS, guidanceItems, heightGauge, nudgeDir, settleMarker, travelLineY, type GuidanceSetting } from '../modules/guidance'
import { present, presentResults } from '../modules/presentation'
import {
  addCoins,
  exportSave as saveText,
  importSave,
  loadSave,
  settleLevel,
  writeSave,
  type SaveData,
  type SaveStorage,
  type Settlement,
} from '../modules/saves'
import { steadyProfile, updateSettings, type Settings } from '../modules/settings'
import { nextViewMode, type ViewMode } from '../modules/viewLayout'
import type { AutoTarget, LevelData, LevelResult, Shift, ShiftEvent, ShiftState } from '../types/engine'

/** A frame longer than this (ms) is clamped, so a background tab never runs a burst of steps. */
export const MAX_FRAME_MS = 100

/** Browser storage, or null where it is blocked (private mode, tests without a DOM). */
function browserStorage(): SaveStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export const useLockAndLoadStore = defineStore('lock-and-load', () => {
  const level = shallowRef<LevelData>(levelByNumber(1))
  let shift: Shift = createShift(level.value)
  /** This run is played with steady hands (its profile was made with the assist on), so its best is assisted. */
  let runAssisted = false
  /** Bumped every frame that advanced the engine, so computed views re-read the mutable engine state. */
  const version = ref(0)
  const lastResult = ref<LevelResult | null>(null)
  const message = ref('')
  let acc = 0
  const keyboard = createKeyboard()
  const touch = { trolley: 0, hoist: 0 }
  /** The save (coins, bests per level, settings), loaded once from browser storage and written after each change. */
  const storage = browserStorage()
  const save = shallowRef<SaveData>(loadSave(storage))
  /** The settings card's choices (modules/settings.ts), kept in the save. */
  const settings = computed(() => save.value.settings)
  /** Touch control scheme: A, the floating joystick, or B, the trolley and hoist sliders (a saved setting). */
  const scheme = computed<ControlScheme>(() => save.value.settings.scheme)
  /** The camera, opened on the saved default camera; input mapping never depends on it. */
  const viewMode = ref<ViewMode>(save.value.settings.camera)
  /** A demo run (the expert autopilot, LL8) saves nothing and pays nothing, also after the player takes over. */
  const demo = ref(false)
  /** The expert driving this run ("Watch an expert"), until any touch or key hands control to the player. */
  let pilot: Autopilot | null = null
  /** The "demo running" chip: the expert is driving. */
  const demoRunning = ref(false)
  /** What finishing the current level did to the save (null before the finish and for a demo). */
  const settlement = shallowRef<Settlement | null>(null)
  /** The screen: the level being played, or the level select (the ship). */
  const screen = ref<StartScreen>('play')
  /** Controls done this run (onboarding hints clear on them, LL9). */
  let learned: ReadonlySet<Control> = new Set()

  /** Opens the sim: the first visit goes straight into level 1, any later one to the level select. */
  function enter(): void {
    let visited = false
    try {
      visited = storage?.getItem(VISIT_KEY) === '1'
      storage?.setItem(VISIT_KEY, '1')
    } catch {
      // Storage blocked: every visit is a first visit.
    }
    const to = startScreen(visited, save.value)
    loadLevel(to === 'play' ? 1 : levelSelect.value.next)
    screen.value = to
  }
  /** Back to the level select (pause card, results); an unfinished run banks its coins. */
  function showLevelSelect(): void {
    leaveRun('levels')
    releaseAll()
    if (shift.state.running && !shift.state.done && !shift.state.paused) shift.dispatch({ type: 'pause', paused: true })
    screen.value = 'select'
    version.value++
  }

  function setSave(next: SaveData): void {
    save.value = next
    writeSave(storage, next)
  }
  /** Leaves a started, unfinished run (to the level select, the menu, a restart or another level), once per run:
   * banks its net coins and sends the level's fail event. The game has no fail screen (story 12), so a fail is a run
   * left before the finish: `lock_and_load_level_fail` with `reason: 'abandon'` and `to`. A demo saves, pays and
   * reports nothing. */
  let runLeft = false
  function leaveRun(to: 'levels' | 'menu' | 'restart' | 'level'): void {
    const st = shift.state
    if (runLeft || demo.value || !st.running || st.done) return
    runLeft = true
    if (st.score.coins !== 0) setSave(addCoins(save.value, st.score.coins))
    trackEvent('lock_and_load_level_fail', {
      level: level.value.n,
      reason: 'abandon',
      to,
      time: Number(st.levelTime.toFixed(1)),
      contacts: st.contacts,
      hard_impacts: st.hardImpacts,
    })
  }
  /** Leaving the sim (back to the menu, on unmount): an unfinished run is left. */
  function leave(): void {
    leaveRun('menu')
    releaseAll()
  }
  function finish(result: LevelResult): void {
    const st = shift.state
    if (!demo.value) {
      settlement.value = settleLevel(addCoins(save.value, st.score.coins), result, {
        splits: st.score.splits,
        profileVersion: shift.record.profileVersion,
        upgrades: shift.record.upgrades,
        assisted: runAssisted,
      })
      setSave(settlement.value.save)
    }
    trackEvent('lock_and_load_level_complete', {
      level: result.level,
      medal: result.medal,
      time: Number(result.time.toFixed(1)),
      contacts: result.contacts,
      perfects: result.perfects,
      demo: demo.value,
    })
  }
  /** The save as file text, for the export download. */
  function exportSave(): string {
    return saveText(save.value)
  }
  /** Replaces the save with an imported file's; false (and nothing changed) when it is not a save. */
  function importSaveText(text: string): boolean {
    const next = importSave(text)
    if (!next) return false
    releaseAll()
    setSave(next)
    viewMode.value = next.settings.camera
    return true
  }

  function setViewMode(mode: ViewMode): void {
    viewMode.value = mode
  }
  function cycleViewMode(): void {
    viewMode.value = nextViewMode(viewMode.value)
  }
  /** Changes some settings and saves them; a new default camera switches the camera now. */
  function setSettings(change: Partial<Settings>): void {
    if (change.scheme) releaseAll()
    setSave(updateSettings(save.value, change))
    if (change.camera) viewMode.value = change.camera
  }
  /** The Guidance setting (Full, Light, Off, saved); the ghost box and bay plan always show. */
  const guidance = computed<GuidanceSetting>(() => save.value.settings.guidance)
  function cycleGuidance(): void {
    setSettings({ guidance: GUIDANCE_SETTINGS[(GUIDANCE_SETTINGS.indexOf(guidance.value) + 1) % GUIDANCE_SETTINGS.length]! })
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
      if (e.type === 'levelComplete') {
        lastResult.value = e.result
        finish(e.result)
      }
      for (const l of eventListeners) l(e)
    })
  }
  attach()

  function loadLevel(n: number, asDemo = false, reason: 'restart' | 'level' = 'level'): void {
    leaveRun(reason)
    demo.value = asDemo
    pilot = null
    demoRunning.value = false
    settlement.value = null
    level.value = levelByNumber(n)
    runLeft = false
    runAssisted = save.value.settings.steadyHands
    shift = createShift(level.value, { profile: steadyProfile(runAssisted) })
    attach()
    acc = 0
    keyboard.release()
    touch.trolley = touch.hoist = 0
    message.value = ''
    learned = new Set()
    screen.value = 'play'
    version.value++
    if (asDemo) {
      pilot = createAutopilot(level.value)
      demoRunning.value = true
    }
    trackEvent('lock_and_load_level_start', { level: level.value.n, demo: demo.value })
  }

  /** "Watch an expert" (pause card, results): the autopilot plays the current level from the start. */
  function watchExpert(): void {
    loadLevel(level.value.n, true)
  }
  /** Any touch or key during the demo: the player has the crane (the run stays a demo and saves nothing). */
  function takeOver(): void {
    if (!pilot) return
    pilot = null
    demoRunning.value = false
    shift.dispatch({ type: 'input', trolley: 0, hoist: 0 })
    version.value++
  }

  /** Restart level (the pause card and the results screen): there is no move retry. `replay` is true when the
   * level was finished (a voluntary replay). */
  function restartLevel(): void {
    trackEvent('lock_and_load_level_restart', { level: level.value.n, replay: shift.state.done })
    loadLevel(level.value.n, false, 'restart')
  }

  function sendInput(): void {
    if (shift.state.done || shift.state.paused) return
    const k = keyboard.axes()
    const c = (v: number) => Math.max(-1, Math.min(1, v))
    shift.dispatch({ type: 'input', trolley: c(k.trolley + touch.trolley), hoist: c(k.hoist + touch.hoist) })
  }

  /** A key press (`KeyboardEvent.code`) at time `t` (ms). Returns true when the key was a game key. */
  function keyDown(code: string, t: number, repeat = false): boolean {
    if (screen.value === 'select') return false
    takeOver()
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
    if (trolley !== 0 || hoist !== 0) takeOver()
    touch.trolley = trolley
    touch.hoist = hoist
    sendInput()
  }

  /** Travel height (flick up, E, double tap) or approach height (flick down, Q). */
  function autoMove(target: AutoTarget): void {
    takeOver()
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
    setSettings({ scheme: s })
  }

  function pressLock(): void {
    takeOver()
    const r = shift.dispatch({ type: 'lock' })
    learned = learn(learned, shift.state)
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
      if (pilot) for (const a of pilot.step(shift.state)) shift.dispatch(a)
      shift.tick(STEP_S)
      acc -= STEP_S
    }
    learned = learn(learned, shift.state)
    version.value++
  }

  /** The live engine state (mutated in place each step; read it every frame, never keep it). */
  function engineState(): ShiftState {
    return shift.state
  }

  const view = computed(() => {
    void version.value
    // Splits compare with the best from before this run, also once the finish has replaced it.
    const best = settlement.value ? settlement.value.previous : (save.value.levels[String(level.value.n)] ?? null)
    // Once banked (the finish settled it) or never paid (a demo), the run's coins are not added again.
    const banked = demo.value || settlement.value !== null
    const coins = banked ? save.value.coins - shift.state.score.coins : save.value.coins
    return present(shift.state, level.value, { best, coins })
  })

  /** The rejection toast, unless the objective line already says the same thing (a box resting off its slot: the
   * objective reads "Not seated: ..." and a second "Not seated" toast in another pane only doubled it, #402). */
  const toast = computed(() =>
    message.value === S.rejectNotSeated && view.value.objective === S.objectiveOffTarget ? '' : message.value,
  )

  /** The onboarding thumb hint for the control the level introduces, until it has been done (LL9). */
  const thumbHint = computed(() => {
    void version.value
    return screen.value === 'play' ? hintFor(level.value, shift.state, learned) : null
  })

  /** The level select: chapter 1 as the ship, from the save (LL9). */
  const levelSelect = computed(() => presentLevelSelect(save.value))

  /** The results screen once the level is finished, else null. */
  const results = computed(() => {
    void version.value
    const r = shift.state.result
    return r ? presentResults(r, shift.state.score, settlement.value, level.value, demo.value) : null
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
    results,
    save,
    settings,
    setSettings,
    screen,
    enter,
    showLevelSelect,
    leave,
    thumbHint,
    levelSelect,
    demo,
    demoRunning,
    watchExpert,
    takeOver,
    exportSave,
    importSaveText,
    restartLevel,
    lastResult,
    message,
    toast,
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
