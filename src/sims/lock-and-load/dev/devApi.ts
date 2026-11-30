/**
 * Dev and smoke-build browser API: `window.__ll`, for Playwright smoke tests and agents. LockAndLoad.vue imports
 * this module dynamically only when `import.meta.env.DEV || import.meta.env.MODE === 'smoke'`, so production builds
 * contain none of it.
 *
 *   __ll.crane()       // live crane state: trolley, rope, swing, load position, rest, timer, truck, hot box
 *   __ll.lastResult()  // the last level result (time, medal, contacts), or null
 *   __ll.loadLevel(1)
 *   __ll.watchExpert(5)  // load a level with the expert autopilot driving (a demo run, saves nothing)
 *   __ll.touch(0, -0.2)  // the touch scheme's axes (trolley, hoist), as the joystick sets them
 *   __ll.score()       // coins this run, clean streak, Perfect chain, best streak, splits (LL7)
 *   __ll.save()        // the saved wallet, per-level bests and settings (LL7, LL11)
 *   __ll.settings({ handed: 'left' })  // change settings as the settings card does; returns them (LL11)
 */
import type { useLockAndLoadStore } from '../store/lockAndLoadStore'
import type { SaveData } from '../modules/saves'
import type { Settings } from '../modules/settings'
import type { LevelResult, Rest, ScoreState, TruckState } from '../types/engine'

export interface CraneSnapshot {
  levelTime: number
  running: boolean
  done: boolean
  trolleyX: number
  rope: number
  swing: number
  loadX: number
  bottomY: number
  loaded: boolean
  rest: Rest | null
  twistlock: 'lock' | 'unlock' | null
  hoistInput: number
  trolleyInput: number
  paused: boolean
  auto: 'travel' | 'approach' | null
  /** The truck lane phase, and the hot-box seconds left (null unless a hot box is carried). */
  truck: TruckState['phase']
  hotLeft: number | null
}

export interface LockAndLoadDevApi {
  crane(): CraneSnapshot
  lastResult(): LevelResult | null
  loadLevel(n: number): void
  watchExpert(n: number): void
  touch(trolley: number, hoist: number): void
  score(): Pick<ScoreState, 'coins' | 'cleanStreak' | 'perfectChain' | 'bestStreak' | 'splits' | 'earned'>
  save(): SaveData
  settings(change?: Partial<Settings>): Settings
}

declare global {
  interface Window {
    __ll?: LockAndLoadDevApi
  }
}

export function installDevApi(store: ReturnType<typeof useLockAndLoadStore>): () => void {
  const api: LockAndLoadDevApi = {
    crane() {
      const s = store.engineState()
      return {
        levelTime: s.levelTime,
        running: s.running,
        done: s.done,
        trolleyX: s.trolleyX,
        rope: s.rope,
        swing: s.swing,
        loadX: s.loadX,
        bottomY: s.bottomY,
        loaded: !!s.load,
        rest: s.rest ? { ...s.rest } : null,
        twistlock: s.twistlock?.action ?? null,
        hoistInput: s.input.hoist,
        trolleyInput: s.input.trolley,
        paused: s.paused,
        auto: s.auto?.target ?? null,
        truck: s.truck.phase,
        hotLeft: s.hotLeft,
      }
    },
    lastResult: () => (store.lastResult ? { ...store.lastResult } : null),
    loadLevel: (n) => store.loadLevel(n),
    watchExpert: (n) => store.loadLevel(n, true),
    touch: (trolley, hoist) => store.setTouch(trolley, hoist),
    score() {
      const sc = store.engineState().score
      const { coins, cleanStreak, perfectChain, bestStreak } = sc
      return { coins, cleanStreak, perfectChain, bestStreak, splits: sc.splits.slice(), earned: { ...sc.earned } }
    },
    save: () => JSON.parse(store.exportSave()) as SaveData,
    settings(change) {
      if (change) store.setSettings(change)
      return { ...store.settings }
    },
  }
  window.__ll = api
  return () => {
    if (window.__ll === api) delete window.__ll
  }
}
