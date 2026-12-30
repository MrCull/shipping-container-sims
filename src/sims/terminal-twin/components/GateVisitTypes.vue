<script setup lang="ts">
/**
 * Visit types in the gatehouse panel: trucks per hour as bars coloured by drop off, collect or both, and with a second
 * choice also by empty or laden. Hours gone by show the trucks that came, hours ahead the forecast, with a line at now.
 * A hue is a visit type everywhere here; stripes are empty boxes. All counting is in `modules/gateVisitTypes.ts`.
 */
import { computed, ref } from 'vue'
import SortHeader from './info/SortHeader.vue'
import {
  gateVisits,
  partOf,
  sortVisits,
  trucksOf,
  VISIT_PARTS,
  VISIT_PERIODS,
  VISIT_SPLITS,
  type VisitColumn,
  type VisitCount,
  type VisitHour,
  type VisitPart,
  type VisitPeriod,
  type VisitSplit,
} from '../modules/gateVisitTypes'
import type { GateBook } from '../modules/gateBookings'
import type { TableSort } from '../modules/tableSort'
import type { ScenarioConfig } from '../scenario/types'
import { useTwinStore } from '../store/twinStore'
import { t } from '../i18n/messages'

const props = defineProps<{ book: GateBook; config: ScenarioConfig }>()
const store = useTwinStore()

const CHART_PX = 170

const split = ref<VisitSplit>('visit')
const period = ref<VisitPeriod>('around')
const visits = computed(() => gateVisits(props.book, props.config, period.value))
const parts = computed(() => VISIT_PARTS[split.value])

const num = (n: number): string => store.fmt.number(n, 0)
const clockAt = (s: number) => store.fmt.shortClock(store.choice.startDateTime, s)
/** The time of day, with the weekday when it is not today's. */
function clockText(s: number): string {
  const c = clockAt(s)
  return c.day === clockAt(props.book.nowS).day ? c.time : `${c.day} ${c.time}`
}
const hourText = (h: VisitHour): string => t('gatehouse.slot', { from: clockText(h.fromS), to: clockAt(h.toS).time })
const partText = (p: VisitPart): string => t(`gatehouse.visits.${p}`)
/** Without bookings the trucks to come are an estimate, and so is every sum with them in it. */
const estimate = (c: VisitCount): boolean => !props.book.booked && c.due > 0
const trucksText = (c: VisitCount): string => t(estimate(c) ? 'gatehouse.forecast.about' : 'gatehouse.forecast.trucks', { n: num(trucksOf(c)) })
const percent = (p: VisitPart): string => {
  const all = trucksOf(visits.value.total)
  return all > 0 ? t('gatehouse.visits.percent', { n: num((100 * partOf(visits.value.total, p)) / all) }) : ''
}

const top = computed(() => Math.max(1, ...visits.value.hours.map(trucksOf)))
const px = (n: number): number => (n / top.value) * CHART_PX
const ticks = computed(() => {
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500].find((s) => s * 4 >= top.value) ?? Math.ceil(top.value / 4)
  return Array.from({ length: Math.floor(top.value / step) + 1 }, (_, i) => i * step)
})
/** The line between the trucks that came and the ones to come, as a share of the width (null: only one kind is shown). */
const nowAt = computed(() => {
  const { hours, nowHour } = visits.value
  if (hours.length < 2 || period.value !== 'around') return null
  return ((nowHour - hours[0].hour + (props.book.nowS / 3600 - nowHour)) / hours.length) * 100
})

/** The hour spelled out under the chart: the one tapped, else the busiest. */
const tapped = ref<number | null>(null)
const picked = computed(() => visits.value.hours.find((h) => h.hour === tapped.value) ?? visits.value.peak)
const pickedNote = computed(() => {
  const h = picked.value
  if (!h || h.came === 0 || h.due === 0) return ''
  return t('gatehouse.visits.partly', { came: num(h.came), due: num(h.due) })
})
const barLabel = (h: VisitHour): string => `${hourText(h)}: ${trucksText(h)}. ${parts.value.map((p) => `${partText(p)} ${num(partOf(h, p))}`).join(', ')}`

const notes = computed(() =>
  [t('gatehouse.forecast.hint'), split.value === 'box' ? t('gatehouse.visits.bothLaden') : '', estimate(visits.value.total) ? t('gatehouse.visits.estimate') : ''].filter(Boolean).join(' '),
)

const columns = computed<VisitColumn[]>(() => ['time', 'trucks', ...parts.value])
const sort = ref<TableSort<VisitColumn>>({ column: 'time', down: false })
const rows = computed(() => sortVisits(visits.value.hours, sort.value.column, sort.value.down))
const columnText = (c: VisitColumn): string => (c === 'time' ? t('gatehouse.forecast.col.time') : c === 'trucks' ? t('gatehouse.col.trucks') : partText(c))
const cell = (h: VisitCount, c: VisitColumn): string => (c === 'time' ? '' : num(c === 'trucks' ? trucksOf(h) : partOf(h, c)))
function setSplit(s: VisitSplit): void {
  split.value = s
  if (!columns.value.includes(sort.value.column)) sort.value = { column: 'time', down: false }
}
</script>

<template>
  <div
    class="visits"
    data-testid="tt-gate-visits"
  >
    <div class="choices">
      <div
        class="choice"
        role="radiogroup"
        :aria-label="t('gatehouse.visits.split')"
      >
        <span class="muted">{{ t('gatehouse.visits.split') }}</span>
        <button
          v-for="s in VISIT_SPLITS"
          :key="s"
          type="button"
          role="radio"
          :class="{ active: split === s }"
          :aria-checked="split === s"
          :data-testid="`tt-gate-visits-split-${s}`"
          @click="setSplit(s)"
        >
          {{ t(`gatehouse.visits.split.${s}`) }}
        </button>
      </div>
      <div
        class="choice"
        role="radiogroup"
        :aria-label="t('gatehouse.visits.period')"
      >
        <span class="muted">{{ t('gatehouse.visits.period') }}</span>
        <button
          v-for="p in VISIT_PERIODS"
          :key="p"
          type="button"
          role="radio"
          :class="{ active: period === p }"
          :aria-checked="period === p"
          :data-testid="`tt-gate-visits-period-${p}`"
          @click="period = p"
        >
          {{ t(`gatehouse.visits.period.${p}`) }}
        </button>
      </div>
    </div>

    <h3>{{ t('gatehouse.visits.title') }}</h3>
    <ul
      class="legend"
      data-testid="tt-gate-visits-legend"
    >
      <li
        v-for="p in parts"
        :key="p"
      >
        <span
          class="swatch"
          :class="`v-${p}`"
        />{{ partText(p) }}
        <strong>{{ num(partOf(visits.total, p)) }}</strong> {{ percent(p) }}
      </li>
    </ul>

    <p
      v-if="visits.peak === null"
      class="muted"
    >
      {{ t('gatehouse.visits.none') }}
    </p>
    <template v-else>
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
        <div class="plot">
          <span
            v-for="k in ticks"
            :key="k"
            class="grid"
            :style="{ top: `${CHART_PX - px(k)}px` }"
          />
          <button
            v-for="h in visits.hours"
            :key="h.hour"
            type="button"
            class="slot"
            :class="{ picked: picked?.hour === h.hour }"
            :aria-pressed="picked?.hour === h.hour"
            :title="barLabel(h)"
            :aria-label="barLabel(h)"
            :data-testid="`tt-gate-visits-bar-${h.hour}`"
            @click="tapped = h.hour"
          >
            <span
              class="column"
              :style="{ height: `${CHART_PX}px` }"
            >
              <span
                v-for="p in parts.filter((k) => partOf(h, k) > 0)"
                :key="p"
                class="part"
                :class="`v-${p}`"
                :style="{ height: `${px(partOf(h, p))}px` }"
              />
              <span
                v-if="trucksOf(h) >= 0.5"
                class="value"
                :style="{ bottom: `${px(trucksOf(h))}px` }"
              >{{ num(trucksOf(h)) }}</span>
            </span>
            <span
              class="tick"
              :class="{ long: clockAt(h.fromS).time.length > 5 }"
            ><span>{{ clockAt(h.fromS).time }}</span></span>
          </button>
          <span
            v-if="nowAt !== null"
            class="now"
            :style="{ left: `${nowAt}%`, height: `${CHART_PX + 22}px` }"
            data-testid="tt-gate-visits-now"
          >
            <span class="side before">‹ {{ t('gatehouse.visits.came') }}</span>
            <span class="side after">{{ t(book.booked ? 'gatehouse.visits.booked' : 'gatehouse.visits.expected') }} ›</span>
          </span>
        </div>
      </div>
      <div
        v-if="picked"
        class="detail"
        data-testid="tt-gate-visits-picked"
      >
        <strong>{{ hourText(picked) }}: {{ trucksText(picked) }}</strong>
        <span class="muted">{{ pickedNote }}</span>
        <dl>
          <div
            v-for="p in parts"
            :key="p"
          >
            <dt>
              <span
                class="swatch"
                :class="`v-${p}`"
              />{{ partText(p) }}
            </dt>
            <dd>{{ num(partOf(picked, p)) }}</dd>
          </div>
        </dl>
      </div>
      <p class="muted">
        {{ notes }}
      </p>

      <div class="scroll">
        <table data-testid="tt-gate-visits-table">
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
              v-for="h in rows"
              :key="h.hour"
              :class="{ picked: picked?.hour === h.hour }"
              :data-hour="h.hour"
            >
              <td
                v-for="c in columns"
                :key="c"
                :class="{ sorted: c === sort.column }"
              >
                {{ c === 'time' ? hourText(h) : cell(h, c) }}
              </td>
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <td
                v-for="c in columns"
                :key="c"
              >
                {{ c === 'time' ? t('gatehouse.forecast.all') : cell(visits.total, c) }}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </template>
  </div>
</template>

<style scoped>
.visits {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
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

.choices {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 0.75rem;
}

.choice {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  background: var(--tt-control);
  border-radius: var(--tt-radius);
}

.choice .muted {
  padding: 0 0.5rem;
}

.choice button {
  min-height: 2.2rem;
  padding: 0.35rem 0.7rem;
  background: none;
  border: none;
  border-radius: var(--tt-radius-sm);
  color: var(--tt-text-muted);
  font: inherit;
  font-weight: 600;
}

.choice button:hover {
  color: var(--tt-text);
}

.choice .active,
.choice .active:hover {
  background: var(--tt-accent);
  color: var(--tt-on-accent);
}

.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem 1.4rem;
  margin: 0;
  padding: 0;
  color: var(--tt-text-muted);
  list-style: none;
}

.legend strong {
  color: var(--tt-text);
  font-variant-numeric: tabular-nums;
}

.swatch {
  display: inline-block;
  width: 0.8rem;
  height: 0.8rem;
  margin-right: 0.4rem;
  border-radius: 2px;
  vertical-align: -0.08em;
}

/* One hue per visit type: the export and import colours of the yard, and one between them for both. Stripes: empty box. */
.v-drop,
.v-dropExport,
.v-dropEmpty {
  --visit: var(--tt-box-export);
}

.v-both,
.v-dual {
  --visit: var(--tt-data-4);
}

.v-collect,
.v-pickImport,
.v-pickEmpty {
  --visit: var(--tt-box-import);
}

.part,
.swatch {
  background: var(--visit);
}

.v-dropEmpty,
.v-pickEmpty {
  background: repeating-linear-gradient(45deg, var(--visit) 0 2px, transparent 2px 5px);
  box-shadow: inset 0 0 0 1.5px var(--visit);
}

.chart {
  display: flex;
  gap: 0.4rem;
  padding-top: 2rem;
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

.grid {
  position: absolute;
  left: 0;
  right: 0;
  border-top: 1px solid var(--tt-hairline);
  pointer-events: none;
}

.slot {
  flex: 1 1 0;
  min-width: 0;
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
  display: flex;
  flex-direction: column-reverse;
  align-items: center;
}

.part {
  box-sizing: border-box;
  flex: none;
  width: min(28px, calc(100% - 2px));
  border-top: 1px solid var(--tt-surface);
  background-clip: padding-box;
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

/* Every bar has its hour: across where the bar is wide enough for it, else turned upright. */
.tick {
  display: flex;
  justify-content: center;
  width: 100%;
  margin: 0.25rem 0;
  container-type: inline-size;
  font-size: var(--tt-text-xs);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.tick > span {
  line-height: 1.2;
}

@container (max-width: 2rem) {
  .tick > span {
    writing-mode: vertical-rl;
    transform: rotate(180deg);
  }
}

@container (max-width: 3.3rem) {
  .long > span {
    writing-mode: vertical-rl;
    transform: rotate(180deg);
  }
}

/* Now: the trucks that came on the left of the line, the ones to come on the right. */
.now {
  position: absolute;
  top: -22px;
  width: 0;
  border-left: 1.5px dashed var(--tt-text-muted);
  pointer-events: none;
}

.side {
  position: absolute;
  top: -0.6rem;
  color: var(--tt-text-muted);
  font-size: var(--tt-text-xs);
  font-weight: 650;
  line-height: 1.2;
  white-space: nowrap;
}

.before {
  right: 0.4rem;
}

.after {
  left: 0.4rem;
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

.detail > strong {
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

@media (max-width: 720px) {
  .choice {
    flex: 1 0 100%;
    box-sizing: border-box;
  }

  .choice button {
    flex: 1;
    padding-inline: 0.3rem;
  }

  .choice .muted {
    display: none;
  }

  .value {
    font-size: 0.6rem;
  }
}
</style>
