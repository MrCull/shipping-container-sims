/**
 * Dev and smoke-build browser API: `window.__ll`, for Playwright smoke tests and agents. LockAndLoad.vue imports
 * this module dynamically only when `import.meta.env.DEV || import.meta.env.MODE === 'smoke'`, so production builds
 * contain none of it.
 *
 *   __ll.crane()       // live crane state: trolley, rope, swing, load position, rest, timer, truck, hot box
 *   __ll.lastResult()  // the last level result (time, medal, contacts), or null
 *   __ll.loadLevel(1)
 */
import type { useLockAndLoadStore } from '../store/lockAndLoadStore'
import type { LevelResult, Rest, TruckState } from '../types/engine'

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
  }
  window.__ll = api
  return () => {
    if (window.__ll === api) delete window.__ll
  }
}
