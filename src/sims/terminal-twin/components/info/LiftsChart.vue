<script setup lang="ts">
/** Lifts of a train over time: as planned, done, and as they will go on at the pace so far, up to the time of the last lift. */
import { computed } from 'vue'
import { railDefaults } from '../../engine'
import { liftsDone, liftTimes, type TrainView } from '../../modules/trains'
import type { RailConfig } from '../../scenario/types'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const props = defineProps<{ train: TrainView; rail: RailConfig; nowS: number }>()
const store = useTwinStore()
const W = 480
const H = 190
const [L, R, TOP, B] = [32, 24, 24, 24]

const d = computed(() => railDefaults(props.rail))
const all = computed(() => Math.max(1, props.train.boxes.length))
const start = computed(() => props.train.workFromS ?? (props.train.arrivedS ?? props.train.arriveS) + d.value.placingS)
const last = computed(() => props.train.deadlineS - d.value.checksS)
const plannedEnd = computed(() => start.value + (all.value * 3600) / (d.value.liftsPerHour * props.rail.stackers))
const done = computed(() => liftTimes(props.train))
const expectedEnd = computed(() => (props.train.readyS ?? props.train.expectedReadyS) - d.value.checksS)
const range = computed(() => ({ from: Math.floor(start.value / 3600) * 3600, to: Math.max(last.value, plannedEnd.value, expectedEnd.value) + 1200 }))

const x = (s: number): number => L + ((s - range.value.from) / (range.value.to - range.value.from)) * (W - L - R)
const y = (n: number): number => H - B - (n / all.value) * (H - B - TOP)
const p = (s: number, n: number): string => `${x(s).toFixed(1)},${y(n).toFixed(1)}`
const nowX = computed(() => Math.min(Math.max(props.nowS, start.value), done.value.length === all.value ? done.value[done.value.length - 1] : Infinity))
const doneLine = computed(() => [p(start.value, 0), ...done.value.map((s, i) => p(s, i + 1)), p(nowX.value, done.value.length)].join(' '))
const hours = computed(() => Array.from({ length: Math.floor((range.value.to - range.value.from) / 3600) + 1 }, (_, i) => range.value.from + i * 3600))
const time = (s: number): string => store.fmt.shortClock(store.choice.startDateTime, s).time
const working = computed(() => props.train.workFromS !== null)
const finished = computed(() => done.value.length === all.value)
const label = computed(() => t('info.train.chartSays', { n: liftsDone(props.train), of: all.value, time: time(last.value) }))
</script>

<template>
  <div data-testid="tt-info-lifts-chart">
    <svg
      :viewBox="`0 0 ${W} ${H}`"
      role="img"
      :aria-label="label"
    >
      <g
        v-for="q in [0, 0.5, 1]"
        :key="q"
      >
        <line
          class="grid"
          :x1="L"
          :x2="W - R"
          :y1="y(all * q)"
          :y2="y(all * q)"
        />
        <text
          class="axis end"
          :x="L - 6"
          :y="y(all * q) + 4"
        >{{ Math.round(all * q) }}</text>
      </g>
      <text
        v-for="(h, i) in hours"
        v-show="hours.length < 6 || i % 2 === 0"
        :key="h"
        class="axis"
        :x="x(h)"
        :y="H - 6"
      >{{ time(h) }}</text>
      <line
        class="last"
        :x1="x(last)"
        :x2="x(last)"
        :y1="TOP - 6"
        :y2="H - B"
      />
      <text
        class="axis end last"
        :x="x(last) - 5"
        :y="TOP - 10"
      >{{ t('info.train.lastLift', { time: time(last) }) }}</text>
      <line
        class="planned"
        :x1="x(start)"
        :y1="y(0)"
        :x2="x(plannedEnd)"
        :y2="y(all)"
      />
      <template v-if="working">
        <line
          v-if="!finished"
          class="expected"
          :x1="x(nowX)"
          :y1="y(done.length)"
          :x2="x(expectedEnd)"
          :y2="y(all)"
        />
        <polyline
          class="done"
          :points="doneLine"
        />
        <circle
          v-if="!finished"
          :cx="x(nowX)"
          :cy="y(done.length)"
          r="4.5"
        />
      </template>
    </svg>
    <p class="note key">
      <span><i class="line planned" />{{ t('info.train.planned') }}</span>
      <span><i class="line" />{{ t('info.train.done') }}</span>
      <span v-if="working && !finished"><i class="line expected" />{{ t('info.train.expected') }}</span>
    </p>
  </div>
</template>

<style scoped src="./infoPage.css"></style>
<style scoped>
svg {
  display: block;
  width: 100%;
  max-width: 40rem;
}

.grid {
  stroke: var(--tt-border);
}

.axis {
  fill: var(--tt-text-muted);
  font-size: 11.5px;
  text-anchor: middle;
}

@container info (max-width: 34rem) {
  .axis {
    font-size: 15px;
  }
}

.axis.end {
  text-anchor: end;
}

.last {
  stroke: var(--tt-danger);
  stroke-width: 1.5;
}

text.last {
  fill: var(--tt-danger);
  stroke: none;
  font-weight: 600;
}

:is(polyline, line).done,
line.expected {
  fill: none;
  stroke: var(--tt-state-move);
  stroke-width: 2.5;
}

line.expected {
  stroke-dasharray: 3 4;
}

line.planned {
  stroke: var(--tt-text-muted);
  stroke-width: 1.5;
  stroke-dasharray: 6 4;
}

circle {
  fill: var(--tt-state-move);
}

.key {
  display: flex;
  flex-wrap: wrap;
  gap: 0.2rem 0.9rem;
}

.line {
  display: inline-block;
  width: 1.2rem;
  margin-right: 0.35rem;
  border-top: 3px solid var(--tt-state-move);
  vertical-align: middle;
}

.line.planned {
  border-top: 2px dashed var(--tt-text-muted);
}

.line.expected {
  border-top-style: dotted;
}
</style>
