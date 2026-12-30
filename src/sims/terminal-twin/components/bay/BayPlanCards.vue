<script setup lang="ts">
/** The Discharge plan | Load plan cards (#162, #427): each plan's progress over the whole vessel; a click picks the one drawn. */
import { computed } from 'vue'
import { BAY_PLANS, remainingByPlan, vesselProgress, type BayViewData } from '../../modules/bayView'
import { useTwinStore } from '../../store/twinStore'
import { t, type MessageKey } from '../../i18n/messages'

const props = defineProps<{ data: BayViewData }>()
const store = useTwinStore()

/** Moves done of total per plan, the overall figure in the tooltip. */
const plans = computed(() => {
  const left = remainingByPlan(props.data)
  return BAY_PLANS.map((id) => {
    const p = vesselProgress(props.data, id)
    return { id, ...p, left: left[id], title: t('bayViewer.vesselProgressOverall', { done: p.overall.done, total: p.overall.total }) }
  })
})
const pct = (done: number, total: number): string => (total > 0 ? `${Math.round((100 * done) / total)}%` : '0%')
</script>

<template>
  <div
    class="plans"
    role="radiogroup"
    data-testid="tt-bay-plan"
    :data-plan="store.bayPlan"
    :aria-label="t('bayViewer.plan')"
  >
    <button
      v-for="p in plans"
      :key="p.id"
      type="button"
      role="radio"
      class="plan-card"
      :class="[`plan-${p.id}`, { active: store.bayPlan === p.id, none: p.total === 0 }]"
      :aria-checked="store.bayPlan === p.id"
      :title="p.title"
      :data-testid="`tt-bay-plan-${p.id}`"
      :data-done="p.done"
      :data-total="p.total"
      @click="store.setBayPlan(p.id)"
    >
      <span class="plan-name">{{ t(`bayViewer.plan.${p.id}` as MessageKey) }}</span>
      <span class="plan-left"><strong :data-testid="`tt-bay-plan-count-${p.id}`">{{ p.left }}</strong> {{ t('bayViewer.toGo') }}</span>
      <span class="plan-done">{{ t('bayViewer.stripProgress', { done: p.done, total: p.total }) }}</span>
      <span
        class="plan-bar"
        :style="{ '--done': pct(p.done, p.total) }"
      />
    </button>
  </div>
</template>

<style scoped>
.plans {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.6rem;
}

.plan-card {
  display: grid;
  grid-template-columns: 1fr auto;
  align-items: baseline;
  gap: 0.05rem 0.75rem;
  padding: 0.55rem 0.8rem 0.65rem;
  background: var(--tt-surface-raised);
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius);
  color: var(--tt-text);
  font: inherit;
  text-align: left;
}

.plan-card:hover {
  border-color: var(--tt-border-strong);
}

.plan-card.active {
  border-color: var(--tt-accent);
  box-shadow: inset 0 0 0 1px var(--tt-accent);
}

.plan-name {
  font-size: 0.95rem;
  font-weight: 650;
}

.plan-left {
  grid-row: span 2;
  align-self: center;
  color: var(--tt-text-muted);
}

.plan-left strong {
  color: var(--tt-text);
  font-size: 1.6rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.03em;
  line-height: 1.1;
}

.plan-done {
  color: var(--tt-text-muted);
  font-variant-numeric: tabular-nums;
}

.plan-bar {
  --to-move: var(--bv-planned-discharge);
  grid-column: 1 / -1;
  height: 5px;
  margin-top: 0.4rem;
  border-radius: 3px;
  background: linear-gradient(to right, var(--bv-done) var(--done), var(--to-move) var(--done));
}

.plan-load .plan-bar {
  --to-move: var(--bv-planned-load);
}

/* A plan without boxes has nothing to go. */
.none .plan-bar {
  background: var(--tt-border);
}

@container (max-width: 760px) {
  .plan-card {
    grid-template-columns: 1fr;
  }
}
</style>
