<script setup lang="ts">
/**
 * Lock & Load root: the Three.js views (split by default), a minimal HUD and the controls. The store advances the
 * engine; this component only forwards input and draws. The cab panel element follows the renderer's `cabPanel`
 * rectangle (the cab view in split, the full screen in single views); it holds the alignment bar and height gauge.
 * Destination guidance (bay plan, nudges, edge pointer) comes from `store.guide` (modules/guidance.ts).
 */
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import './styles/palette.css'
import LevelSelect from './components/LevelSelect.vue'
import CraneJoystick from './components/ui/CraneJoystick.vue'
import BayPlan from './components/ui/BayPlan.vue'
import CraneSliders from './components/ui/CraneSliders.vue'
import ResultsPanel from './components/ui/ResultsPanel.vue'
import RewardFloats from './components/ui/RewardFloats.vue'
import SettingsCard from './components/ui/SettingsCard.vue'
import ThumbHint from './components/ui/ThumbHint.vue'
import { useLockAndLoadAudio } from './composables/useLockAndLoadAudio'
import { createCraneScene, type CraneScene } from './modules/craneScene'
import { guideTarget } from './modules/engine'
import { controlPlacement } from './modules/settings'
import { ALIGNER_PERFECT_BAND, ALIGNER_SEAT_BAND } from './modules/guidance'
import { S } from './modules/strings'
import type { Rect, ViewLayout } from './modules/viewLayout'
import { useLockAndLoadStore } from './store/lockAndLoadStore'
import type { LeaveGuard } from '@/types/sim'

const store = useLockAndLoadStore()
useLockAndLoadAudio(store, { cleanStreak: () => store.view.cleanStreak, haptics: () => store.settings.haptics })
store.enter()
const leaveGuard: LeaveGuard = {
  inProgress: () => {
    const st = store.engineState()
    return store.screen === 'play' && !store.demo && st.running && !st.done
  },
  hold: () => {
    if (store.engineState().paused) return () => {}
    store.setPaused(true)
    return () => store.setPaused(false)
  },
}
defineExpose({ leaveGuard })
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
/** Where the hot-box tag sits (CSS pixels), above the carried box. */
const hotAt = shallowRef<{ x: number; y: number } | null>(null)
/** Nudge arrows (one per pass) and the edge pointer, in CSS pixels; replaced only when they move a whole pixel. */
const nudgeAt = shallowRef<{ x: number; y: number }[]>([])
const edgeAt = shallowRef<{ x: number; y: number; angle: number } | null>(null)
const pts = (a: { x: number; y: number }[]) => a.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join(';')
/** The box on screen at the last frame (not reactive): where reward floats start. */
let boxAt: { x: number; y: number } | null = null
const root = ref<HTMLElement | null>(null)
const coinsEl = ref<HTMLElement | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)
const saveMessage = ref('')
/** The settings card is open (from the pause card). */
const settingsOpen = ref(false)
/** Where the controls sit for the handedness setting. */
const place = computed(() => controlPlacement(store.settings.handed))
function coinTarget(): { x: number; y: number } | null {
  const r = coinsEl.value?.getBoundingClientRect()
  const o = root.value?.getBoundingClientRect()
  return r && o ? { x: r.left - o.left + 12, y: r.top - o.top + r.height / 2 } : null
}

/** Downloads the save as a JSON file. */
function exportSave(): void {
  const url = URL.createObjectURL(new Blob([store.exportSave()], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = 'lock-and-load-save.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
async function importSave(e: Event): Promise<void> {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  saveMessage.value = store.importSaveText(await file.text()) ? S.importDone : S.importFailed
}
const px = (r: Rect) => ({ left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` })
/**
 * Landscape split: the centred HUD (timer column, hints, toast) centres on the side pane, so nothing straddles the
 * gutter between the two views; on narrow screens it keeps at least 300 px (or half the width) from the left edge,
 * clear of the level pill and bay plan.
 */
/** The strip between the split's panes, painted navy (the frames' rounded corners leave its ends uncovered). */
const gutter = computed<Rect | null>(() => {
  const l = layout.value
  if (!l || l.mode !== 'split') return null
  const side = l.passes[0]!.rect
  const cab = l.cabPanel
  return l.landscape
    ? { x: side.w, y: 0, w: cab.x - side.w, h: cab.h }
    : { x: 0, y: side.h, w: cab.w, h: cab.y - side.h }
})
const hudVars = computed(() => {
  const l = layout.value
  if (!l || l.mode !== 'split' || !l.landscape) return {}
  const side = l.passes[0]!.rect
  const width = l.cabPanel.x + l.cabPanel.w
  return { '--ll-side-cx': `${Math.round(Math.max(side.w / 2, Math.min(width / 2, 300)))}px` }
})

function loop(now: number): void {
  raf = requestAnimationFrame(loop)
  const dt = last === null ? 0 : now - last
  last = now
  if (!document.hidden) store.frame(dt)
  const g = store.guide
  const guides = { settle: g.settle, travelY: g.travelY, nudge: g.nudge, edge: g.edge !== null }
  const l = scene?.frame(store.engineState(), guideTarget(store.engineState(), store.level), dt / 1000, store.viewMode, guides)
  if (l) {
    if (pts(l.nudgeAt) !== pts(nudgeAt.value)) nudgeAt.value = l.nudgeAt.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }))
    const e = l.edgeAt ? { x: Math.round(l.edgeAt.x), y: Math.round(l.edgeAt.y), angle: Math.round(l.edgeAt.angle * 20) / 20 } : null
    if (e?.x !== edgeAt.value?.x || e?.y !== edgeAt.value?.y || e?.angle !== edgeAt.value?.angle) edgeAt.value = e
    boxAt = l.boxAt
    // The hot-box tag follows the box; updated only while it shows.
    const at = store.view.hotTimer ? l.boxAt : null
    if (at?.x !== hotAt.value?.x || at?.y !== hotAt.value?.y) hotAt.value = at ? { x: Math.round(at.x), y: Math.round(at.y) } : null
    const key = l.mode + l.passes.map((p) => `;${p.rect.x},${p.rect.y},${p.rect.w},${p.rect.h}`).join('')
    if (key !== layoutKey) {
      layoutKey = key
      layout.value = l
    }
  }
}

const keyDown = (e: KeyboardEvent) => {
  if (e.code === 'KeyV' && !e.repeat) store.cycleViewMode()
  else if (store.keyDown(e.code, e.timeStamp, e.repeat)) e.preventDefault()
}
const keyUp = (e: KeyboardEvent) => store.keyUp(e.code)
/** Any touch during the expert demo hands control to the player (keys do so in the store). */
const takeOver = () => store.takeOver()
const release = () => store.onBlur()
const onVisibility = () => {
  if (document.hidden) store.onBlur()
}

function restart(): void {
  saveMessage.value = ''
  settingsOpen.value = false
  store.restartLevel()
}
function nextLevel(): void {
  store.loadLevel(store.level.n + 1)
}

function buildScene(): void {
  scene?.dispose()
  const deckKinds = store.level.jobs.flatMap((j) =>
    j.from === 'deck' && j.tier !== undefined ? [{ row: j.target, tier: j.tier, kind: j.kind }] : [],
  )
  if (canvas.value) scene = createCraneScene(canvas.value, store.level.jobs[0]?.kind ?? 'std', store.level.bay, deckKinds)
}
watch(
  () => store.level,
  () => buildScene(),
)

onMounted(async () => {
  buildScene()
  window.addEventListener('keydown', keyDown)
  window.addEventListener('pointerdown', takeOver, true)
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
  store.leave()
  cancelAnimationFrame(raf)
  window.removeEventListener('keydown', keyDown)
  window.removeEventListener('pointerdown', takeOver, true)
  window.removeEventListener('keyup', keyUp)
  window.removeEventListener('blur', release)
  document.removeEventListener('visibilitychange', onVisibility)
  scene?.dispose()
  uninstallDevApi?.()
})
</script>

<template>
  <div
    ref="root"
    class="ll-root"
    data-testid="ll-root"
  >
    <canvas
      ref="canvas"
      class="view"
    />
    <div
      v-if="gutter"
      class="split-gutter"
      :style="px(gutter)"
    />
    <div
      v-if="layout && layout.mode === 'split'"
      class="side-frame"
      :style="px(layout.passes[0]!.rect)"
      data-testid="ll-side-frame"
    />
    <div
      v-if="layout"
      class="cab-panel"
      :class="layout.mode === 'split' ? ['split', layout.landscape ? 'l' : 'p'] : []"
      :style="px(layout.cabPanel)"
      data-testid="ll-cab-panel"
    >
      <span
        v-if="layout.mode === 'split' && !store.demoRunning"
        class="chip cab-chip"
        data-testid="ll-cab-chip"
      >{{ S.cabChip }}</span>
      <span
        v-if="store.demoRunning && !store.results"
        class="chip cab-chip demo-chip"
        data-testid="ll-demo-chip"
      >{{ S.demoChip }}</span>
      <div
        v-if="store.guide.gauge && (layout.mode === 'split' || layout.mode === 'cab')"
        class="gauge"
        data-testid="ll-gauge"
      >
        <b>{{ store.guide.gauge.value }}</b>
        <div class="gauge-bar">
          <div
            class="gauge-lvl"
            :style="{ bottom: `${store.guide.gauge.fill}%` }"
          />
        </div>
        <b>m</b>
      </div>
      <div
        v-if="store.guide.aligner"
        class="aligner"
        data-testid="ll-aligner"
      >
        <div
          class="al-msg"
          :class="store.guide.aligner.tone"
        >
          {{ store.guide.aligner.message }}
        </div>
        <div class="al-bar">
          <i
            class="al-seat"
            :style="{ width: `${ALIGNER_SEAT_BAND}%` }"
          />
          <i
            class="al-pf"
            :style="{ width: `${ALIGNER_PERFECT_BAND}%` }"
          />
          <i
            v-if="store.guide.aligner.settle !== null"
            class="al-set"
            :style="{ left: `${store.guide.aligner.settle}%` }"
          />
          <i
            class="al-load"
            :style="{ left: `${store.guide.aligner.load}%` }"
          />
        </div>
        <div class="al-key">
          <span>{{ S.alignKeyLoad }}</span><span>{{ S.alignKeySettle }}</span>
        </div>
      </div>
    </div>
    <span
      v-if="layout && layout.mode === 'split'"
      class="chip side-chip"
      :style="layout.landscape ? { left: `${layout.cabPanel.x - 12}px`, bottom: '12px', transform: 'translateX(-100%)' } : { right: '16px', top: `${layout.cabPanel.y - 30}px` }"
    >{{ S.sideChip }}</span>
    <div
      class="hud"
      :style="hudVars"
    >
      <BayPlan :plan="store.guide.bayPlan" />
      <div
        v-for="(n, i) in store.guide.nudge ? nudgeAt : []"
        :key="i"
        class="nudge"
        :class="store.guide.nudge === 'left' ? 'l' : 'r'"
        :style="{ left: `${n.x}px`, top: `${n.y}px` }"
        data-testid="ll-nudge"
      >
        <i>{{ store.guide.nudge === 'left' ? '◀' : '▶' }}</i><i>{{ store.guide.nudge === 'left' ? '◀' : '▶' }}</i><i>{{ store.guide.nudge === 'left' ? '◀' : '▶' }}</i>
      </div>
      <div
        v-if="store.guide.edge && edgeAt"
        class="edge"
        :style="{ left: `${edgeAt.x}px`, top: `${edgeAt.y}px` }"
        data-testid="ll-edge"
      >
        <span
          class="ar"
          :style="{ transform: `rotate(${edgeAt.angle}rad)` }"
        >➜</span>{{ store.guide.edge }}
      </div>
      <div class="top-left">
        <div class="pill">
          <span class="badge">{{ store.view.levelBadge }}</span><span class="lvl-name">{{ store.view.levelName }}</span>
        </div>
        <div
          ref="coinsEl"
          class="pill coins"
          data-testid="ll-coins"
          :aria-label="S.coinsLabel"
        >
          <i class="coin" />{{ store.view.coinsLabel }}
        </div>
      </div>
      <div class="top-centre">
        <div
          class="timer"
          data-testid="ll-timer"
        >
          {{ store.view.timer }}
        </div>
        <div
          class="target pill-dark"
          data-testid="ll-target"
        >
          {{ store.view.medalTarget }}
          <span
            v-if="store.view.splitDelta"
            :class="store.view.splitDelta.good ? 'good' : 'bad'"
          >{{ store.view.splitDelta.text }}</span>
        </div>
        <div
          v-if="store.view.streakChip"
          class="streak"
          data-testid="ll-streak"
        >
          {{ store.view.streakChip }}
        </div>
        <div
          class="objective pill-dark"
          data-testid="ll-objective"
        >
          {{ store.view.objective }}
        </div>
      </div>
      <div
        v-if="store.view.hint && !store.thumbHint"
        class="hint pill"
      >
        {{ store.view.hint }}
      </div>
      <ThumbHint
        v-if="store.thumbHint"
        :hint="store.thumbHint"
      />
      <div
        v-if="store.view.hotTimer && hotAt"
        class="hot-tag"
        :class="{ low: store.view.hotTimer.low }"
        :style="{ left: `${hotAt.x}px`, top: `${hotAt.y}px` }"
        data-testid="ll-hot-timer"
      >
        {{ store.view.hotTimer.label }}
      </div>
      <div
        v-if="store.view.dropLabel && !(store.guide.gauge && layout && (layout.mode === 'split' || layout.mode === 'cab'))"
        class="drop pill-dark"
      >
        {{ store.view.dropLabel }}
      </div>
      <div
        v-if="store.toast"
        class="message pill-dark"
        data-testid="ll-message"
      >
        {{ store.toast }}
      </div>
      <div
        v-if="store.view.swingHint"
        class="swing-hint pill"
        data-testid="ll-swing-hint"
      >
        {{ store.view.swingHint }}
      </div>
      <div
        v-if="store.view.autoLabel"
        class="auto pill-dark"
      >
        {{ store.view.autoLabel }}
      </div>
      <RewardFloats
        :float="store.view.awardFloat"
        :origin="() => boxAt"
        :target="coinTarget"
      />
      <CraneJoystick
        v-if="store.scheme === 'joystick'"
        :side="place.stick"
        @axes="store.setTouch"
        @flick="store.autoMove"
      />
      <CraneSliders
        v-else
        :trolley-side="place.trolley"
        :hoist-side="place.hoist"
        @axes="store.setTouch"
        @flick="store.autoMove"
      />
      <div class="top-right">
        <button
          class="view-btn pill"
          type="button"
          data-testid="ll-view"
          @click="store.cycleViewMode()"
        >
          <span class="view-word">{{ S.viewWord }}</span>{{ S.viewName[store.viewMode] }}
        </button>
        <button
          type="button"
          class="icon-btn"
          data-testid="ll-pause"
          :aria-label="S.pause"
          @click="store.setPaused(true)"
        >
          ❚❚
        </button>
      </div>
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
      v-if="store.view.paused && store.screen === 'play'"
      class="result"
      data-testid="ll-paused"
    >
      <SettingsCard
        v-if="settingsOpen"
        :settings="store.settings"
        :message="saveMessage"
        @change="store.setSettings"
        @export="exportSave"
        @import="fileInput?.click()"
        @done="settingsOpen = false"
      />
      <div
        v-else
        class="card"
      >
        <h2>{{ S.paused }}</h2>
        <div class="buttons">
          <button
            type="button"
            class="again"
            data-testid="ll-resume"
            @click="store.setPaused(false)"
          >
            {{ S.resume }}
          </button>
          <button
            type="button"
            class="again secondary"
            data-testid="ll-restart-level"
            @click="restart"
          >
            {{ S.restartLevel }}
          </button>
          <button
            type="button"
            class="again secondary"
            data-testid="ll-watch-expert"
            @click="store.watchExpert()"
          >
            {{ S.watchExpert }}
          </button>
          <button
            type="button"
            class="again secondary"
            data-testid="ll-levels"
            @click="store.showLevelSelect()"
          >
            {{ S.levels }}
          </button>
        </div>
        <div class="extra-row">
          <button
            type="button"
            class="again secondary"
            data-testid="ll-settings-open"
            @click="settingsOpen = true"
          >
            {{ S.settings }}
          </button>
        </div>
      </div>
    </div>
    <div
      v-if="store.results"
      class="result"
      data-testid="ll-result"
    >
      <ResultsPanel
        :results="store.results"
        :has-next="store.view.hasNext"
        @restart="restart"
        @next="nextLevel"
        @levels="store.showLevelSelect()"
        @expert="store.watchExpert()"
      />
    </div>
    <LevelSelect
      v-if="store.screen === 'select'"
      :view="store.levelSelect"
      @play="store.loadLevel"
      @settings="settingsOpen = true"
    />
    <input
      ref="fileInput"
      type="file"
      accept="application/json,.json"
      hidden
      @change="importSave"
    >
    <div
      v-if="settingsOpen && store.screen === 'select'"
      class="result"
    >
      <SettingsCard
        :settings="store.settings"
        :message="saveMessage"
        @change="store.setSettings"
        @export="exportSave"
        @import="fileInput?.click()"
        @done="settingsOpen = false"
      />
    </div>
  </div>
</template>

<style scoped>
.ll-root {
  position: relative;
  touch-action: none;
  overscroll-behavior: none;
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
/* Split: each pane is framed with rounded corners; the frames' navy spread fills the gutter between them
 * (SPLIT_GUTTER, half each), so the two views read as two screens, not one picture. The cab pane is the operator's
 * monitor: a steel bezel and a dark vignette. */
.side-frame,
.cab-panel.split {
  border-radius: var(--ll-pane-radius);
  box-shadow:
    0 0 0 var(--ll-gutter-half) var(--ll-gutter),
    inset 0 0 0 1px var(--ll-pane-edge);
}
.side-frame,
.split-gutter {
  position: absolute;
  pointer-events: none;
}
.split-gutter {
  background: var(--ll-gutter);
}
.cab-panel.split {
  box-shadow:
    0 0 0 var(--ll-gutter-half) var(--ll-gutter),
    inset 0 0 0 2px var(--ll-monitor-edge),
    inset 0 0 70px var(--ll-vignette);
}
.gauge {
  position: absolute;
  top: 64px;
  bottom: 96px;
  right: 14px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  color: var(--ll-white);
  font-size: 13px;
  text-shadow: 0 1px 2px var(--ll-ink);
}
.gauge-bar {
  position: relative;
  flex: 1;
  width: 10px;
  border-radius: 999px;
  background: var(--ll-al-track);
  box-shadow: 0 0 0 2px var(--ll-white);
}
.gauge-lvl {
  position: absolute;
  left: -5px;
  right: -5px;
  height: 4px;
  margin-bottom: -2px;
  border-radius: 2px;
  background: var(--ll-white);
  box-shadow: 0 0 0 1.5px var(--ll-ink);
}
.aligner {
  position: absolute;
  left: 50%;
  bottom: 18px;
  transform: translateX(-50%);
  width: min(224px, 80%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  color: var(--ll-white);
}
/* Landscape split: above a bottom-row control (the trolley slider of a left-handed layout, the Lock button). */
.cab-panel.split.l .aligner {
  bottom: 96px;
}
.cab-panel.split.p .aligner {
  bottom: auto;
  top: 40px;
}
.al-msg {
  background: var(--ll-pill-dark);
  border-radius: 999px;
  padding: 3px 12px;
  font-weight: 700;
  font-size: 14px;
  white-space: nowrap;
}
.al-msg.go {
  background: var(--ll-go);
}
.al-msg.warn {
  background: var(--ll-hot);
}
.al-bar {
  position: relative;
  width: 100%;
  height: 20px;
  border-radius: 999px;
  background: var(--ll-al-track);
  box-shadow: 0 0 0 2px var(--ll-white);
}
.al-bar::after {
  content: '';
  position: absolute;
  left: 50%;
  top: -4px;
  bottom: -4px;
  width: 2px;
  margin-left: -1px;
  background: var(--ll-white);
  border-radius: 1px;
}
.al-bar i {
  position: absolute;
  font-style: normal;
}
.al-seat,
.al-pf {
  top: 3px;
  bottom: 3px;
  left: 50%;
  transform: translateX(-50%);
  border-radius: 5px;
}
.al-seat {
  background: var(--ll-al-seat);
}
.al-pf {
  background: var(--ll-al-perfect);
}
.al-load {
  top: -12px;
  width: 0;
  height: 0;
  border-left: 9px solid transparent;
  border-right: 9px solid transparent;
  border-top: 12px solid var(--ll-white);
  transform: translateX(-50%);
  filter: drop-shadow(0 1px 0 var(--ll-ink));
}
.al-set {
  top: 50%;
  width: 12px;
  height: 12px;
  border: 3px solid var(--ll-white);
  transform: translate(-50%, -50%) rotate(45deg);
  border-radius: 2px;
}
.al-key {
  display: flex;
  gap: 12px;
  font-size: 11px;
  font-weight: 600;
  text-shadow: 0 1px 2px var(--ll-ink);
}
.nudge {
  position: absolute;
  transform: translate(-50%, -50%);
  display: flex;
  gap: 1px;
  font-size: 24px;
  font-weight: 700;
  color: var(--ll-white);
  -webkit-text-stroke: 2px var(--ll-ink);
  paint-order: stroke fill;
  pointer-events: none;
}
.nudge i {
  font-style: normal;
  animation: ll-nudge 0.9s ease-in-out infinite;
}
.nudge i:nth-child(2) {
  animation-delay: 0.15s;
}
.nudge.l i:nth-child(3),
.nudge.r i:nth-child(1) {
  animation-delay: 0.3s;
}
@keyframes ll-nudge {
  0%,
  100% {
    opacity: 0.25;
  }
  40% {
    opacity: 1;
  }
}
.edge {
  position: absolute;
  display: flex;
  align-items: center;
  gap: 4px;
  transform: translate(-50%, -50%);
  background: var(--ll-white);
  color: var(--ll-ink);
  border: 2px solid var(--ll-ink);
  border-radius: 999px;
  padding: 2px 10px 2px 6px;
  font-size: 13px;
  font-weight: 700;
  white-space: nowrap;
  pointer-events: none;
}
.edge .ar {
  display: inline-block;
  width: 18px;
  text-align: center;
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
.demo-chip {
  white-space: nowrap;
}
/* Single views: the cab panel is the whole canvas, so the demo chip sits low, clear of the timer column. */
.cab-panel:not(.split) .demo-chip {
  top: auto;
  bottom: 110px;
}
.cab-chip {
  top: 10px;
  left: 50%;
  transform: translateX(-50%);
  white-space: nowrap;
}
/* Landscape split: the cab view is the right-hand pane under the top-right buttons, so the chip sits below them. */
.cab-panel.split.l .cab-chip {
  top: 60px;
}
.view-btn {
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
  top: max(12px, env(safe-area-inset-top));
  left: max(16px, env(safe-area-inset-left));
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
  left: var(--ll-side-cx, 50%);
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
.target .good {
  color: var(--ll-go);
  font-weight: 800;
}
.target .bad {
  color: var(--ll-hot);
  font-weight: 800;
}
.streak {
  font-weight: 800;
  font-size: 15px;
  color: var(--ll-badge);
  -webkit-text-stroke: 3px var(--ll-ink);
  paint-order: stroke fill;
}
.top-left {
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
}
.top-left .pill {
  display: flex;
  align-items: center;
  gap: 8px;
}
.coins {
  font-variant-numeric: tabular-nums;
}
.coin {
  display: inline-block;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--ll-coin);
  border: 2px solid var(--ll-coin-edge);
}
/* Settings, and room for more secondary actions (the expert demo, LL8). */
.extra-row {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  justify-content: center;
  margin-top: 10px;
}
.objective {
  font-size: 15px;
}
.hint {
  position: absolute;
  top: 42%;
  left: var(--ll-side-cx, 50%);
  transform: translate(-50%, -50%);
  max-width: 80%;
  text-align: center;
}
.hot-tag {
  position: absolute;
  transform: translate(-50%, -100%);
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--ll-hot);
  color: var(--ll-white);
  font-size: 13px;
  font-weight: 700;
  white-space: nowrap;
  pointer-events: none;
}
.hot-tag.low {
  animation: ll-blink 0.5s steps(2) infinite;
}
@keyframes ll-blink {
  50% {
    opacity: 0.35;
  }
}
@media (prefers-reduced-motion: reduce) {
  .hot-tag.low,
  .nudge i {
    animation: none;
  }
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
  left: var(--ll-side-cx, 50%);
  transform: translateX(-50%);
}
.swing-hint {
  position: absolute;
  top: 30%;
  left: var(--ll-side-cx, 50%);
  transform: translateX(-50%);
}
.auto {
  position: absolute;
  top: 46%;
  left: var(--ll-side-cx, 50%);
  transform: translateX(-50%);
  font-size: 13px;
}
.top-right {
  position: absolute;
  top: max(12px, env(safe-area-inset-top));
  right: max(16px, env(safe-area-inset-right));
  display: flex;
  gap: 8px;
  pointer-events: auto;
}
/* Phone portrait: the level name and the word View drop out and the timer column moves under the top row, so the
 * level pill, timer and buttons never overlap. */
@media (max-width: 520px) {
  .lvl-name,
  .view-word {
    display: none;
  }
  .top-left {
    flex-direction: row;
  }
  .top-centre {
    top: 58px;
    width: calc(100% - 32px);
  }
  .objective {
    text-align: center;
  }
}
.icon-btn {
  border: 0;
  background: var(--ll-pill);
  color: var(--ll-ink);
  border-radius: 999px;
  min-width: 40px;
  height: 40px;
  padding: 0 12px;
  font-weight: 700;
  box-shadow: 0 2px 8px var(--ll-shadow);
  cursor: pointer;
}
.buttons {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
}
.again.secondary {
  background: var(--ll-pill-dark);
}
.lock-btn {
  position: absolute;
  bottom: max(24px, env(safe-area-inset-bottom));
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
