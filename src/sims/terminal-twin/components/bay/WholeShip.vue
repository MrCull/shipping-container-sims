<script setup lang="ts">
/**
 * The whole ship at once (#512): the plan cards, then a card per bay, bow first (in three groups on a ship with bridge and
 * funnel between its bays, #568), with its cells in the plan shown, how late it
 * runs, the crane working it and its boxes to go. A card opens its bay in This bay. Data: `modules/bayShip.ts`.
 */
import { computed } from 'vue'
import BayPlanCards from './BayPlanCards.vue'
import { useCranePlanModel } from '../../composables/useCranePlanModel'
import { buildShipCards, SHIP_CELLS, type BayCard, type ShipCell } from '../../modules/bayShip'
import { statusText } from '../../modules/bayText'
import type { BayViewData, CellStatus } from '../../modules/bayView'
import { slipText } from '../../modules/cranePlanText'
import { craneColour, isLate } from '../../modules/cranePlanView'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const props = defineProps<{ data: BayViewData }>()
const store = useTwinStore()

/** Ships with more bays than this get 8 cards across, the others 5. */
const MANY_BAYS = 16

const pad2 = (n: number): string => String(n).padStart(2, '0')
const { model, at, clockText } = useCranePlanModel()
const slips = computed(() => new Map(model.value?.baySlips.map((s) => [s.bay, s.slipS])))
/** The whole ship against its first plan: nothing before the ship has a crane plan with work in it. */
const finish = computed(() => {
  const m = model.value
  if (!m || m.baySlips.length === 0) return null
  const slipS = m.finishS - m.plannedFinishS
  const finished = m.baySlips.every((b) => b.done)
  const end = at(m.finishS).day === at(m.plannedFinishS).day ? at(m.finishS).time : clockText(m.finishS)
  return {
    late: isLate(slipS),
    slip: slipText(slipS, 'card'),
    text: t(finished ? 'bayViewer.times.ended' : 'bayViewer.times.due', { due: clockText(m.plannedFinishS), end }),
  }
})
const ship = computed(() => buildShipCards(props.data, store.bayPlan, store.robDisplay))
const many = computed(() => ship.value.groups.reduce((n, g) => n + g.cards.length, 0) > MANY_BAYS)

function stateText(c: BayCard): string {
  return c.state === 'toGo' ? t('bayViewer.ship.toGo', { n: c.total - c.done }) : t(`bayViewer.ship.${c.state}`)
}
function title(c: BayCard): string {
  const slip = slips.value.get(c.bay)
  return [
    t('bayViewer.panelBay', { bay: pad2(c.number) }),
    ...c.cranes.map((sts) => t('bayViewer.pkgSts', { sts })),
    ...(slip === undefined ? [] : [t('bayViewer.stripSlipTip', { slip: slipText(slip, 'card') })]),
    c.total > 0 ? t('bayViewer.ship.done', { done: c.done, total: c.total }) : stateText(c),
  ].join(' · ')
}

const keyText = (k: ShipCell): string => {
  const status: Record<ShipCell, CellStatus> = { toMove: `planned-${store.bayPlan}`, hook: 'in-progress', done: 'done', aboard: 'rob', empty: 'empty' }
  return statusText(status[k], store.bayPlan)
}
</script>

<template>
  <div
    class="content"
    :class="`moves-${store.bayPlan}`"
    data-testid="tt-bay-ship"
  >
    <p
      v-if="finish"
      class="finish"
      data-testid="tt-bay-ship-finish"
      :title="t('bayViewer.ship.finishTip')"
    >
      <strong :class="{ late: finish.late }">{{ finish.slip }}</strong>
      <span>{{ t('bayViewer.ship.finish') }} {{ finish.text }}</span>
    </p>

    <BayPlanCards :data="data" />

    <ul
      class="key"
      data-testid="tt-bay-ship-key"
      :aria-label="t('bayViewer.legend')"
    >
      <li
        v-for="k in SHIP_CELLS"
        :key="k"
      >
        <svg
          viewBox="0 0 1 1"
          aria-hidden="true"
        ><path
          :class="k"
          d="M.05 .05h.9v.9h-.9z"
        /></svg>
        {{ keyText(k) }}
      </li>
    </ul>

    <template
      v-for="g in ship.groups"
      :key="g.heading ?? 'all'"
    >
      <h3
        v-if="g.heading"
        class="group"
        :data-testid="`tt-bay-ship-group-${g.heading}`"
      >
        {{ t(`bayViewer.ship.group.${g.heading}`) }}
      </h3>
      <ol
        class="bays"
        :class="{ many }"
        :style="{ '--rows': Math.ceil(g.cards.length / 8) }"
        :aria-label="g.heading ? t(`bayViewer.ship.group.${g.heading}`) : t('bayViewer.strip')"
      >
        <li
          v-for="c in g.cards"
          :key="c.bay"
        >
          <button
            type="button"
            class="card"
            :class="[`is-${c.state}`, { worked: c.cranes.length > 0 }]"
            :title="title(c)"
            :data-testid="`tt-bay-ship-${c.number}`"
            :data-state="c.state"
            :data-cranes="c.cranes.join(' ')"
            @click="store.showBayFromPlan(c.bay)"
          >
            <span class="top">
              <strong class="no">{{ pad2(c.number) }}</strong>
              <span
                v-if="c.cranes.length > 0"
                class="crane"
                :class="`tt-crane-${craneColour(c.cranes[0])}`"
              >{{ c.cranes.join(' ') }}</span>
            </span>
            <span
              class="slip"
              :class="{ late: isLate(slips.get(c.bay) ?? 0) }"
            >{{ slips.has(c.bay) ? slipText(slips.get(c.bay)!, 'badge') : '' }}</span>
            <svg
              class="cells"
              :viewBox="`0 0 ${ship.width} ${ship.height}`"
              aria-hidden="true"
            >
              <path
                class="hatch"
                :d="`M0 ${ship.hatchY}H${ship.width}`"
              />
              <path
                v-for="k in SHIP_CELLS"
                :key="k"
                :class="k"
                :d="c.paths[k]"
              />
            </svg>
            <span
              class="bar"
              :style="{ '--done': c.total > 0 ? `${(100 * c.done) / c.total}%` : '0%' }"
            />
            <span class="left">{{ stateText(c) }}</span>
          </button>
        </li>
      </ol>
    </template>
  </div>
</template>

<style scoped>
.content {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 0.7rem;
  min-height: 0;
  padding: 0.15rem 1.15rem 1.15rem;
  overflow: auto;
  scrollbar-width: thin;
  container: bay-content / inline-size;
}

.content > * {
  flex: none;
}

.finish {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 0.8rem;
  margin: 0;
  color: var(--tt-text-muted);
  font-variant-numeric: tabular-nums;
}

.finish strong {
  color: var(--tt-text);
  font-size: 1.35rem;
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.25;
}

.finish strong.late {
  color: var(--tt-danger);
}

.moves-discharge {
  --to-move: var(--tt-data-discharge);
}

.moves-load {
  --to-move: var(--tt-data-load);
}

.key {
  display: flex;
  flex-wrap: wrap;
  gap: 0.2rem 1.1rem;
  margin: 0;
  padding: 0;
  color: var(--tt-text-muted);
  font-size: var(--tt-text-xs);
  list-style: none;
}

.key li {
  display: flex;
  align-items: center;
  gap: 0.35rem;
}

.key svg {
  width: 0.75rem;
  height: 0.75rem;
  border-radius: 2px;
}

.toMove {
  fill: var(--to-move);
}

.hook {
  fill: var(--tt-data-active);
}

.done {
  fill: var(--tt-data-moved);
}

.aboard {
  fill: var(--tt-data-aboard);
}

/* Outlined, as in This bay. */
.empty {
  fill: none;
  stroke: var(--tt-border);
  stroke-width: 0.1;
}

.group {
  margin: 0.2rem 0 -0.3rem;
  color: var(--tt-text-muted);
  font-size: var(--tt-text-md);
  font-weight: 650;
}

.bays {
  --across: 5;
  display: grid;
  grid-template-columns: repeat(var(--across), minmax(0, 1fr));
  gap: 0.5rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.bays.many {
  --across: 8;
}

.bays li {
  display: flex;
  min-width: 0;
  min-height: 0;
}

.card {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  min-width: 0;
  padding: 0.4rem 0.5rem 0.45rem;
  background: var(--tt-surface-raised);
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius);
  color: var(--tt-text);
  font: inherit;
  font-size: var(--tt-text-xs);
  font-variant-numeric: tabular-nums;
  text-align: left;
}

.card:hover {
  border-color: var(--tt-border-strong);
}

.card.worked {
  border-color: var(--tt-data-active);
  box-shadow: inset 0 0 0 1px var(--tt-data-active);
}

.is-none {
  opacity: 0.55;
}

.top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0 0.3rem;
}

.no {
  font-size: var(--tt-text-md);
  font-weight: 700;
}

.crane {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  font-weight: 650;
  white-space: nowrap;
}

.crane::before {
  content: '';
  width: 0.5rem;
  height: 0.5rem;
  background: var(--tt-crane);
  border-radius: 2px;
}

.slip {
  min-height: 1.1rem;
  color: var(--tt-text-muted);
}

.slip.late {
  color: var(--tt-danger);
  font-weight: 700;
}

.cells {
  display: block;
  width: 100%;
  max-height: 11rem;
  overflow: visible; /* the outer half of the outlines */
}

.hatch {
  stroke: var(--tt-border-strong);
  stroke-width: 0.35;
}

.bar {
  height: 4px;
  margin-top: 0.15rem;
  background: linear-gradient(to right, var(--tt-data-moved) var(--done), var(--tt-border) var(--done));
  border-radius: 2px;
}

.is-finished .left,
.is-none .left {
  color: var(--tt-text-muted);
}

/* A window the user has sized: the cards share its height, so the whole ship shows without scrolling when there is room. */
.bay-viewer.sized .bays {
  flex: var(--rows) 0 auto;
  grid-auto-rows: minmax(8.5rem, 1fr);
  height: 0;
}

.bay-viewer.sized .cells {
  flex: 1 1 0;
  min-height: 0;
  max-height: none;
}

@container bay-content (max-width: 620px) {
  .bays,
  .bays.many {
    --across: 4;
  }
}

@container bay-content (max-width: 420px) {
  .bays,
  .bays.many {
    --across: 3;
  }
}
</style>
