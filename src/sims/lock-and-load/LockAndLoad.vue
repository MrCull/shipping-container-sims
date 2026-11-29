<script setup lang="ts">
/**
 * Lock & Load root: the Three.js views (split by default), a minimal HUD and the controls. The store advances the
 * engine; this component only forwards input and draws. The cab panel element follows the renderer's `cabPanel`
 * rectangle (the cab view in split, the full screen in single views); LL6 puts the alignment bar and gauge in it.
 */
import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import './styles/palette.css'
import HoistJoystick from './components/ui/HoistJoystick.vue'
import { useLockAndLoadAudio } from './composables/useLockAndLoadAudio'
import { createCraneScene, type CraneScene } from './modules/craneScene'
import { S } from './modules/strings'
import type { Rect, ViewLayout } from './modules/viewLayout'
import { useLockAndLoadStore } from './store/lockAndLoadStore'

const store = useLockAndLoadStore()
useLockAndLoadAudio(store)
store.loadLevel(1)
const canvas = ref<HTMLCanvasElement | null>(null)
const devApiEnabled = import.meta.env.DEV || import.meta.env.MODE === 'smoke'
let scene: CraneScene | null = null
let raf = 0
let last: number | null = null
let unmounted = false
let uninstallDevApi: (() => void) | null = null
/** The last view layout drawn; replaced only when a rectangle changes, so the HUD re-renders rarely. */
const layout = shallowRef<ViewLayout | null>(null)
let layoutKey = ''
const px = (r: Rect) => ({ left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` })

function loop(now: number): void {
  raf = requestAnimationFrame(loop)
  const dt = last === null ? 0 : now - last
  last = now
  if (!document.hidden) store.frame(dt)
  const job = store.level.jobs[store.engineState().jobIndex]
  const l = scene?.frame(store.engineState(), job ? { row: job.target } : null, dt / 1000, store.viewMode)
  if (l) {
    const key = l.mode + l.passes.map((p) => `;${p.rect.x},${p.rect.y},${p.rect.w},${p.rect.h}`).join('')
    if (key !== layoutKey) {
      layoutKey = key
      layout.value = l
    }
  }
}

const KEYS: Record<string, 'up' | 'down'> = { ArrowUp: 'up', w: 'up', W: 'up', ArrowDown: 'down', s: 'down', S: 'down' }
function onKey(e: KeyboardEvent, down: boolean): void {
  const dir = KEYS[e.key]
  if (dir) {
    e.preventDefault()
    store.setKey(dir, down)
  } else if (down && (e.key === 'v' || e.key === 'V')) {
    store.cycleViewMode()
  } else if (down && (e.key === ' ' || e.key === 'Enter' || e.key === 'l' || e.key === 'L')) {
    e.preventDefault()
    store.pressLock()
  }
}
const keyDown = (e: KeyboardEvent) => onKey(e, true)
const keyUp = (e: KeyboardEvent) => onKey(e, false)
const release = () => store.releaseAll()
const onVisibility = () => {
  if (document.hidden) store.releaseAll()
}

function restart(): void {
  store.loadLevel(store.level.n)
}

onMounted(async () => {
  if (canvas.value) scene = createCraneScene(canvas.value, store.level.jobs[0]?.kind ?? 'std', store.level.bay)
  window.addEventListener('keydown', keyDown)
  window.addEventListener('keyup', keyUp)
  window.addEventListener('blur', release)
  document.addEventListener('visibilitychange', onVisibility)
  raf = requestAnimationFrame(loop)
  if (devApiEnabled) {
    const { installDevApi } = await import('./dev/devApi')
    if (!unmounted) uninstallDevApi = installDevApi(store)
  }
})

onBeforeUnmount(() => {
  unmounted = true
  cancelAnimationFrame(raf)
  window.removeEventListener('keydown', keyDown)
  window.removeEventListener('keyup', keyUp)
  window.removeEventListener('blur', release)
  document.removeEventListener('visibilitychange', onVisibility)
  scene?.dispose()
  uninstallDevApi?.()
})
</script>

<template>
  <div
    class="ll-root"
    data-testid="ll-root"
  >
    <canvas
      ref="canvas"
      class="view"
    />
    <div
      v-if="layout"
      class="cab-panel"
      :class="layout.mode === 'split' ? ['split', layout.landscape ? 'l' : 'p'] : []"
      :style="px(layout.cabPanel)"
      data-testid="ll-cab-panel"
    >
      <span
        v-if="layout.mode === 'split'"
        class="chip cab-chip"
      >{{ S.cabChip }}</span>
    </div>
    <span
      v-if="layout && layout.mode === 'split'"
      class="chip side-chip"
      :style="layout.landscape ? { left: `${layout.cabPanel.x - 12}px`, bottom: '12px', transform: 'translateX(-100%)' } : { right: '16px', top: `${layout.cabPanel.y - 30}px` }"
    >{{ S.sideChip }}</span>
    <div class="hud">
      <button
        class="view-btn pill"
        type="button"
        data-testid="ll-view"
        @click="store.cycleViewMode()"
      >
        {{ S.viewButton(S.viewName[store.viewMode]) }}
      </button>
      <div class="top-left pill">
        <span class="badge">{{ store.view.levelBadge }}</span>{{ store.view.levelName }}
      </div>
      <div class="top-centre">
        <div
          class="timer"
          data-testid="ll-timer"
        >
          {{ store.view.timer }}
        </div>
        <div class="target pill-dark">
          {{ store.view.medalTarget }}
        </div>
        <div
          class="objective pill-dark"
          data-testid="ll-objective"
        >
          {{ store.view.objective }}
        </div>
      </div>
      <div
        v-if="store.view.hint"
        class="hint pill"
      >
        {{ store.view.hint }}
      </div>
      <div
        v-if="store.view.dropLabel"
        class="drop pill-dark"
      >
        {{ store.view.dropLabel }}
      </div>
      <div
        v-if="store.message"
        class="message pill-dark"
      >
        {{ store.message }}
      </div>
      <HoistJoystick @axis="store.setJoystick" />
      <button
        v-if="store.view.lockButton"
        class="lock-btn"
        type="button"
        data-testid="ll-lock"
        @click="store.pressLock()"
      >
        {{ store.view.lockButton.label }}
      </button>
    </div>
    <div
      v-if="store.view.result"
      class="result"
      data-testid="ll-result"
    >
      <div class="card">
        <h2>{{ S.resultTitle }}</h2>
        <div
          class="medal"
          :class="store.view.result.medal"
          data-testid="ll-medal"
        >
          {{ store.view.result.medalName }}
        </div>
        <div class="time">
          {{ store.view.result.time }}
        </div>
        <button
          type="button"
          class="again"
          data-testid="ll-restart"
          @click="restart"
        >
          {{ S.restart }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ll-root {
  position: relative;
  flex: 1;
  min-height: 320px;
  overflow: hidden;
  background: var(--ll-sky);
  font-family: system-ui, sans-serif;
  color: var(--ll-ink);
  user-select: none;
  -webkit-user-select: none;
}
.view {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
}
.cab-panel {
  position: absolute;
  pointer-events: none;
}
.cab-panel.split.l {
  border-left: 3px solid var(--ll-white);
}
.cab-panel.split.p {
  border-top: 3px solid var(--ll-white);
}
.chip {
  position: absolute;
  background: var(--ll-pill-dark);
  color: var(--ll-white);
  border-radius: 999px;
  padding: 2px 10px;
  font-size: 12px;
  font-weight: 600;
  pointer-events: none;
}
.cab-chip {
  top: 10px;
  left: 50%;
  transform: translateX(-50%);
}
.view-btn {
  position: absolute;
  top: 12px;
  right: 16px;
  border: 0;
  font-size: 13px;
  pointer-events: auto;
  cursor: pointer;
}
.hud {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.pill {
  background: var(--ll-pill);
  color: var(--ll-ink);
  border-radius: 999px;
  padding: 6px 14px;
  font-weight: 700;
  box-shadow: 0 2px 8px var(--ll-shadow);
}
.pill-dark {
  background: var(--ll-pill-dark);
  color: var(--ll-white);
  border-radius: 999px;
  padding: 4px 12px;
  font-weight: 600;
}
.top-left {
  position: absolute;
  top: 12px;
  left: 16px;
  display: flex;
  align-items: center;
  gap: 8px;
}
.badge {
  background: var(--ll-badge);
  color: var(--ll-ink);
  border-radius: 6px;
  padding: 0 6px;
  font-size: 13px;
}
.top-centre {
  position: absolute;
  top: 8px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}
.timer {
  font-size: 30px;
  font-weight: 800;
  color: var(--ll-white);
  font-variant-numeric: tabular-nums;
  text-shadow:
    0 0 3px var(--ll-ink),
    0 2px 4px var(--ll-ink);
}
.target {
  font-size: 12px;
}
.objective {
  font-size: 15px;
}
.hint {
  position: absolute;
  top: 42%;
  left: 50%;
  transform: translate(-50%, -50%);
  max-width: 80%;
  text-align: center;
}
.drop {
  position: absolute;
  top: 54%;
  right: 22%;
  font-size: 13px;
}
.message {
  position: absolute;
  bottom: 96px;
  left: 50%;
  transform: translateX(-50%);
}
.lock-btn {
  position: absolute;
  bottom: 24px;
  left: 50%;
  transform: translateX(-50%);
  pointer-events: auto;
  border: 3px solid var(--ll-white);
  background: var(--ll-go);
  color: var(--ll-white);
  font-size: 20px;
  font-weight: 800;
  border-radius: 999px;
  padding: 12px 36px;
  box-shadow: 0 4px 0 var(--ll-go-dark), 0 6px 14px var(--ll-shadow);
  cursor: pointer;
}
.result {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--ll-ink-soft);
}
.card {
  background: var(--ll-white);
  border-radius: 20px;
  padding: 20px 32px;
  text-align: center;
  box-shadow: 0 8px 30px var(--ll-shadow);
}
.card h2 {
  margin: 0 0 8px;
}
.medal {
  font-size: 28px;
  font-weight: 800;
}
.medal.bronze {
  color: var(--ll-bronze);
}
.medal.silver {
  color: var(--ll-silver);
}
.medal.gold {
  color: var(--ll-gold);
}
.medal.master {
  color: var(--ll-master);
}
.time {
  font-size: 22px;
  font-weight: 700;
  margin: 4px 0 12px;
  font-variant-numeric: tabular-nums;
}
.again {
  border: 0;
  background: var(--ll-go);
  color: var(--ll-white);
  font-weight: 800;
  font-size: 16px;
  border-radius: 999px;
  padding: 10px 24px;
  cursor: pointer;
}
</style>
