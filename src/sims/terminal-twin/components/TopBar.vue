<script setup lang="ts">
import TtIcon from './ui/TtIcon.vue'
import { computed, ref } from 'vue'
import { useTwinStore } from '../store/twinStore'
import { QUICK_SPEEDS, SPEEDS } from '../modules/twinController'
import { fromLocalInputValue, simDate, toLocalInputValue } from '../modules/time'
import { t, type MessageKey } from '../i18n/messages'
import { runToEventsOf, type RunToEvent } from '../modules/runToEvents'
import { ROB_DISPLAY_MODES } from '../modules/colourBy'
import PerfPanel from './PerfPanel.vue'
import { useHudMenu } from '../composables/useHudMenu'
import { useHudStore } from '../store/hudStore'
import { useInfoStore } from '../store/infoStore'
import { useThemeStore } from '../store/themeStore'
import LocaleDateTimeInput from './LocaleDateTimeInput.vue'

withDefaults(defineProps<{ showGraphics?: boolean }>(), { showGraphics: true })

const store = useTwinStore()
const info = useInfoStore()
const hud = useHudStore()
const themes = useThemeStore()
const speedRoot = ref<HTMLElement | null>(null)
const { open: speedsOpen, toggle: toggleSpeeds } = useHudMenu('speeds', speedRoot)
const displayRoot = ref<HTMLElement | null>(null)
const { open: displayOpen, toggle: toggleDisplay } = useHudMenu('display', displayRoot)

/** The quick speeds, plus the current one when it was picked from the menu. */
const shownSpeeds = computed(() => SPEEDS.filter((s) => QUICK_SPEEDS.includes(s) || s === store.speed))

function pickSpeed(speed: (typeof SPEEDS)[number]): void {
  store.setSpeed(speed)
  hud.closeMenu()
}

const clock = computed(() => store.fmt.clock(store.choice.startDateTime, store.displayTime))

const ended = computed(() => store.runEnded)

/** Shown while the engine holds playback more than 10 % below the chosen speed (#251). */
const showAchieved = computed(() => !store.paused && !store.busy && !ended.value && store.achievedSpeed < store.speed * 0.9)

/** Status pill state (also its CSS class). */
const status = computed<'running' | 'failed' | 'complete' | 'paused' | 'live'>(() => {
  if (store.busy) return 'running'
  if (store.info?.status === 'failed') return 'failed'
  if (ended.value) return 'complete'
  return store.paused ? 'paused' : 'live'
})

/** The popup's open state is in the store (#169: the shared Esc handling closes it). */
const runToOpen = computed(() => store.runToOpen)
const runToValue = ref('')
const runToError = ref<string | null>(null)

function openRunTo(): void {
  store.setRunToOpen(!runToOpen.value)
  runToError.value = null
  if (runToOpen.value) {
    runToValue.value = toLocalInputValue(simDate(store.choice.startDateTime, store.displayTime + 600), true)
  }
}

async function submitRunToDeparture(): Promise<void> {
  store.setRunToOpen(false)
  await store.runToNextDeparture().catch(() => {})
}

/** The events this scenario can have. */
const runToEvents = computed(() => (store.config ? runToEventsOf(store.config) : []))

async function submitRunToEvent(event: RunToEvent): Promise<void> {
  store.setRunToOpen(false)
  await store.runToNextEvent(event).catch(() => {})
}

async function submitRunTo(): Promise<void> {
  const target = fromLocalInputValue(runToValue.value)
  if (!target) {
    runToError.value = t('topbar.runToMissing')
    return
  }
  const simT = (target.getTime() - new Date(store.choice.startDateTime).getTime()) / 1000
  if (simT <= store.displayTime) {
    runToError.value = t('topbar.runToPast')
    return
  }
  store.setRunToOpen(false)
  await store.runTo(simT).catch(() => {})
}
</script>

<template>
  <header
    class="tt-topbar"
    data-testid="tt-topbar"
  >
    <div
      class="tt-topbar-main"
      data-hud-region="topBar"
    >
      <div
        class="clock"
        data-testid="tt-clock"
        :title="t('topbar.elapsed', { elapsed: clock.elapsed })"
      >
        <span class="clock-when"><span class="clock-day">{{ clock.day }}</span> <span class="clock-date">{{ clock.date }}</span></span>
        <span class="clock-time">{{ clock.time }}</span>
        <span class="clock-elapsed">{{ clock.elapsed }}</span>
      </div>

      <div
        ref="speedRoot"
        class="speed-control"
        data-tt-popup
      >
        <div
          class="speeds"
          role="group"
          :aria-label="t('topbar.speedGroup')"
        >
          <button
            class="speed-btn"
            :class="{ active: store.paused }"
            :aria-pressed="store.paused"
            :disabled="ended"
            :title="ended ? t('topbar.endedHint') : store.paused ? t('topbar.resume') : t('topbar.pause')"
            :aria-label="store.paused ? t('topbar.resume') : t('topbar.pause')"
            @click="store.togglePause()"
          >
            <TtIcon :name="store.paused ? 'play' : 'pause'" />
          </button>
          <button
            v-for="s in shownSpeeds"
            :key="s"
            class="speed-btn"
            :class="{ active: !store.paused && store.speed === s }"
            :aria-pressed="!store.paused && store.speed === s"
            :data-speed="s"
            :disabled="ended"
            @click="store.setSpeed(s)"
          >
            {{ t('topbar.speed', { speed: s }) }}
          </button>
          <button
            type="button"
            class="speed-btn"
            :class="{ open: speedsOpen }"
            :aria-expanded="speedsOpen"
            aria-haspopup="true"
            :aria-label="t('topbar.moreSpeeds')"
            :title="t('topbar.moreSpeeds')"
            :disabled="ended"
            data-testid="tt-speed-menu"
            @click="toggleSpeeds()"
          >
            <TtIcon name="down" />
          </button>
        </div>
        <div
          v-if="speedsOpen"
          class="speed-pop"
          role="group"
          :aria-label="t('topbar.moreSpeeds')"
          data-testid="tt-speed-menu-panel"
        >
          <button
            v-for="s in SPEEDS"
            :key="s"
            type="button"
            class="speed-btn"
            :class="{ active: !store.paused && store.speed === s }"
            :aria-pressed="!store.paused && store.speed === s"
            @click="pickSpeed(s)"
          >
            {{ t('topbar.speed', { speed: s }) }}
          </button>
        </div>
      </div>
      <span
        v-if="showAchieved"
        class="achieved"
        data-testid="tt-achieved-speed"
        :title="t('topbar.achievedHint')"
      >{{ t('topbar.achieved', { speed: Math.round(store.achievedSpeed) }) }}</span>

      <div
        v-show="!hud.collapsed.topBar"
        class="actions"
      >
        <span
          class="status"
          :class="status"
          data-testid="tt-status"
        >{{ t(`status.${status}`) }}</span>
        <button
          class="action-btn icon-btn"
          data-testid="tt-topbar-step"
          :disabled="store.busy || ended"
          :title="t('debug.stepHint')"
          @click="store.step().catch(() => {})"
        >
          <TtIcon name="step" /><span class="action-text">{{ t('debug.step') }}</span>
        </button>
        <div
          class="run-to"
          data-tt-popup
        >
          <button
            class="action-btn icon-btn"
            :disabled="store.busy || ended"
            :title="ended ? t('topbar.endedHint') : t('topbar.runTo')"
            @click="openRunTo"
          >
            <TtIcon name="skip" /><span class="action-text">{{ t('topbar.runTo') }}</span>
          </button>
          <form
            v-if="runToOpen"
            class="run-to-pop"
            @submit.prevent="submitRunTo"
          >
            <label>
              <span>{{ t('topbar.runToTarget') }}</span>
              <LocaleDateTimeInput
                v-model="runToValue"
                seconds
                required
                test-id="tt-run-to-input"
              />
            </label>
            <button
              type="button"
              class="action-btn"
              data-testid="tt-run-to-departure"
              @click="submitRunToDeparture"
            >
              {{ t('topbar.runToDeparture') }}
            </button>
            <button
              v-for="e in runToEvents"
              :key="e"
              type="button"
              class="action-btn"
              :title="t('runTo.hint')"
              :data-testid="`tt-run-to-${e}`"
              @click="submitRunToEvent(e)"
            >
              {{ t(`runTo.event.${e}`) }}
            </button>
            <p
              v-if="runToError"
              class="error"
            >
              {{ runToError }}
            </p>
            <div class="pop-actions">
              <button
                type="button"
                class="action-btn"
                @click="store.setRunToOpen(false)"
              >
                {{ t('setup.cancel') }}
              </button>
              <button
                type="submit"
                class="action-btn primary"
              >
                {{ t('topbar.run') }}
              </button>
            </div>
          </form>
        </div>
        <button
          class="action-btn icon-btn"
          :disabled="store.busy"
          :title="`${t('topbar.reset')}: ${t('topbar.resetHint')}`"
          @click="store.reset()"
        >
          <TtIcon name="reset" /><span class="action-text">{{ t('topbar.reset') }}</span>
        </button>
        <button
          class="action-btn icon-btn"
          :disabled="store.busy"
          :title="t('topbar.newScenario')"
          @click="store.newScenario()"
        >
          <TtIcon name="plus" /><span class="action-text">{{ t('topbar.newScenario') }}</span>
        </button>
        <button
          class="action-btn icon-btn"
          data-testid="tt-saves-button"
          :disabled="store.busy"
          :title="t('topbar.savesHint')"
          @click="store.openSaves()"
        >
          <TtIcon name="save" /><span class="action-text">{{ t('topbar.saves') }}</span>
        </button>
        <button
          class="action-btn"
          :class="{ active: info.page !== null }"
          :aria-pressed="info.page !== null"
          :title="t('topbar.dashboardHint')"
          data-testid="tt-dashboard-button"
          @click="info.toggle()"
        >
          <TtIcon name="chart" /> {{ t('topbar.dashboard') }}
        </button>
        <div
          ref="displayRoot"
          class="display-menu"
          data-tt-popup
        >
          <button
            type="button"
            class="action-btn"
            :class="{ open: displayOpen }"
            :aria-expanded="displayOpen"
            aria-haspopup="true"
            :title="t('topbar.displayHint')"
            data-testid="tt-display-menu"
            @click="toggleDisplay()"
          >
            <TtIcon name="sliders" /> {{ t('topbar.display') }}
          </button>
          <div
            v-if="displayOpen"
            class="settings"
            role="group"
            :aria-label="t('topbar.settings')"
            data-hud-region="settings"
            data-testid="tt-settings"
          >
            <div
              class="rob-display"
              role="group"
              :aria-label="t('topbar.rob')"
              :title="t('topbar.robHint')"
              data-testid="tt-rob-display"
              :data-mode="store.robDisplay"
            >
              <span class="rob-label">{{ t('topbar.rob') }}</span>
              <button
                v-for="m in ROB_DISPLAY_MODES"
                :key="m"
                type="button"
                class="action-btn rob-btn"
                :class="{ active: store.robDisplay === m }"
                :aria-pressed="store.robDisplay === m"
                :data-testid="`tt-rob-${m}`"
                @click="store.setRobDisplay(m)"
              >
                {{ t(`topbar.rob.${m}` as MessageKey) }}
              </button>
            </div>
            <button
              class="action-btn"
              :class="{ active: store.lockDaylight }"
              :aria-pressed="store.lockDaylight"
              :title="t('topbar.daylightHint')"
              data-testid="tt-daylight-toggle"
              @click="store.toggleLockDaylight()"
            >
              <TtIcon name="sun" /> {{ t('topbar.daylight') }}
            </button>
            <button
              class="action-btn help-btn theme-btn"
              type="button"
              :title="themes.theme === 'dark' ? t('theme.toLight') : t('theme.toDark')"
              :aria-label="themes.theme === 'dark' ? t('theme.toLight') : t('theme.toDark')"
              :data-theme="themes.theme"
              data-testid="tt-theme-toggle"
              @click="themes.toggle()"
            >
              <TtIcon :name="themes.theme === 'dark' ? 'moon' : 'sun'" />
            </button>
            <PerfPanel v-if="showGraphics" />
          </div>
        </div>
        <button
          class="action-btn icon-btn"
          :title="t('guide.openHint')"
          data-testid="tt-guide-button"
          @click="store.setGuideOpen(true)"
        >
          <TtIcon name="book" /><span class="action-text">{{ t('guide.open') }}</span>
        </button>
        <button
          class="action-btn help-btn"
          :title="t('topbar.shortcuts')"
          :aria-label="t('topbar.shortcuts')"
          data-testid="tt-help-button"
          @click="store.setHelpOpen(!store.helpOpen)"
        >
          <TtIcon name="help" />
        </button>
      </div>
    </div>
    <button
      type="button"
      class="hud-pill topbar-toggle"
      data-testid="tt-topbar-toggle"
      :data-collapsed="hud.collapsed.topBar"
      :title="hud.collapsed.topBar ? t('hud.expandTopBar') : t('hud.collapseTopBar')"
      :aria-label="hud.collapsed.topBar ? t('hud.expandTopBar') : t('hud.collapseTopBar')"
      :aria-expanded="!hud.collapsed.topBar"
      @click="hud.toggle('topBar')"
    >
      <TtIcon :name="hud.collapsed.topBar ? 'down' : 'up'" />
    </button>
  </header>
</template>

<style scoped>
.tt-topbar {
  /* Above the scene below it (HUD panels are z 4-8, modals 40+): the Run to… popup hangs out of the bar over the 3D view. */
  position: relative;
  z-index: 10;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.4rem;
  min-height: 2.9rem;
  /* The page's Menu button sits at the left end of this row, the FPS chip and the sound control at the right (skin.css). */
  padding: 0.35rem 11.5rem 0.35rem 6.2rem;
  background: var(--tt-panel-strong);
  border-bottom: 1px solid var(--tt-border);
  font-family: var(--tt-font);
  color: var(--tt-text);
}

.tt-topbar-main {
  display: flex;
  align-items: center;
  gap: 0.35rem 0.8rem;
  flex: 1 1 0;
  flex-wrap: wrap;
  min-width: 0;
}

/* The clock: the time large, the date and the elapsed run time stacked beside it (the markup reads day, date, time). */
.clock {
  display: grid;
  grid-template-columns: auto 1fr;
  grid-template-areas:
    'time when'
    'time elapsed';
  align-items: center;
  column-gap: 0.5rem;
  row-gap: 0.1rem;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.clock-time {
  grid-area: time;
  font-family: var(--tt-font-mono);
  font-size: 1.2rem;
  font-weight: 600;
  letter-spacing: -0.02em;
  line-height: 1;
}

.clock-when {
  grid-area: when;
  align-self: end;
  font-size: 0.74rem;
  font-weight: 600;
  line-height: 1.1;
}

.clock-day {
  color: var(--tt-accent);
}

.clock-date {
  color: var(--tt-text-muted);
}

.clock-elapsed {
  grid-area: elapsed;
  align-self: start;
  line-height: 1.1;
  color: var(--tt-text-faint);
  font-family: var(--tt-font-mono);
  font-size: var(--tt-text-xs);
}

/* Transport: pause and the speeds as one segmented control; the menu below it lists every speed. */
.speed-control {
  position: relative;
  min-width: 0;
}

.speed-pop {
  position: absolute;
  top: calc(100% + 0.5rem);
  left: 0;
  z-index: 20;
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 2px;
  padding: 0.4rem;
  background: var(--tt-surface-raised);
  border: 1px solid var(--tt-border-strong);
  border-radius: var(--tt-radius);
  box-shadow: var(--tt-shadow-lg);
}

.speed-pop .speed-btn {
  min-width: 3.4rem;
}

.speeds {
  display: flex;
  padding: 2px;
  background: var(--tt-surface-sunken);
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-sm);
}

.speed-btn {
  min-width: 1.6rem;
  height: 1.7rem;
  padding: 0 0.32rem;
  background: transparent;
  border: none;
  border-radius: 5px;
  color: var(--tt-text-muted);
  font-family: var(--tt-font-mono);
  font-size: 0.72rem;
  font-variant-numeric: tabular-nums;
  transition:
    background 0.12s var(--tt-ease),
    color 0.12s var(--tt-ease);
}

.speed-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.speed-btn:hover:not(:disabled) {
  background: var(--tt-control-hover);
  color: var(--tt-text);
}

.speed-btn.active {
  background: var(--tt-accent);
  color: var(--tt-on-accent);
  font-weight: 700;
}

.achieved {
  color: var(--tt-warn, var(--tt-text-muted));
  font-family: var(--tt-font-mono);
  font-size: 0.78rem;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.actions {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  margin-left: auto;
}

.action-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  height: 2rem;
  padding: 0 0.7rem;
  background: var(--tt-control);
  border: 1px solid var(--tt-hairline);
  border-radius: var(--tt-radius-sm);
  color: var(--tt-text);
  font-size: var(--tt-text-sm);
  font-weight: 500;
  white-space: nowrap;
  transition:
    background 0.12s var(--tt-ease),
    border-color 0.12s var(--tt-ease);
}

.action-btn.open {
  border-color: var(--tt-accent-line);
  background: var(--tt-accent-soft);
}

/* Secondary actions: the icon alone, the name in the tooltip and for screen readers. */
.icon-btn {
  width: 2rem;
  padding: 0;
  gap: 0;
  border-color: transparent;
  background: transparent;
}

.action-text {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.action-btn .tt-icon {
  color: var(--tt-text-muted);
}

.action-btn:hover:not(:disabled) {
  background: var(--tt-control-hover);
  border-color: var(--tt-border-strong);
}

.action-btn:disabled {
  opacity: 0.45;
  cursor: default;
}

.action-btn.primary {
  background: var(--tt-accent);
  border-color: var(--tt-accent);
  color: var(--tt-on-accent);
  font-weight: 650;
}

.action-btn.primary:hover:not(:disabled) {
  background: var(--tt-accent-hover);
  border-color: var(--tt-accent-hover);
}

/* State by shape as well as colour: an active toggle carries a check mark. */
.action-btn.active::before,
.status::before {
  content: '';
  display: inline-block;
  flex: none;
  width: 0.9em;
  height: 0.9em;
  background: currentColor;
  -webkit-mask: var(--tt-mark) center / contain no-repeat;
  mask: var(--tt-mark) center / contain no-repeat;
}

.action-btn.active::before {
  --tt-mark: var(--tt-glyph-check);
  color: var(--tt-accent);
}

.action-btn.active {
  background: var(--tt-accent-soft);
  border-color: var(--tt-accent-line);
}

.action-btn.active .tt-icon {
  display: none;
}

.help-btn {
  width: 2rem;
  padding: 0;
}

.status {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.35rem;
  min-width: 4.8rem;
  height: 2rem;
  padding: 0 0.7rem;
  border: 1px solid var(--tt-hairline);
  border-radius: 999px;
  font-size: var(--tt-text-xs);
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--tt-text-muted);
}

.status.running::before {
  --tt-mark: var(--tt-glyph-dot);
  color: var(--tt-accent);
}

.status.live {
  border-color: var(--tt-success-border);
  background: var(--tt-success-bg);
  color: var(--tt-success);
}

.status.live::before {
  --tt-mark: var(--tt-glyph-dot);
}

.status.paused {
  border-color: var(--tt-warn-border);
  background: var(--tt-warn-bg);
  color: var(--tt-warn);
}

.status.paused::before {
  --tt-mark: var(--tt-glyph-pause);
}

.status.complete::before {
  --tt-mark: var(--tt-glyph-check);
  color: var(--tt-success);
}

.status.failed {
  border-color: var(--tt-danger-border);
  background: var(--tt-danger-bg);
  color: var(--tt-danger);
}

.status.failed::before {
  --tt-mark: var(--tt-glyph-close);
}

/* Display menu: ROB display, daylight, theme and quality, hanging from the right end of the bar. */
.settings {
  position: absolute;
  top: calc(100% + 0.4rem);
  right: 0.7rem;
  z-index: 20;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem;
  width: max-content;
  max-width: min(27rem, calc(100vw - 1.4rem));
  padding: 0.7rem;
  background: var(--tt-surface-raised);
  border: 1px solid var(--tt-border-strong);
  border-radius: var(--tt-radius);
  box-shadow: var(--tt-shadow-lg);
}

.rob-display {
  display: inline-flex;
  align-items: center;
  gap: 1px;
  padding: 2px;
  background: var(--tt-surface-sunken);
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-sm);
}

.rob-label {
  padding: 0 0.45rem 0 0.4rem;
  color: var(--tt-text-faint);
  font-size: var(--tt-text-xs);
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.rob-btn {
  height: 1.7rem;
  padding: 0 0.55rem;
  background: transparent;
  border-color: transparent;
  border-radius: 5px;
  color: var(--tt-text-muted);
  font-size: 0.76rem;
}

.rob-btn.active {
  background: var(--tt-accent-soft);
  border-color: var(--tt-accent-line);
  color: var(--tt-text);
}

/* On a wide window the bar is one row, so hiding its actions (H) gains nothing worth a button: only the way back shows. */
.topbar-toggle {
  flex: none;
}

.topbar-toggle[data-collapsed='false'] {
  display: none;
}

.run-to {
  position: relative;
}

.run-to-pop {
  position: absolute;
  top: calc(100% + 0.5rem);
  left: 0;
  z-index: 20;
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
  min-width: 17rem;
  padding: 0.9rem;
  background: var(--tt-surface-raised);
  border: 1px solid var(--tt-border-strong);
  border-radius: var(--tt-radius);
  box-shadow: var(--tt-shadow-lg);
}

.run-to-pop label {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  font-size: var(--tt-text-sm);
  font-weight: 500;
  color: var(--tt-text-muted);
}

.pop-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.4rem;
}

.error {
  color: var(--tt-danger);
  font-size: var(--tt-text-sm);
}

/* A laptop-width window: the date and elapsed time give way first, then the bar wraps. */
@media (max-width: 1240px) {
  .clock-when,
  .clock-elapsed {
    display: none;
  }
}

/* Phones and narrow windows: everything wraps inside the screen width (an over-wide bar stretched the whole view,
   and the 3D canvas with it, past the right edge of the screen). */
@media (max-width: 720px) {
  .tt-topbar {
    flex-wrap: wrap;
    padding: 0.4rem 3rem 0.4rem 0.5rem;
  }

  .tt-topbar-main {
    flex-basis: 100%;
  }

  .topbar-toggle[data-collapsed] {
    display: inline-flex;
    position: absolute;
    top: 0.4rem;
    right: 0.5rem;
  }

  .clock {
    min-width: 0;
  }

  .clock-time {
    font-size: 1.2rem;
  }

  .speeds {
    max-width: 100%;
    overflow-x: auto;
  }

  .speed-btn {
    flex: none;
  }

  .actions {
    flex-wrap: wrap;
    margin-left: 0;
  }

}

/* A finger needs more room than a pointer. */
@media (pointer: coarse) {
  .speed-btn {
    min-width: 2.3rem;
    height: 2.5rem;
  }

  .action-btn,
  .topbar-toggle {
    min-width: 2.5rem;
    height: 2.5rem;
  }
}
</style>
