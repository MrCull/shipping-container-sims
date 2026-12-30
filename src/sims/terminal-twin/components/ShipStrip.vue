<script setup lang="ts">
/**
 * The bay strip drawn as the ship from its side, bow left: a deck stack and a hold stack per bay, as tall as the boxes
 * the shown plan moves there, the part still to move in the plan's colour and the rest in the moved boxes' colour. The crane at work stands
 * over its bay. A ship with its bridge forward shows bridge and funnel between the bays they stand between (#568). Under each bay number: how late the bay runs (`slips`, seconds by bay; a bay without one has no crane
 * plan). A click picks the bay. Data: `stripOf` in `modules/bayView.ts`.
 */
import { computed } from 'vue'
import TtIcon from './ui/TtIcon.vue'
import type { BayPlan, StripEntry } from '../modules/bayView'
import { shortTime, slipText } from '../modules/cranePlanText'
import { craneColour, isLate, ON_TIME_S } from '../modules/cranePlanView'
import type { MovesCount } from '../modules/vesselStatus'
import { t, type MessageKey } from '../i18n/messages'

const props = defineProps<{ strip: StripEntry[]; bay: number; prev: number | null; next: number | null; plan: BayPlan; slips?: ReadonlyMap<number, number> }>()
const emit = defineEmits<{ go: [bay: number] }>()

const pad2 = (n: number): string => String(n).padStart(2, '0')
const title = (e: StripEntry): string =>
  [
    t('bayViewer.stripBay', { bay: pad2(e.number), state: t(`bayViewer.stripState.${e.state}` as MessageKey) }),
    ...(e.total > 0 ? [t('bayViewer.stripProgress', { done: e.done, total: e.total })] : []),
    ...(props.slips?.has(e.bay) ? [t('bayViewer.stripSlipTip', { slip: slipText(props.slips.get(e.bay)!, 'card') })] : []),
    ...e.cranes.map((sts) => t('bayViewer.pkgSts', { sts })),
  ].join(' · ')

/** Time over its word, so "45m late" fits under a slim bay. */
const slipLabels = computed(() => new Map([...(props.slips ?? [])].map(([bay, s]) => {
  if (Math.abs(s) < ON_TIME_S) return [bay, { time: '', word: t('bayViewer.stripSlip.onTime'), late: false }]
  return [bay, { time: shortTime(s), word: t(s > 0 ? 'bayViewer.stripSlip.late' : 'bayViewer.stripSlip.early'), late: isLate(s) }]
})))

/** The fullest stack of the ship fills its space; the others are drawn to the same scale. */
const tallest = computed(() => Math.max(1, ...props.strip.flatMap((e) => [e.deck.total, e.hold.total])))
/** What stands in a gap between two bays, on a hull that runs on under it. */
const GAP_SHAPE = {
  bridge: 'M0 36h30v36H0zM5 36V9H2V3h22v6h1v27z',
  funnel: 'M0 36h30v36H0zM6 36V22h18v14zM9 21V4h12v17z',
} as const
/** The stern: bare when the bridge stands between the bays, else with bridge and funnel. */
const stern = computed(() =>
  props.strip.some((e) => e.gap)
    ? { box: '0 0 22 72', path: 'M0 36h20l-3 28q-1 8-7 8H0z' }
    : { box: '0 0 48 72', path: 'M0 36h46l-4 28q-1 8-9 8H0zM6 36V8H4V4h20v4h-2v28zM29 36V18h9v18z' },
)
const stackStyle = (c: MovesCount): Record<string, string> => ({
  height: `${Math.round((100 * c.total) / tallest.value)}%`,
  '--left': `${Math.round((100 * (c.total - c.done)) / Math.max(1, c.total))}%`,
})
</script>

<template>
  <div
    class="ship"
    :class="[`plan-${plan}`, { 'has-slips': slips && slips.size > 0 }]"
  >
    <button
      type="button"
      class="step"
      data-testid="tt-bay-prev"
      :disabled="prev === null"
      :title="t('bayViewer.prev')"
      :aria-label="t('bayViewer.prev')"
      @click="prev !== null && emit('go', prev)"
    >
      <TtIcon name="prev" />
      <span>{{ t('bayViewer.prevShort') }}</span>
    </button>
    <div class="side-view">
      <svg
        class="end"
        viewBox="0 0 36 72"
        aria-hidden="true"
      >
        <path d="M36 36V30L3 25q5 27 17 47h16z" />
      </svg>
      <ol
        class="bays"
        data-testid="tt-bay-strip"
        :aria-label="t('bayViewer.strip')"
      >
        <template
          v-for="e in strip"
          :key="e.bay"
        >
          <li>
            <button
              type="button"
              class="bay"
              :class="[`state-${e.state}`, { current: e.bay === bay }]"
              :data-testid="`tt-bay-strip-${e.bay}`"
              :data-state="e.state"
              :aria-current="e.bay === bay ? 'true' : undefined"
              :title="title(e)"
              @click="emit('go', e.bay)"
            >
              <span class="over">
                <span
                  v-if="e.cranes.length > 0"
                  class="crane"
                  :class="`tt-crane-${craneColour(e.cranes[0])}`"
                >{{ e.cranes.join(' ') }}</span>
                <TtIcon
                  v-else-if="e.state === 'complete'"
                  class="tick"
                  name="check"
                />
              </span>
              <span class="deck"><span
                v-if="e.deck.total > 0"
                class="stack"
                :style="stackStyle(e.deck)"
              /></span>
              <span class="hold"><span
                v-if="e.hold.total > 0"
                class="stack"
                :style="stackStyle(e.hold)"
              /></span>
              <span class="no">{{ pad2(e.number) }}</span>
              <span
                class="slip"
                :class="{ late: slipLabels.get(e.bay)?.late }"
                :data-testid="`tt-bay-slip-${e.number}`"
              ><span>{{ slipLabels.get(e.bay)?.time }}</span> <span>{{ slipLabels.get(e.bay)?.word }}</span></span>
            </button>
          </li>
          <li
            v-if="e.gap"
            class="gap"
            :data-testid="`tt-bay-strip-${e.gap}`"
            :title="t(`bayViewer.gap.${e.gap}`)"
          >
            <svg
              viewBox="0 0 30 72"
              aria-hidden="true"
            ><path :d="GAP_SHAPE[e.gap]" /></svg>
          </li>
        </template>
      </ol>
      <svg
        class="end"
        :viewBox="stern.box"
        aria-hidden="true"
      >
        <path :d="stern.path" />
      </svg>
    </div>
    <button
      type="button"
      class="step"
      data-testid="tt-bay-next"
      :disabled="next === null"
      :title="t('bayViewer.next')"
      :aria-label="t('bayViewer.next')"
      @click="next !== null && emit('go', next)"
    >
      <TtIcon name="next" />
      <span>{{ t('bayViewer.nextShort') }}</span>
    </button>
  </div>
</template>

<style scoped>
.ship {
  --over: 1.25rem;
  --half: 36px;
  display: flex;
  align-items: stretch;
  gap: 0.5rem;
}

.plan-discharge {
  --to-move: var(--tt-data-discharge);
}

.plan-load {
  --to-move: var(--tt-data-load);
}

.step {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.15rem;
  width: 2.9rem;
  margin: var(--over) 0;
  background: var(--tt-control);
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-sm);
  color: var(--tt-text);
  font-size: var(--tt-text-xs);
  font-weight: 600;
}

.step .tt-icon {
  font-size: 1.1rem;
}

.step:hover:not(:disabled) {
  background: var(--tt-control-hover);
  border-color: var(--tt-border-strong);
}

.step:disabled {
  opacity: 0.35;
  cursor: default;
}

.side-view {
  flex: 1;
  display: flex;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: thin;
}

.end {
  flex: none;
  height: calc(2 * var(--half));
  margin-top: var(--over);
  fill: var(--tt-border);
}

.bays {
  flex: 1;
  display: flex;
  min-width: 0;
  margin: 0;
  padding: 0;
  list-style: none;
}

.bays li {
  flex: 1 0 1.5rem;
  min-width: 0;
}

.bays li.gap {
  flex: 0 0 30px;
}

.gap svg {
  display: block;
  height: calc(2 * var(--half));
  margin-top: var(--over);
  fill: var(--tt-border);
}

.bay {
  position: relative;
  display: block;
  width: 100%;
  padding: 0;
  background: none;
  border: none;
  color: var(--tt-text-muted);
  font: inherit;
  font-size: var(--tt-text-sm);
}

.over {
  display: flex;
  align-items: center;
  justify-content: center;
  height: var(--over);
}

.crane {
  display: flex;
  position: relative;
  z-index: 1;
  align-items: center;
  gap: 0.25rem;
  padding: 0 0.2rem;
  background: var(--tt-panel-strong);
  color: var(--tt-text);
  font-size: var(--tt-text-xs);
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

.tick {
  color: var(--tt-success);
  font-size: 0.85rem;
  stroke-width: 2.6;
}

.deck,
.hold {
  display: flex;
  align-items: flex-end;
  height: var(--half);
  padding: 4px 3px 0;
}

.hold {
  padding-bottom: 4px;
  background: var(--tt-border);
}

.stack {
  flex: 1;
  min-height: 3px;
  border-radius: 2px;
}

/* A ship empties from the top and fills from the bottom. */
.plan-discharge .stack {
  background: linear-gradient(to top, var(--to-move) var(--left), var(--tt-data-moved) var(--left));
}

.plan-load .stack {
  background: linear-gradient(to bottom, var(--to-move) var(--left), var(--tt-data-moved) var(--left));
}

.state-rob .hold {
  background-image: repeating-linear-gradient(45deg, var(--tt-border-strong) 0 2px, transparent 2px 6px);
}

.no {
  display: block;
  margin-top: 0.2rem;
  border-radius: 5px;
  line-height: 1.25rem;
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.slip {
  display: none;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0 0.25em;
  min-height: 1.1rem;
  margin-top: 0.1rem;
  padding: 0 0.2rem;
  font-size: 0.65rem;
  font-variant-numeric: tabular-nums;
  line-height: 1.15;
}

.has-slips .slip {
  display: flex;
}

.slip.late {
  color: var(--tt-danger);
  font-weight: 700;
}

.state-empty .no,
.state-rob .no {
  color: var(--tt-text-faint);
}

.bay:hover .no {
  background: var(--tt-control-hover);
  color: var(--tt-text);
}

.bay.current .no {
  background: var(--tt-accent);
  color: var(--tt-on-accent);
  font-weight: 700;
}

.bay.current::after {
  content: '';
  position: absolute;
  inset: var(--over) 0 auto;
  height: calc(2 * var(--half));
  border-radius: 4px;
  box-shadow: inset 0 0 0 2px var(--tt-accent);
  pointer-events: none;
}
</style>
