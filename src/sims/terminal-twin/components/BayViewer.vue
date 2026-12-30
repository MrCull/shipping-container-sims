<script setup lang="ts">
/**
 * Bay viewer popup (spec #106, #115): the window round the views of one vessel, picked with the switch at the top right:
 * This bay (`bay/ThisBay.vue`), the whole ship (`bay/WholeShip.vue`) or the crane plan (`CranePlanView.vue`). All the grouping and status logic is the pure
 * view-model in `modules/bayView.ts`; the components only draw it. Refreshes once a second while open (never per frame).
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import CranePlanView from './CranePlanView.vue'
import BayCellTip from './bay/BayCellTip.vue'
import CranePages from './bay/CranePages.vue'
import ThisBay from './bay/ThisBay.vue'
import WholeShip from './bay/WholeShip.vue'
import PanelBack from './info/PanelBack.vue'
import TtIcon from './ui/TtIcon.vue'
import { useFloatingPanel } from '../composables/useFloatingPanel'
import { useFollowCrane } from '../composables/useFollowCrane'
import { BAY_VIEW_MODES, buildBayView, type BayCell, type BayView } from '../modules/bayView'
import { useTwinStore } from '../store/twinStore'
import { t, type MessageKey } from '../i18n/messages'

const store = useTwinStore()

const REFRESH_MS = 1000

let timer: ReturnType<typeof setInterval> | null = null

/** The panel floats: drag the header, resize from the corner, remembered for the session (#288). */
const viewerEl = ref<HTMLElement | null>(null)
const float = useFloatingPanel(viewerEl, 'tt.bayViewer.panel')

const vesselName = computed(() => store.config?.vessels.find((v) => v.id === store.bayViewerVesselId)?.name ?? store.bayViewerVesselId ?? '')

const view = computed<BayView | null>(() => {
  const data = store.bayViewData
  if (!data) return null
  const locate = (id: string): string => store.locations.vesselSlot(id)?.notation ?? id
  try {
    return buildBayView(data, store.bayViewerBay, { colourMode: store.bayColourBy, locate, robDisplay: store.robDisplay, plan: store.bayPlan })
  } catch {
    return null
  }
})

const pad2 = (n: number): string => String(n).padStart(2, '0')

const { bayCrane, followed, followable, toggleFollow } = useFollowCrane(view)

/** The cell under the pointer and where to draw its tooltip (client coordinates). */
const hovered = ref<{ cell: BayCell; x: number; y: number; onKg?: number } | null>(null)
/** The drawing changed under the pointer: the tooltip would describe a cell that is gone. */
watch([() => store.bayViewerBay, () => store.bayPlan, () => store.bayColourBy, () => store.bayViewMode], () => (hovered.value = null))

onMounted(() => {
  timer = setInterval(() => {
    if (store.bayViewerVesselId && !store.busy) void store.refreshBayView()
  }, REFRESH_MS)
})
onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})
</script>

<template>
  <section
    ref="viewerEl"
    class="bay-viewer"
    :class="{ sized: float.resized.value }"
    :style="float.style.value"
    data-testid="tt-bay-viewer"
    role="dialog"
    :aria-label="t('bayViewer.title')"
    @mouseleave="hovered = null"
  >
    <header
      class="head"
      data-testid="tt-bay-head"
      :title="t('panel.move')"
      v-on="float.handle"
    >
      <TtIcon
        class="grip"
        name="grip"
      />
      <PanelBack panel="ship" />
      <h2 data-testid="tt-bay-heading">
        {{ view ? vesselName : t('bayViewer.title') }}
        <span
          v-if="view && store.bayViewMode === 'bays'"
          class="head-bay"
        >{{ t('bayViewer.panelBay', { bay: pad2(view.bayNumber) }) }}</span>
      </h2>
      <div
        v-if="view"
        class="modes"
        role="radiogroup"
        data-testid="tt-bay-mode"
        :data-mode="store.bayViewMode"
        :aria-label="t('bayViewer.mode')"
      >
        <button
          v-for="m in BAY_VIEW_MODES"
          :key="m"
          type="button"
          role="radio"
          class="mode"
          :class="{ active: store.bayViewMode === m }"
          :aria-checked="store.bayViewMode === m"
          :data-testid="`tt-bay-mode-${m}`"
          @click="store.setBayViewMode(m)"
        >
          {{ t(`bayViewer.mode.${m}` as MessageKey) }}
        </button>
      </div>
      <button
        type="button"
        class="icon-btn"
        data-testid="tt-bay-close"
        :title="t('bayViewer.close')"
        :aria-label="t('bayViewer.close')"
        @click="store.closeBayViewer()"
      >
        <TtIcon name="close" />
      </button>
    </header>

    <CranePages
      v-if="view && store.bayViewData"
      :packages="store.bayViewMode === 'bays' ? view.packages : store.bayViewData.packages"
    />

    <p
      v-if="!view"
      class="muted waiting"
    >
      {{ t('bayViewer.noVessel') }}
    </p>

    <CranePlanView v-else-if="store.bayViewMode === 'crane-plan'" />

    <WholeShip
      v-else-if="store.bayViewData && store.bayViewMode === 'ship'"
      :data="store.bayViewData"
    />

    <ThisBay
      v-else-if="store.bayViewData"
      :data="store.bayViewData"
      :view="view"
      :crane="bayCrane"
      :followable="followable"
      :following="followed !== null"
      @follow="toggleFollow"
      @hover="hovered = $event"
    />

    <span
      class="resize-handle"
      data-testid="tt-bay-resize"
      :title="t('bayViewer.resize')"
      @pointerdown="float.startResize"
      @pointermove="float.moveResize"
      @pointerup="float.endResize"
      @pointercancel="float.endResize"
    />

    <BayCellTip
      v-if="hovered"
      v-bind="hovered"
    />
  </section>
</template>

<style scoped>
.bay-viewer {
  --bv-planned-discharge: var(--tt-data-discharge);
  --bv-planned-load: var(--tt-data-load);
  --bv-in-progress: var(--tt-data-active);
  --bv-done: var(--tt-data-moved);
  --bv-rob: var(--tt-data-rob);
  position: absolute;
  top: 3.6rem;
  left: 0.9rem;
  z-index: 9; /* with the overlay bar (9), over it by page order: a moved or enlarged window is not covered */
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  width: min(58rem, calc(100% - 1.8rem));
  max-width: calc(100% - 0.4rem);
  max-height: calc(100% - 12rem); /* clear of the overlay bar at the bottom, also after a small drag */
  overflow: hidden;
  border-radius: var(--tt-radius-lg);
  border: 1px solid var(--tt-border);
  background: var(--tt-panel-strong);
  color: var(--tt-text);
  font-size: var(--tt-text-sm);
  box-shadow: var(--tt-shadow);
  pointer-events: auto;
}

.head {
  flex: none;
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.85rem 1rem 0.75rem 1.15rem;
  cursor: grab;
  touch-action: none;
  user-select: none;
}

.head:active {
  cursor: grabbing;
}

.grip {
  margin: 0 -0.45rem 0 -0.4rem;
  color: var(--tt-text-faint);
  font-size: 1.15rem;
  stroke-width: 3;
}

.head:hover .grip {
  color: var(--tt-text);
}

h2 {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: 1.45rem;
  font-weight: 750;
  letter-spacing: -0.03em;
  line-height: 1.2;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.head-bay {
  margin-left: 0.35rem;
  color: var(--tt-text-muted);
  font-weight: 500;
}

.modes {
  flex: none;
  display: flex;
  gap: 2px;
  padding: 3px;
  background: var(--tt-control);
  border-radius: var(--tt-radius);
}

.mode {
  padding: 0.35rem 0.8rem;
  background: none;
  border: none;
  border-radius: var(--tt-radius-sm);
  color: var(--tt-text-muted);
  font: inherit;
  font-weight: 600;
}

.mode:hover {
  color: var(--tt-text);
}

.mode.active {
  background: var(--tt-accent);
  color: var(--tt-on-accent);
}

.icon-btn {
  flex: none;
  display: grid;
  place-items: center;
  width: 2.1rem;
  height: 2.1rem;
  background: none;
  border: none;
  border-radius: var(--tt-radius-sm);
  color: var(--tt-text-muted);
  font-size: 1rem;
}

.icon-btn:hover {
  background: var(--tt-control-hover);
  color: var(--tt-text);
}

.muted {
  color: var(--tt-text-muted);
}

.waiting {
  padding: 0 1.15rem 1.15rem;
}
.resize-handle {
  position: absolute;
  right: 3px;
  bottom: 3px;
  z-index: 6;
  width: 18px;
  height: 18px;
  cursor: nwse-resize;
  touch-action: none;
  background: linear-gradient(135deg, transparent 0 55%, var(--tt-text-muted) 55% 62%, transparent 62% 72%, var(--tt-text-muted) 72% 79%, transparent 79%);
  clip-path: circle(12px at 6px 6px);
}
@media (max-width: 560px) {
  .head {
    flex-wrap: wrap;
  }

  h2 {
    font-size: 1.15rem;
  }

  .modes {
    order: 3;
    width: 100%;
  }

  .mode {
    flex: 1;
  }
}
</style>
