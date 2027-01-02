<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref } from 'vue'
import AdvancedSounds from './components/AdvancedSounds.vue'
import FpsChip from './components/FpsChip.vue'
import FinalReport from './components/FinalReport.vue'
import KpiStrip from './components/KpiStrip.vue'
import BayViewer from './components/BayViewer.vue'
import GatehousePanel from './components/GatehousePanel.vue'
import InfoWindow from './components/info/InfoWindow.vue'
import DepartureBanner from './components/DepartureBanner.vue'
import EventFeedPanel from './components/debug/EventFeedPanel.vue'
import InspectorPanel from './components/debug/InspectorPanel.vue'
import PerfReadout from './components/PerfReadout.vue'
import OverlayToggles from './components/OverlayToggles.vue'
import TapLabel from './components/TapLabel.vue'
import TopBar from './components/TopBar.vue'
import SetupDialog from './components/modals/SetupDialog.vue'
import LogCompareDialog from './components/modals/LogCompareDialog.vue'
import StudyDialog from './components/modals/StudyDialog.vue'
import SavesDialog from './components/modals/SavesDialog.vue'
import ShortcutHelp from './components/modals/ShortcutHelp.vue'
import ChallengeDialog from './components/modals/ChallengeDialog.vue'
import CompareDialog from './components/modals/CompareDialog.vue'
import GuideDialog from './components/modals/GuideDialog.vue'
import { useTwinScene } from './composables/useTwinScene'
import { useTwinShortcuts } from './composables/useTwinShortcuts'
import { useChallengeStore } from './store/challengeStore'
import { useCompareStore } from './store/compareStore'
import { useInfoStore } from './store/infoStore'
import { useLogCompareStore } from './store/logCompareStore'
import { useStudyStore } from './store/studyStore'
import { useTwinStore } from './store/twinStore'
import { applyTheme, useThemeStore } from './store/themeStore'
import { describeEndReason } from './modules/endReason'
import { t } from './i18n/messages'
import type { LeaveGuard } from '@/types/sim'
import { quayNote } from './modules/microcopy'

const store = useTwinStore()
const info = useInfoStore()
const compare = useCompareStore()
const challenge = useChallengeStore()
const logCompare = useLogCompareStore()
const study = useStudyStore()
const soundPanel = ref<InstanceType<typeof AdvancedSounds>>()
/** Leaving disposes the run: SimPage asks first, with the run paused. A run that has ended has nothing left to interrupt. */
const leaveGuard: LeaveGuard = {
  inProgress: () => store.hasScenario && !store.runEnded,
  hold: () => {
    if (store.paused) return () => {}
    store.pause()
    return () => {
      if (store.paused) store.togglePause()
    }
  },
  warning: t('twin.leaveWarning'),
}
defineExpose({
  leaveGuard,
  advancedAudio: computed(() => soundPanel.value && { label: t('sounds.title'), open: soundPanel.value.open }),
})
// Light or dark skin: on <html> while the sim is mounted (the FPS chip and the volume popover sit outside this root).
const themes = useThemeStore()
applyTheme(themes.theme)
// The dev API (`window.__tt`) and the asset viewer ship in the dev server and the smoke build (`vite build --mode smoke`,
// what CI's smoke tests run against), and are stripped from production builds (the expression folds to false there).
const devApiEnabled = import.meta.env.DEV || import.meta.env.MODE === 'smoke'
// Dev-only asset viewer: /sim/terminal-twin?viewer=<asset>|yard.
const assetViewer = devApiEnabled ? new URLSearchParams(window.location.search).get('viewer') : null
const AssetViewer = devApiEnabled ? defineAsyncComponent(() => import('./dev/AssetViewer.vue')) : null
const sceneHost = ref<HTMLElement | null>(null)
const { webglFailed } = useTwinScene(sceneHost)
useTwinShortcuts()

let uninstallDevApi: (() => void) | null = null
let unmounted = false

/** SimPage's top-right slot (beside the shared audio control) takes the FPS chip. */
const hasHeaderSlot = !!document.getElementById('sim-header-slot')

const ended = computed(() => store.runEnded)

/** Friendly note while the quay is empty (re-evaluated every 30 sim seconds, not every frame). */
const quietNote = computed(() => {
  const model = store.controller()?.model
  if (!store.hasScenario || !model || store.runEnded) return null
  const note = quayNote(model, Math.floor(store.displayTime / 30) * 30)
  if (!note) return null
  const time = note.etaS === undefined ? '' : store.fmt.clock(store.choice.startDateTime, note.etaS).time
  return t(note.key, { time })
})

onMounted(async () => {
  store.enterSim()
  if (devApiEnabled) {
    const { installDevApi } = await import('./dev/devApi')
    if (!unmounted) uninstallDevApi = installDevApi(store)
  }
})

onBeforeUnmount(() => {
  unmounted = true
  applyTheme(null)
  uninstallDevApi?.()
  store.leaveSim()
  store.dispose()
  compare.dispose()
  challenge.open = false
  logCompare.close()
  study.close()
})
</script>

<template>
  <component
    :is="AssetViewer"
    v-if="AssetViewer && assetViewer"
    :initial="assetViewer"
  />
  <div
    v-else
    class="terminal-twin"
  >
    <Teleport
      v-if="hasHeaderSlot && !webglFailed"
      to="#sim-header-slot"
    >
      <FpsChip />
    </Teleport>
    <AdvancedSounds ref="soundPanel" />
    <TopBar
      v-if="store.hasScenario"
      :show-graphics="!webglFailed"
    />
    <div
      ref="sceneHost"
      class="scene"
      data-testid="tt-scene"
    >
      <KpiStrip v-if="store.hasScenario" />
      <PerfReadout v-if="store.hasScenario && !webglFailed" />
      <DepartureBanner v-if="store.hasScenario" />
      <p
        v-if="quietNote"
        class="quiet-note"
        data-testid="tt-quiet-note"
      >
        {{ quietNote }}
      </p>
      <FinalReport v-if="store.hasScenario && store.phase === 'running' && !info.page" />
      <OverlayToggles v-if="store.hasScenario && !webglFailed" />
      <TapLabel v-if="store.hasScenario" />
      <EventFeedPanel v-if="store.hasScenario" />
      <InspectorPanel v-if="store.hasScenario" />
      <BayViewer v-if="store.hasScenario && store.bayViewerVesselId" />
      <GatehousePanel v-if="store.hasScenario && store.gatehouseOpen" />
      <div
        v-if="webglFailed"
        class="notice"
      >
        {{ t('twin.webglUnavailable') }}
      </div>
      <div
        v-if="store.busy"
        class="notice busy"
        role="status"
      >
        {{ t('twin.runningFlatOut') }}
      </div>
      <div
        v-else-if="ended && store.info"
        class="banner"
        :class="{ 'banner-complete': store.info.status === 'ended' }"
        role="status"
      >
        <template v-if="store.info.status === 'ended'">
          {{ t('twin.scenarioComplete', { reason: describeEndReason(store.info.endReason, store.fmt), moves: store.fmt.number(store.info.movesCompleted, 0) }) }}
        </template>
        <template v-else>
          {{ t('twin.runStopped', { error: store.info.firstError ?? '' }) }}
        </template>
      </div>
      <div
        v-if="store.toast"
        :key="store.toast.id"
        class="toast"
        role="status"
        data-testid="tt-toast"
      >
        {{ store.toast.text }}
      </div>
      <InfoWindow v-if="store.hasScenario && info.page" />
    </div>
    <ShortcutHelp v-if="store.helpOpen && store.phase === 'running'" />
    <SavesDialog v-if="store.savesOpen && (store.phase === 'running' || !store.hasScenario)" />
    <SetupDialog v-if="store.phase === 'setup'" />
    <CompareDialog v-if="compare.open && store.phase === 'setup'" />
    <ChallengeDialog v-if="challenge.open && store.phase === 'setup'" />
    <LogCompareDialog v-if="logCompare.open" />
    <StudyDialog v-if="study.subject" />
    <GuideDialog v-if="store.guideOpen" />
  </div>
</template>

<!-- The skin tokens (unscoped: the FPS chip is teleported out of this component). -->
<style src="./skin.css"></style>

<style scoped>
.terminal-twin {
  position: relative;
  flex: 1;
  /* never wider than the screen: an over-wide child would stretch the 3D canvas past the right edge */
  min-width: 0;
  max-width: 100vw;
  display: flex;
  flex-direction: column;
  min-height: 0;
  font-family: var(--tt-font);
  background: var(--tt-bg);
}

.scene {
  position: relative;
  /* 0px basis (not 0%): the side panels' content must never grow the scene past the viewport. */
  flex: 1 1 0px;
  min-height: 0;
  overflow: hidden;
  /* HUD regions: left panel | KPI strip over the free scene over the overlay bar | right panel. The KPI strip gets
     the width left between the side panels, so it can never sit underneath them. */
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  grid-template-rows: auto minmax(0, 1fr) auto;
}

.scene :deep(.tt-canvas) {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
}

.notice,
.banner {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  z-index: 5;
  padding: 0.6rem 1.1rem;
  border-radius: var(--tt-radius);
  border: 1px solid var(--tt-border);
  background: var(--tt-panel);
  box-shadow: var(--tt-shadow);
  color: var(--tt-text);
  font-size: var(--tt-text-md);
}

.notice {
  top: 40%;
}

.notice.busy {
  border-color: var(--tt-accent);
}

.banner {
  bottom: 4.6rem;
  border-color: var(--tt-success-border);
}

.banner-complete {
  box-shadow: var(--tt-shadow);
  animation: tt-toast-in 0.4s ease-out;
}

.quiet-note {
  grid-column: 2;
  grid-row: 2;
  align-self: end;
  justify-self: start;
  position: relative;
  margin: 0 0 0.6rem 0.9rem;
  z-index: 4;
  padding: 0.3rem 0.75rem;
  border-radius: 999px;
  border: 1px solid var(--tt-border);
  background: var(--tt-panel);
  color: var(--tt-text-muted);
  font-size: 0.82rem;
  pointer-events: none;
}

.toast {
  position: absolute;
  left: 50%;
  bottom: 7.4rem;
  transform: translateX(-50%);
  z-index: 6;
  padding: 0.4rem 0.9rem;
  border-radius: 999px;
  border: 1px solid var(--tt-border);
  background: var(--tt-panel);
  color: var(--tt-text);
  font-size: 0.82rem;
  animation: tt-toast-in 0.15s ease-out;
}

@keyframes tt-toast-in {
  from {
    opacity: 0;
    transform: translate(-50%, 0.4rem);
  }
}
</style>
