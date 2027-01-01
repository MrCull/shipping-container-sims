<script setup lang="ts">
/**
 * The forecast in the gatehouse panel: how many trucks are still to come, as three figures, a chart per slot and a table
 * that sorts by any column. Bookings are counted; without a booking system it is an estimate with its likely range.
 * All counting is in `modules/gateForecast.ts`.
 */
import { computed, ref } from 'vue'
import SortHeader from './info/SortHeader.vue'
import { FORECAST_HOURS, FORECAST_JOBS, gateForecast, sortForecast, type ForecastColumn, type ForecastHours, type ForecastSlot, type TruckCount } from '../modules/gateForecast'
import type { GateBook } from '../modules/gateBookings'
import type { TableSort } from '../modules/tableSort'
import type { ScenarioConfig } from '../scenario/types'
import { useTwinStore } from '../store/twinStore'
import { t, tCount, type MessageKey } from '../i18n/messages'

const props = defineProps<{ book: GateBook; config: ScenarioConfig }>()
/** List the trucks booked in this slot. */
defineEmits<{ slot: [slot: number] }>()
const store = useTwinStore()

const CHART_PX = 150
/** With more bars than this only the highest carries its number. */
const LABELLED_BARS = 24
/** The same on a phone. */
const PHONE_LABELLED_BARS = 12

const hours = ref<ForecastHours>(12)
const forecast = computed(() => gateForecast(props.book, props.config, hours.value))
const booked = computed(() => forecast.value.booked)

const num = (n: number): string => store.fmt.number(n, 0)
const clockAt = (s: number) => store.fmt.shortClock(store.choice.startDateTime, s)
/** The time of day, with the weekday when it is not today's. */
function clockText(s: number): string {
  const c = clockAt(s)
  return c.day === clockAt(props.book.nowS).day ? c.time : `${c.day} ${c.time}`
}
const slotText = (s: ForecastSlot): string => t('gatehouse.slot', { from: s.slot === props.book.nowSlot ? t('gatehouse.now') : clockText(s.fromS), to: clockAt(s.toS).time })
const trucksText = (n: number): string => tCount(booked.value ? 'gatehouse.forecast.trucks' : 'gatehouse.forecast.about', n, { n: num(n) })
const rangeText = (c: TruckCount): string => (c.range ? t('gatehouse.forecast.range', { low: num(c.range.low), high: num(c.range.high) }) : '')

const facts = computed(() => {
  const f = forecast.value
  const out = [{ id: 'hour', label: t('gatehouse.forecast.nextHour'), value: trucksText(f.nextHour) }]
  const last = f.slots[f.slots.length - 1]
  if (last) out.push({ id: 'total', label: t('gatehouse.forecast.until', { time: clockText(last.toS) }), value: trucksText(f.total.trucks) })
  if (f.peak) out.push({ id: 'peak', label: t('gatehouse.forecast.peak', { slot: slotText(f.peak) }), value: trucksText(f.peak.trucks) })
  return out
})

/** The limit is drawn where trucks book against it; an estimate far below it would be squashed flat. */
const top = computed(() => Math.max(1, booked.value ? forecast.value.capPerSlot : 0, ...forecast.value.slots.map((s) => s.range?.high ?? s.trucks)))
const px = (n: number): number => (n / top.value) * CHART_PX
const ticks = computed(() => {
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500].find((s) => s * 4 >= top.value) ?? Math.ceil(top.value / 4)
  return Array.from({ length: Math.floor(top.value / step) + 1 }, (_, i) => i * step)
})
const labelled = (s: ForecastSlot): boolean => Math.round(s.trucks) > 0 && (forecast.value.slots.length <= LABELLED_BARS || s.slot === forecast.value.peak?.slot)
/** At most 12 times under the bars; a phone keeps every third of them. */
const tickEvery = computed(() => Math.max(1, Math.ceil(forecast.value.slots.length / 12)))
function tickText(s: ForecastSlot, i: number): string {
  if (i === 0) return t('gatehouse.now')
  if (i % tickEvery.value !== 0) return ''
  return clockAt(s.fromS).time
}
const barLabel = (s: ForecastSlot): string => `${slotText(s)}: ${trucksText(s.trucks)}${s.range ? ` (${rangeText(s)})` : ''}`
/** Where the bookings stop before the time asked for. */
const endText = computed(() => {
  const { slots } = forecast.value
  const last = slots[slots.length - 1]
  return booked.value && last && slots.length < Math.round((hours.value * 3600) / props.book.slotS) ? t('gatehouse.forecast.end', { time: clockText(last.toS) }) : ''
})

const columns = computed<ForecastColumn[]>(() => ['time', 'trucks', booked.value ? 'free' : 'range', ...FORECAST_JOBS])
const sort = ref<TableSort<ForecastColumn>>({ column: 'time', down: false })
const rows = computed(() => sortForecast(forecast.value.slots, sort.value.column, sort.value.down))
function columnText(c: ForecastColumn): string {
  if (c === 'time' || c === 'free' || c === 'range') return t(`gatehouse.forecast.col.${c}`)
  return c === 'trucks' ? t(booked.value ? 'gatehouse.forecast.col.booked' : 'gatehouse.forecast.col.expected') : t(`gatehouse.job.${c}` as MessageKey)
}
function cell(s: TruckCount & { free?: number | null }, c: ForecastColumn): string {
  if (c === 'time') return ''
  if (c === 'trucks') return num(s.trucks)
  if (c === 'free') return s.free == null ? '' : num(s.free)
  return c === 'range' ? rangeText(s) : num(s.jobs[c])
}

/** The slot spelled out under the chart: the one tapped, else the busiest. */
const tapped = ref<number | null>(null)
const picked = computed(() => forecast.value.slots.find((s) => s.slot === tapped.value) ?? forecast.value.peak)
const details = computed(() => {
  const s = picked.value
  if (!s) return []
  const jobs = FORECAST_JOBS.map((c) => ({ id: c as ForecastColumn, label: columnText(c), value: cell(s, c) }))
  const extra: ForecastColumn = booked.value ? 'free' : 'range'
  return [{ id: extra, label: columnText(extra), value: cell(s, extra) }, ...jobs]
})
</script>

<template>
  <div
    class="forecast"
    data-testid="tt-gate-forecast"
  >
    <div class="top">
      <p class="muted">
        {{ t(book.attendance ? 'gatehouse.forecast.note.stray' : booked ? 'gatehouse.forecast.note.booked' : 'gatehouse.forecast.note.expected') }}
      </p>
      <div
        class="hours"
        role="radiogroup"
        :aria-label="t('gatehouse.forecast.ahead')"
      >
        <span class="muted">{{ t('gatehouse.forecast.ahead') }}</span>
        <button
          v-for="h in FORECAST_HOURS"
          :key="h"
          type="button"
          role="radio"
          :class="{ active: hours === h }"
          :aria-checked="hours === h"
          :data-testid="`tt-gate-forecast-hours-${h}`"
          @click="hours = h"
        >
          {{ t('gatehouse.forecast.hours', { n: num(h) }) }}
        </button>
      </div>
    </div>

    <dl class="facts">
      <div
        v-for="f in facts"
        :key="f.id"
        :data-testid="`tt-gate-forecast-${f.id}`"
      >
        <dt>{{ f.label }}</dt>
        <dd>{{ f.value }}</dd>
      </div>
    </dl>

    <p
      v-if="forecast.peak === null"
      class="muted"
    >
      {{ t('gatehouse.forecast.none') }}
    </p>
    <template v-else>
      <section>
        <h3>{{ t(booked ? 'gatehouse.forecast.chart.booked' : 'gatehouse.forecast.chart.expected') }}</h3>
        <ul class="legend">
          <li><span class="swatch" />{{ t(booked ? 'gatehouse.forecast.key.booked' : 'gatehouse.forecast.key.expected') }}</li>
          <li v-if="booked">
            <span class="cap-key" />{{ t('gatehouse.cap', { n: num(forecast.capPerSlot) }) }}
          </li>
          <li v-else>
            <span class="range-key" />{{ t('gatehouse.forecast.key.range') }}
          </li>
        </ul>
        <div class="chart">
          <div
            class="y-axis"
            :style="{ height: `${CHART_PX}px` }"
            aria-hidden="true"
          >
            <span
              v-for="k in ticks"
              :key="k"
              :style="{ bottom: `${px(k)}px` }"
            >{{ num(k) }}</span>
          </div>
          <div
            class="plot"
            :class="{ crowded: forecast.slots.length > PHONE_LABELLED_BARS }"
            data-testid="tt-gate-forecast-chart"
          >
            <span
              v-for="k in ticks"
              :key="k"
              class="grid"
              :style="{ top: `${CHART_PX - px(k)}px` }"
            />
            <button
              v-for="(s, i) in forecast.slots"
              :key="s.slot"
              type="button"
              class="slot"
              :class="{ picked: picked?.slot === s.slot, peak: s.slot === forecast.peak?.slot }"
              :aria-pressed="picked?.slot === s.slot"
              :title="barLabel(s)"
              :aria-label="barLabel(s)"
              :data-testid="`tt-gate-forecast-bar-${s.slot}`"
              @click="tapped = s.slot"
            >
              <span
                class="column"
                :style="{ height: `${CHART_PX}px` }"
              >
                <span
                  v-if="s.trucks > 0"
                  class="bar"
                  :style="{ height: `${px(s.trucks)}px` }"
                />
                <span
                  v-if="s.range && s.range.high > 0"
                  class="range"
                  :style="{ bottom: `${px(s.range.low)}px`, height: `${px(s.range.high - s.range.low)}px` }"
                />
                <span
                  v-if="labelled(s)"
                  class="value"
                  :style="{ bottom: `${px(s.range?.high ?? s.trucks)}px` }"
                >{{ num(s.trucks) }}</span>
              </span>
              <span
                class="tick"
                :class="{ minor: i % (tickEvery * 3) !== 0 }"
              >{{ tickText(s, i) }}</span>
            </button>
            <span
              v-if="booked"
              class="cap"
              :style="{ top: `${CHART_PX - px(forecast.capPerSlot)}px` }"
            />
          </div>
        </div>
        <div
          v-if="picked"
          class="detail"
          data-testid="tt-gate-forecast-picked"
        >
          <strong>{{ slotText(picked) }}: {{ trucksText(picked.trucks) }}</strong>
          <button
            v-if="booked && picked.trucks > 0"
            type="button"
            class="link"
            data-testid="tt-gate-forecast-list"
            @click="$emit('slot', picked.slot)"
          >
            {{ t('gatehouse.forecast.list') }} ›
          </button>
          <dl>
            <div
              v-for="d in details"
              :key="d.id"
            >
              <dt>{{ d.label }}</dt>
              <dd>{{ d.value }}</dd>
            </div>
          </dl>
        </div>
        <p class="muted">
          {{ t('gatehouse.forecast.hint') }}
          <template v-if="!booked">
            {{ t('gatehouse.forecast.cap', { n: num(forecast.capPerSlot) }) }}
          </template>
          {{ endText }}
        </p>
      </section>

      <div class="scroll">
        <table data-testid="tt-gate-forecast-table">
          <thead>
            <tr>
              <SortHeader
                v-for="c in columns"
                :key="c"
                v-model="sort"
                :column="c"
                :label="columnText(c)"
                :names-up="['time']"
              />
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="s in rows"
              :key="s.slot"
              :class="{ picked: picked?.slot === s.slot }"
              :data-slot="s.slot"
            >
              <td
                v-for="c in columns"
                :key="c"
                :class="{ sorted: c === sort.column }"
              >
                <template v-if="c === 'time'">
                  <button
                    v-if="booked && s.trucks > 0"
                    type="button"
                    class="link"
                    :title="t('gatehouse.showGroup')"
                    @click="$emit('slot', s.slot)"
                  >
                    {{ slotText(s) }}
                  </button>
                  <template v-else>
                    {{ slotText(s) }}
                  </template>
                </template>
                <template v-else>
                  {{ cell(s, c) }}
                </template>
              </td>
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <td
                v-for="c in columns"
                :key="c"
              >
                {{ c === 'time' ? t('gatehouse.forecast.all') : cell(forecast.total, c) }}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </template>
  </div>
</template>

<style scoped>
.forecast,
section {
  display: flex;
  flex-direction: column;
  gap: 0.9rem;
}

section {
  gap: 0.55rem;
}

p,
h3 {
  margin: 0;
}

h3 {
  font-size: var(--tt-text-md);
  font-weight: 650;
}

.muted {
  color: var(--tt-text-muted);
}

.top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.6rem 1rem;
}

.top p {
  flex: 1 1 18rem;
}

.hours {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  background: var(--tt-control);
  border-radius: var(--tt-radius);
}

.hours .muted {
  padding: 0 0.5rem;
}

.hours button {
  min-height: 2.2rem;
  padding: 0.35rem 0.8rem;
  background: none;
  border: none;
  border-radius: var(--tt-radius-sm);
  color: var(--tt-text-muted);
  font: inherit;
  font-weight: 600;
}

.hours button:hover {
  color: var(--tt-text);
}

.hours .active,
.hours .active:hover {
  background: var(--tt-accent);
  color: var(--tt-on-accent);
}

.facts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
  gap: 0.5rem;
  margin: 0;
}

.facts div {
  padding: 0.6rem 0.9rem;
  background: var(--tt-surface-raised);
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius);
}

.facts dt {
  color: var(--tt-text-muted);
}

.facts dd {
  margin: 0;
  font-size: 1.35rem;
  font-weight: 700;
  letter-spacing: -0.03em;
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

.legend li {
  display: flex;
  align-items: center;
  gap: 0.4rem;
}

/* A truck that has not come looks the same here as in the other views. */
.swatch,
.bar {
  background: var(--tt-control-hover);
  box-shadow: inset 0 0 0 1px var(--tt-text-faint);
}

.swatch {
  width: 0.65rem;
  height: 0.65rem;
  border-radius: 2px;
}

.cap-key {
  width: 1.3rem;
  border-top: 1.5px dashed var(--tt-text-muted);
}

.range-key {
  width: 2px;
  height: 0.9rem;
  background: var(--tt-text);
}

.chart {
  display: flex;
  gap: 0.4rem;
  padding-top: 1.1rem;
}

.detail {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.4rem 1rem;
  padding: 0.6rem 0.9rem;
  background: var(--tt-accent-soft);
  border-radius: var(--tt-radius);
}

.detail strong {
  font-size: var(--tt-text-md);
}

.detail dl {
  display: flex;
  flex: 1 0 100%;
  flex-wrap: wrap;
  gap: 0.3rem 1.4rem;
  margin: 0;
}

.detail dl div {
  display: flex;
  gap: 0.4rem;
}

.detail dt {
  color: var(--tt-text-muted);
}

.detail dd {
  margin: 0;
  font-variant-numeric: tabular-nums;
  font-weight: 650;
}

.y-axis {
  position: relative;
  flex: 0 0 1.6rem;
  color: var(--tt-text-muted);
  font-size: var(--tt-text-xs);
  font-variant-numeric: tabular-nums;
}

.y-axis span {
  position: absolute;
  right: 0;
  line-height: 1;
  transform: translateY(50%);
}

.plot {
  position: relative;
  display: flex;
  flex: 1;
  min-width: 0;
}

.grid,
.cap {
  position: absolute;
  left: 0;
  right: 0;
  border-top: 1px solid var(--tt-hairline);
  pointer-events: none;
}

.cap {
  border-top: 1.5px dashed var(--tt-text-muted);
}

.slot {
  flex: 1 1 0;
  min-width: 0;
  max-width: 5rem;
  padding: 0;
  background: none;
  border: none;
  color: var(--tt-text-muted);
  font: inherit;
}

.slot:hover {
  background: var(--tt-control-hover);
}

.slot.picked,
tr.picked {
  background: var(--tt-accent-soft);
}

.column {
  position: relative;
  display: block;
}

.bar {
  position: absolute;
  bottom: 0;
  left: 50%;
  width: min(28px, calc(100% - 2px));
  border-radius: 4px 4px 0 0;
  transform: translateX(-50%);
}

.range {
  position: absolute;
  left: calc(50% - 1px);
  width: 2px;
  background: var(--tt-text);
}

.value {
  position: absolute;
  left: 50%;
  padding-bottom: 2px;
  color: var(--tt-text);
  font-size: var(--tt-text-xs);
  font-variant-numeric: tabular-nums;
  font-weight: 650;
  line-height: 1;
  transform: translateX(-50%);
}

.tick {
  display: flex;
  justify-content: center;
  width: 100%;
  height: 1.3rem;
  margin-top: 0.25rem;
  font-size: var(--tt-text-xs);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.scroll {
  overflow-x: auto;
  scrollbar-width: thin;
}

table {
  width: 100%;
  border-collapse: collapse;
}

th,
td {
  padding: 0.4rem 0.45rem;
  border-bottom: 1px solid var(--tt-hairline);
  font-variant-numeric: tabular-nums;
  text-align: right;
  white-space: nowrap;
}

th {
  padding-block: 0;
  white-space: normal;
  color: var(--tt-text-muted);
  font-weight: 600;
}

th:first-child,
td:first-child {
  text-align: left;
}

.sorted,
tfoot td {
  font-weight: 650;
}

.link {
  padding: 0;
  background: none;
  border: none;
  color: var(--tt-accent);
  font: inherit;
  text-align: left;
}

.link:hover {
  text-decoration: underline;
}

@media (max-width: 720px) {
  .hours {
    flex: 1;
  }

  .hours button {
    flex: 1;
    padding-inline: 0.3rem;
    white-space: nowrap;
  }

  .hours .muted {
    display: none;
  }

  .facts {
    grid-template-columns: 1fr;
    gap: 0.3rem;
  }

  .facts div {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    padding-block: 0.35rem;
  }

  .facts dd {
    font-size: 1.05rem;
  }

  .minor {
    visibility: hidden;
  }

  /* the bars are narrower than their numbers */
  .crowded .slot:not(.peak) .value {
    display: none;
  }
}
</style>
