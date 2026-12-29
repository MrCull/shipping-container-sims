<script setup lang="ts">
/**
 * How the weight sits (#512), in the side column of This bay when Colour by is Weight: the bay's weight when she sails, the
 * quay side against the water side, and the boxes standing on much lighter ones. Figures: `modules/bayWeight.ts`.
 */
import { computed } from 'vue'
import type { BayView } from '../../modules/bayView'
import { HEAVY_ON_LIGHT_KG, type Balance, type BayWeight } from '../../modules/bayWeight'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const props = defineProps<{ weight: BayWeight; view: BayView }>()
defineEmits<{ go: [bay: number] }>()
const store = useTwinStore()

const mass = (kg: number): string => store.fmt.mass(kg / 1000, 0)

function difference({ quayKg, waterKg }: Balance): string {
  const by = quayKg - waterKg
  if (Math.abs(by) < 500) return t('bayViewer.weight.level')
  return t(by > 0 ? 'bayViewer.weight.moreQuay' : 'bayViewer.weight.moreWater', { mass: mass(Math.abs(by)) })
}

const balances = computed(() =>
  (
    [
      ['bay', props.weight.bay],
      ['shipNow', props.weight.shipNow],
      ['shipSails', props.weight.shipSails],
    ] as const
  ).map(([id, b]) => {
    const label = t(`bayViewer.weight.balance.${id}`)
    const sides = b.quayKg + b.waterKg
    return {
      id,
      label,
      quay: mass(b.quayKg),
      water: mass(b.waterKg),
      quayShare: `${sides > 0 ? (100 * b.quayKg) / sides : 50}%`,
      difference: difference(b),
      spoken: t('bayViewer.weight.sides', { label, quay: mass(b.quayKg), water: mass(b.waterKg) }),
    }
  }),
)

/** The bay with the most boxes on much lighter ones, unless it is the one on show. */
const worst = computed(() => {
  const w = props.weight.worst
  const at = w && w.bay !== props.view.bay ? props.view.strip.find((e) => e.bay === w.bay) : undefined
  return w && at ? { bay: w.bay, text: t('bayViewer.weight.worst', { bay: String(at.number).padStart(2, '0'), n: store.fmt.number(w.count, 0) }) } : null
})
const heavyRows = computed(() => {
  const { heavyInBay: bay, heavyOnShip: ship } = props.weight
  const n = (v: number): string => store.fmt.number(v, 0)
  return [
    { id: 'all', label: t('bayViewer.weight.heavyAll'), bay: n(bay.all), ship: n(ship.all) },
    { id: 'loaded', label: t('bayViewer.weight.heavyLoaded'), bay: n(bay.loadedHere), ship: n(ship.loadedHere) },
  ]
})

const onDeck = computed(() => {
  const { bay, deckKg } = props.weight
  return bay.totalKg > 0 ? t('bayViewer.weight.onDeck', { pct: `${Math.round((100 * deckKg) / bay.totalKg)}%` }) : null
})
</script>

<template>
  <div
    class="weight"
    data-testid="tt-bay-weight"
  >
    <div>
      <p class="label">
        {{ t('bayViewer.weight.bay') }}
      </p>
      <p
        class="total"
        data-testid="tt-bay-weight-total"
      >
        <strong>{{ mass(weight.bay.totalKg) }}</strong>
        <span v-if="onDeck">{{ onDeck }}</span>
      </p>
    </div>

    <div :title="t('bayViewer.weight.middleRow')">
      <p class="ends">
        <span>{{ t('bayViewer.weight.quaySide') }}</span>
        <span>{{ t('bayViewer.weight.waterSide') }}</span>
      </p>
      <div
        v-for="b in balances"
        :key="b.id"
        class="balance"
        :data-testid="`tt-bay-balance-${b.id}`"
      >
        <p class="label">
          {{ b.label }}
        </p>
        <div
          class="scale"
          role="img"
          :aria-label="b.spoken"
          :style="{ '--quay': b.quayShare }"
        />
        <p class="ends figures">
          <span>{{ b.quay }}</span>
          <span>{{ b.water }}</span>
        </p>
        <p class="difference">
          {{ b.difference }}
        </p>
      </div>
    </div>

    <div data-testid="tt-bay-heavy">
      <p class="label">
        {{ t('bayViewer.weight.heavyText', { mass: mass(HEAVY_ON_LIGHT_KG) }) }}
      </p>
      <table>
        <thead>
          <tr>
            <td />
            <th scope="col">
              {{ t('bayViewer.weight.heavyBay') }}
            </th>
            <th scope="col">
              {{ t('bayViewer.weight.heavyShip') }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="r in heavyRows"
            :key="r.id"
            :data-testid="`tt-bay-heavy-${r.id}`"
          >
            <th scope="row">
              {{ r.label }}
            </th>
            <td>{{ r.bay }}</td>
            <td>{{ r.ship }}</td>
          </tr>
        </tbody>
      </table>
      <button
        v-if="worst"
        type="button"
        class="worst"
        data-testid="tt-bay-heavy-worst"
        @click="$emit('go', worst.bay)"
      >
        {{ worst.text }}
      </button>
      <p
        v-if="view.plan === 'discharge' && weight.heavyInBay.all > 0"
        class="label"
      >
        {{ t('bayViewer.weight.seeLoadPlan') }}
      </p>
    </div>

    <details
      class="limits"
      data-testid="tt-bay-weight-limits"
    >
      <summary>{{ t('bayViewer.weight.limits') }}</summary>
      <p>{{ t('bayViewer.weight.limitsTip') }}</p>
    </details>
  </div>
</template>

<style scoped>
p {
  margin: 0;
}

.weight {
  display: grid;
  gap: 1.1rem;
  margin-top: 0.6rem;
}

.label,
.ends,
.limits {
  color: var(--tt-text-muted);
}

.total {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 0.5rem;
}

strong {
  font-size: 1.35rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.02em;
}

.ends {
  display: flex;
  justify-content: space-between;
  font-size: var(--tt-text-xs);
  font-variant-numeric: tabular-nums;
}

.balance {
  margin-top: 0.7rem;
}

.balance .label {
  color: var(--tt-text);
}

/* Quay side from the left, water side from the right; the mark stands at an even split. */
.scale {
  position: relative;
  height: 10px;
  margin: 0.25rem 0;
  border-radius: 3px;
  background: linear-gradient(to right, var(--tt-text-faint) var(--quay), var(--tt-border) var(--quay));
}

.scale::after {
  content: '';
  position: absolute;
  inset: -3px auto -3px calc(50% - 1px);
  width: 2px;
  background: var(--tt-text);
}

.figures {
  color: var(--tt-text);
}

.difference {
  font-weight: 600;
}

table {
  width: 100%;
  margin: 0.35rem 0;
  border-collapse: collapse;
}

th {
  color: var(--tt-text-muted);
  font-weight: 400;
  text-align: left;
}

thead th {
  font-size: var(--tt-text-xs);
}

td,
thead th {
  text-align: right;
}

tbody td {
  font-size: 1.05rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.worst {
  padding: 0;
  background: none;
  border: none;
  color: var(--tt-accent);
  font: inherit;
  text-align: left;
}

.worst:hover {
  text-decoration: underline;
}

.limits {
  font-size: var(--tt-text-xs);
}

.limits summary {
  cursor: pointer;
}

.limits p {
  margin-top: 0.35rem;
}
</style>
