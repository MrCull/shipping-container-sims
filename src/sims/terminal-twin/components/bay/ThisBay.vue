<script setup lang="ts">
/** This bay: the plan cards, the ship's side view to pick a bay, the bay's cross-sections and, beside them, its work packages, or how its weight sits when Colour by is Weight (#512). */
import { computed, ref } from 'vue'
import BayCrossSections from './BayCrossSections.vue'
import BayPackages from './BayPackages.vue'
import BayPlanCards from './BayPlanCards.vue'
import BayTimeStrip from './BayTimeStrip.vue'
import BayWeightSummary from './BayWeightSummary.vue'
import ShipStrip from '../ShipStrip.vue'
import { useCranePlanModel } from '../../composables/useCranePlanModel'
import { useTwinStore } from '../../store/twinStore'
import type { BayCell, BayView, BayViewData } from '../../modules/bayView'
import { buildBayTimes } from '../../modules/bayTimes'
import { buildBayWeight } from '../../modules/bayWeight'
import { craneColour } from '../../modules/cranePlanView'
import { t } from '../../i18n/messages'

/** `crane`: the one crane of the bay's packages; `followable`: the crane the Follow button names (`useFollowCrane`). */
const props = defineProps<{ data: BayViewData; view: BayView; crane: string | null; followable: string | null; following: boolean }>()
defineEmits<{ follow: []; hover: [at: { cell: BayCell; x: number; y: number; onKg?: number }] }>()
const store = useTwinStore()

/** The package row under the pointer (#431): its cells are outlined, so a bay section's several load bands show apart. */
const focusPackage = ref<string | null>(null)

/** How late each bay runs against its first plan, and this bay in full (null without crane work in it). */
const { model, works, at, clockText } = useCranePlanModel()
const slips = computed(() => new Map(model.value?.baySlips.map((s) => [s.bay, s.slipS])))
const times = computed(() => (model.value ? buildBayTimes(model.value, props.view.bay, works.value) : null))

const weight = computed(() => (store.bayColourBy === 'weight' ? buildBayWeight(props.data, props.view.bay, store.bayPlan) : null))
</script>

<template>
  <div class="content">
    <BayPlanCards :data="data" />

    <ShipStrip
      :strip="view.strip"
      :bay="view.bay"
      :prev="view.prev"
      :next="view.next"
      :plan="store.bayPlan"
      :slips="slips"
      @go="store.setBayViewerBay($event)"
    />

    <BayTimeStrip
      v-if="times"
      :times="times"
      :at="at"
      :clock="clockText"
    />

    <div class="body">
      <BayCrossSections
        :view="view"
        :focus-package="focusPackage"
        :weight="weight"
        @hover="$emit('hover', $event)"
      />

      <aside class="side">
        <h3>
          {{ t(weight ? 'bayViewer.weight.title' : 'bayViewer.packages') }}
          <button
            v-if="followable"
            type="button"
            class="crane"
            :class="`tt-crane-${craneColour(followable)}`"
            data-testid="tt-bay-follow"
            :aria-pressed="following"
            :title="t('bayViewer.followTip', { sts: followable })"
            @click="$emit('follow')"
          >
            {{ t(following ? 'bayViewer.following' : 'bayViewer.follow', { sts: followable }) }}
          </button>
        </h3>
        <BayWeightSummary
          v-if="weight"
          :weight="weight"
          :view="view"
          @go="store.setBayViewerBay($event)"
        />
        <BayPackages
          v-else
          :packages="view.packages"
          :crane="crane"
          @focus="focusPackage = $event"
        />
      </aside>
    </div>
  </div>
</template>

<style scoped>
.content {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 0.9rem;
  min-height: 0;
  padding: 0.15rem 1.15rem 1.15rem;
  overflow: auto;
  scrollbar-width: thin;
  container: bay-content / inline-size;
}

.content > * {
  flex: none;
}

.body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 15.5rem;
  gap: 1.4rem;
  align-items: start;
}

h3 {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: var(--tt-text-md);
  font-weight: 650;
}

.crane {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  margin-left: auto;
  padding: 0.2rem 0.55rem;
  white-space: nowrap;
  background: none;
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-sm);
  color: var(--tt-text);
  font: inherit;
  font-size: var(--tt-text-xs);
}

.crane:hover {
  border-color: var(--tt-border-strong);
}

.crane[aria-pressed='true'] {
  background: var(--tt-accent-soft);
  border-color: var(--tt-accent);
}

.crane::before {
  content: '';
  width: 0.6rem;
  height: 0.6rem;
  background: var(--tt-crane);
  border-radius: 2px;
}

@container bay-content (min-width: 761px) {
  .bay-viewer.sized .body {
    flex: 1 0 auto;
    align-items: stretch;
  }
}

/* A narrow panel (a phone, or resized small): one column, the work packages under the bay. */
@container (max-width: 760px) {
  .body {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
