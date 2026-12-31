<script setup lang="ts">
/** Gatehouse, trucks and trains (#564): both are served by the same shuttles. What those move each hour, done and to come, what each does now, and how the imports leave. */
import { computed } from 'vue'
import GatePlaces from './GatePlaces.vue'
import InfoLink from './info/InfoLink.vue'
import type { GateBook } from '../modules/gateBookings'
import { gateForecast } from '../modules/gateForecast'
import { HOURS_AHEAD, landWork, visitsWithTrain, type LandHour, type LandWorkData } from '../modules/landWork'
import { trainClock, trainName } from '../modules/trainText'
import type { ScenarioConfig } from '../scenario/types'
import { useTwinStore } from '../store/twinStore'
import { t } from '../i18n/messages'

const props = defineProps<{ book: GateBook; land: LandWorkData; config: ScenarioConfig }>()
const store = useTwinStore()
const KINDS = ['truck', 'train'] as const
const num = (n: number): string => store.fmt.number(n, 0)
const percent = (n: number, of: number): string => t('info.percent', { n: num(of === 0 ? 0 : (100 * n) / of) })
const time = (s: number): string => store.fmt.shortClock(store.choice.startDateTime, s).time

const work = computed(() => landWork(props.book, props.land, gateForecast(props.book, props.config, 12).slots.filter((s) => s.fromS < props.book.nowS + (HOURS_AHEAD + 1) * 3600)))
const visits = computed(() => visitsWithTrain(props.book, props.land.trains))
const shuttles = computed(() => props.book.handover?.carriers.length ?? 0)
const visitMin = (s: number | null): string => (s === null ? '–' : t('gatehouse.minutes', { n: num(s / 60) }))

const lead = computed((): string => {
  const { lastHour, train } = work.value
  const name = train ? trainName(train.id, props.config) : ''
  const now = lastHour.train > 0 ? t('gatehouse.land.lead.train', { n: num(lastHour.train), of: num(lastHour.all), all: num(shuttles.value) }) : t('gatehouse.land.lead.trucks', { of: num(lastHour.all), all: num(shuttles.value) })
  if (!train) return now
  return `${now} ${train.comesS === null ? t('gatehouse.land.lead.left', { name, n: num(train.left), of: num(train.of) }) : t('gatehouse.land.lead.next', { name, time: trainClock(store.fmt, store.choice.startDateTime, train.comesS, props.book.nowS), of: num(train.of) })}`
})

const total = (h: LandHour): number => h.done.truck + h.done.train + h.due.truck + h.due.train
const top = computed(() => Math.max(1, work.value.most ?? 0, ...work.value.hours.map(total)))
const height = (n: number): string => `${(100 * n) / top.value}%`
/** From the ground up. */
const parts = (h: LandHour) => (['done', 'due'] as const).flatMap((when) => KINDS.map((by) => ({ id: `${when}-${by}`, by, when, n: h[when][by] }))).filter((p) => p.n >= 0.5)
const barTitle = (h: LandHour): string =>
  t('gatehouse.land.bar', { from: time(h.fromS), to: time(h.fromS + 3600), truck: num(h.done.truck + h.due.truck), train: num(h.done.train + h.due.train) })
const importRows = computed(() => KINDS.map((by) => ({ by, ...props.land.imports[by], all: props.land.imports[by].here + props.land.imports[by].onShips })))
const importsAll = computed(() => importRows.value.reduce((n, r) => n + r.all, 0))
</script>

<template>
  <div
    class="land"
    data-testid="tt-gate-land"
  >
    <p
      class="lead"
      data-testid="tt-gate-land-lead"
    >
      {{ lead }}
    </p>

    <section>
      <h3>{{ t('gatehouse.land.hours', { n: num(shuttles) }) }}</h3>
      <ul class="legend">
        <li
          v-for="k in KINDS"
          :key="k"
        >
          <span
            class="swatch"
            :class="`box-by-${k}`"
          />{{ t(`gatehouse.land.for.${k}`) }}
        </li>
        <li>
          <span class="swatch pale box-by-truck" /><span class="swatch pale box-by-train" />{{ t(book.booked ? 'gatehouse.land.booked' : 'gatehouse.land.expected') }}
        </li>
        <li v-if="work.most !== null">
          <span class="most-key" />{{ t('gatehouse.land.most', { n: num(work.most) }) }}
        </li>
      </ul>
      <div
        class="chart"
        data-testid="tt-gate-land-hours"
      >
        <span
          v-if="work.most !== null"
          class="most"
          :style="{ bottom: height(work.most) }"
        />
        <div
          v-for="(h, i) in work.hours"
          :key="h.fromS"
          class="hour"
          :class="{ now: i === work.now }"
          role="img"
          :aria-label="barTitle(h)"
          :title="barTitle(h)"
        >
          <span class="value">{{ num(total(h)) }}</span>
          <i
            v-for="p in parts(h).reverse()"
            :key="p.id"
            :class="[`box-by-${p.by}`, { pale: p.when === 'due' }]"
            :style="{ height: height(p.n) }"
          />
        </div>
      </div>
      <div
        class="ticks"
        aria-hidden="true"
      >
        <span
          v-for="(h, i) in work.hours"
          :key="h.fromS"
          :class="{ now: i === work.now }"
        >{{ i === work.now ? t('info.now') : time(h.fromS) }}</span>
      </div>
    </section>

    <GatePlaces
      v-if="book.handover"
      :now="book.handover"
      :now-s="book.nowS"
    />

    <div class="pair">
      <section data-testid="tt-gate-land-imports">
        <h3>{{ t('gatehouse.land.imports') }}</h3>
        <table>
          <thead>
            <tr>
              <th />
              <th
                v-for="c in (['here', 'onShips', 'all', 'share'] as const)"
                :key="c"
                scope="col"
              >
                {{ t(`gatehouse.land.imports.${c}`) }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="r in importRows"
              :key="r.by"
            >
              <th scope="row">
                <span
                  class="swatch"
                  :class="`box-by-${r.by}`"
                />{{ t(`info.train.by.${r.by}`) }}
              </th>
              <td>{{ num(r.here) }}</td>
              <td>{{ num(r.onShips) }}</td>
              <td>{{ num(r.all) }}</td>
              <td>{{ percent(r.all, importsAll) }}</td>
            </tr>
          </tbody>
        </table>
        <p class="muted">
          {{ t('gatehouse.land.imports.note') }}
        </p>
      </section>
      <section data-testid="tt-gate-land-visits">
        <h3>{{ t('gatehouse.land.visits') }}</h3>
        <table>
          <tbody>
            <tr>
              <th scope="row">
                {{ t('gatehouse.land.visits.with') }}
              </th>
              <td>{{ visitMin(visits.withTrain) }}</td>
            </tr>
            <tr>
              <th scope="row">
                {{ t('gatehouse.land.visits.without') }}
              </th>
              <td>{{ visitMin(visits.without) }}</td>
            </tr>
          </tbody>
        </table>
        <p class="muted">
          {{ t('gatehouse.land.visits.note') }}
          <InfoLink
            :to="{ page: 'trains' }"
            from="gate"
          >
            {{ t('gatehouse.land.trains') }}
          </InfoLink>
        </p>
      </section>
    </div>
  </div>
</template>

<style scoped>
.land,
.land section {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
}

.land {
  gap: 1.25rem;
}

p,
h3 {
  margin: 0;
}

.lead {
  font-size: 1.05rem;
  font-weight: 600;
  line-height: 1.4;
  text-wrap: pretty;
}

h3 {
  font-size: var(--tt-text-md);
  font-weight: 700;
}

.muted {
  color: var(--tt-text-muted);
  font-size: var(--tt-text-sm);
}

.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem 1.1rem;
  margin: 0;
  padding: 0;
  color: var(--tt-text-muted);
  list-style: none;
}

.swatch {
  display: inline-block;
  width: 0.75rem;
  height: 0.75rem;
  margin-right: 0.4rem;
  border-radius: 2px;
  background: var(--box);
  vertical-align: -0.08em;
}

.swatch.pale + .swatch.pale {
  margin-left: -0.25rem;
}

.pale {
  opacity: 0.45;
}

.most-key {
  display: inline-block;
  width: 1.3rem;
  margin-right: 0.4rem;
  border-top: 2px dashed var(--tt-danger);
  vertical-align: middle;
}

.chart {
  position: relative;
  display: flex;
  height: 9rem;
  margin-top: 1.4rem;
  gap: 4px;
  border-bottom: 1px solid var(--tt-border-strong);
}

.most {
  position: absolute;
  z-index: 1;
  right: 0;
  left: 0;
  border-top: 2px dashed var(--tt-danger);
}

.hour {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  height: 100%;
  justify-content: flex-end;
}

.hour i {
  flex: none;
  background: var(--box);
}

.hour .value + i {
  border-radius: 3px 3px 0 0;
}

.value {
  height: 0;
  margin: 0 0 1.3rem;
  font-size: var(--tt-text-sm);
  font-variant-numeric: tabular-nums;
  text-align: center;
}

.hour .value {
  z-index: 2;
  margin-bottom: 0;
  transform: translateY(-1.25rem);
}

.ticks {
  display: flex;
  gap: 4px;
  color: var(--tt-text-muted);
  font-size: var(--tt-text-sm);
}

.ticks span {
  flex: 1;
  min-width: 0;
  text-align: center;
  white-space: nowrap;
}

.ticks .now {
  color: var(--tt-text);
  font-weight: 700;
}

.pair {
  display: grid;
  gap: 1.25rem;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 19rem), 1fr));
}

table {
  width: 100%;
  border-collapse: collapse;
}

th,
td {
  padding: 0.4rem 0.3rem;
  border-bottom: 1px solid var(--tt-border);
  font-weight: 400;
  text-align: right;
}

thead th {
  color: var(--tt-text-muted);
  font-size: var(--tt-text-sm);
}

tbody th {
  text-align: left;
}

td {
  font-variant-numeric: tabular-nums;
}

@media (max-width: 720px) {
  .ticks span:nth-child(even):not(.now) {
    visibility: hidden;
  }
}
</style>
