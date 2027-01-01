<script setup lang="ts">
/**
 * Truck bookings, opened by clicking the gatehouse in 3D or from the bottom bar. Views of the same trucks: an
 * overview (how the gate is coping, where the trucks are, where their time goes, what stands out), where trains come what they and the trucks ask of the shuttles they share (`GateLand.vue`), a forecast of the trucks still to come (`GateForecast.vue`), the trucks per hour by visit type (`GateVisitTypes.vue`), a chart per time slot
 * with the queueing time under it, a breakdown by job, time slot, yard block or ship, and a list to filter, sort and
 * search. Figures, bars and findings open the list on their trucks; a truck that is here can be picked out in 3D. All
 * counting is in `modules/gateBookings.ts`; this only draws it. Refreshes once a second while open (never per frame).
 */
import { storeToRefs } from 'pinia'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import GatePlaces from './GatePlaces.vue'
import GateForecast from './GateForecast.vue'
import GateLand from './GateLand.vue'
import GateVisitTypes from './GateVisitTypes.vue'
import InfoLink from './info/InfoLink.vue'
import PanelBack from './info/PanelBack.vue'
import TtIcon from './ui/TtIcon.vue'
import { useFloatingPanel } from '../composables/useFloatingPanel'
import { ATTENDANCES } from '../engine'
import {
  ALL_TRUCKS,
  filterRows,
  gateInsights,
  gatePulse,
  GATE_GROUPS,
  GATE_PHASES,
  GATE_SORTS,
  GATE_STAGES,
  GATE_VIEWS,
  groupRows,
  meanVisit,
  sortRows,
  type GateFilter,
  type GateGroupBy,
  type GateInsight,
  type GatePhase,
  type GateRow,
  type GateSlot,
  type GateSort,
  type GateTotals,
} from '../modules/gateBookings'
import { gateForecast } from '../modules/gateForecast'
import { useTwinStore } from '../store/twinStore'
import { t, tCount, type MessageKey } from '../i18n/messages'

const store = useTwinStore()

const REFRESH_MS = 1000
const PAGE = 100
const CHART_PX = 170
const WAIT_PX = 80

const panelEl = ref<HTMLElement | null>(null)
const float = useFloatingPanel(panelEl, 'tt.gatehouse.panel')

const book = computed(() => store.gateBook)
const num = (n: number): string => store.fmt.number(n, 0)
const clockAt = (s: number) => store.fmt.shortClock(store.choice.startDateTime, s)
const day0 = computed(() => clockAt(book.value?.nowS ?? 0).day)

/** The time of day, with the weekday when it is not today's. */
function clockText(s: number): string {
  const c = clockAt(s)
  return c.day === day0.value ? c.time : `${c.day} ${c.time}`
}
const slotStart = (slot: number): string => clockText(slot * (book.value?.slotS ?? 0))
const slotText = (slot: number): string => t('gatehouse.slot', { from: slotStart(slot), to: clockAt((slot + 1) * (book.value?.slotS ?? 0)).time })
const jobText = (job: string): string => t(`gatehouse.job.${job}` as MessageKey)
const shipText = (id: string): string => store.config?.vessels.find((v) => v.id === id)?.name ?? id
function durText(s: number | null): string {
  if (s === null) return t('inspector.none')
  if (s > 0 && s < 30) return t('gatehouse.underMinute')
  const min = Math.round(s / 60)
  return min < 60 ? t('gatehouse.minutes', { n: num(min) }) : t('gatehouse.hours', { h: num(Math.floor(min / 60)), min: num(min % 60) })
}

function groupText(by: GateGroupBy, key: string | null): string {
  if (key === null) return t(by === 'block' ? 'gatehouse.group.unknown.block' : 'gatehouse.group.unknown.vessel')
  if (by === 'job') return jobText(key)
  if (by === 'slot') return slotText(Number(key))
  return by === 'vessel' ? shipText(key) : key
}

const note = computed(() => {
  const b = book.value
  if (!b) return ''
  return b.booked ? t('gatehouse.note.booked', { slot: num(b.slotS / 60), cap: num(b.capPerSlot ?? 0) }) : t('gatehouse.note.walkIn')
})

/** Trucks and trains share their shuttles only where trains come (#564). */
const views = computed(() => GATE_VIEWS.filter((v) => v !== 'land' || (store.config?.rail && store.config.landside?.handover)))
const stages = computed(() => GATE_STAGES.filter((s) => (s === 'absent' ? !!book.value?.attendance : book.value?.booked || s !== 'due')))
/** The stacked parts of a slot or a row, in the order trucks go through them, bottom first. */
const parts = (g: GateTotals) => (['gone', 'inside', 'gate', 'due', 'absent'] as const).map((stage) => ({ stage, n: g.stages[stage] })).filter((p) => p.n > 0)

/** Overview: how the gate is coping, in words and three figures. */
const pulse = computed(() => (book.value ? gatePulse(book.value) : null))
const pulseText = computed(() => {
  const p = pulse.value
  if (!p) return ''
  const time = durText(p.longestWaitS)
  const queue = p.waiting === 0 ? t('gatehouse.pulse.none') : p.waiting === 1 ? t('gatehouse.pulse.one', { time }) : t('gatehouse.pulse.waiting', { n: num(p.waiting), time })
  if (!p.forecast) return queue
  return `${queue} ${p.forecast.kind === 'growing' ? t('gatehouse.pulse.growing') : t('gatehouse.pulse.clearing', { time: durText(p.forecast.inS) })}`
})
const pulseFacts = computed(() => {
  const p = pulse.value
  if (!p) return []
  const out = [{ id: 'longest', label: t('gatehouse.pulse.longest'), value: durText(p.longestWaitS) }]
  if (p.paceH !== null) out.push({ id: 'pace', label: t((book.value?.nowS ?? 0) < 3600 ? 'gatehouse.pulse.paceEarly' : 'gatehouse.pulse.pace'), value: num(p.paceH) })
  if (p.dueNextH !== null) out.push({ id: 'due-next', label: t('gatehouse.pulse.due'), value: num(p.dueNextH) })
  return out
})
/** The parts of a visit; beside the gate (#577) trucks go to a place there, not to a block. */
const phaseText = (p: GatePhase): string => t(book.value?.handover && (p === 'in' || p === 'work') ? `gatehouse.phase.${p}.beside` : `gatehouse.phase.${p}`)
const visit = computed(() => (book.value ? meanVisit(book.value) : null))

/** Overview: what is on its way, leading to the forecast. */
const next = computed(() => {
  if (!book.value || !store.config) return null
  const f = gateForecast(book.value, store.config, 4)
  if (Math.round(f.total.trucks) === 0) return { title: t('gatehouse.next.none'), peak: '' }
  return {
    title: tCount(f.booked ? 'gatehouse.next.booked' : 'gatehouse.next.expected', f.total.trucks, { n: num(f.total.trucks) }),
    peak: f.peak ? t('gatehouse.next.peak', { slot: slotText(f.peak.slot), n: num(f.peak.trucks) }) : '',
  }
})

/** The findings, each with the trucks it is about. */
const insights = computed(() => (book.value ? gateInsights(book.value).map((i) => ({ id: i.id, ...insightText(i) })) : []))
function insightText(i: GateInsight): { title: string; text: string; warn: boolean; filter: Partial<GateFilter> } {
  const title = (p: Record<string, string>) => t(`gatehouse.insight.${i.id}`, p)
  const text = (p: Record<string, string>) => t(`gatehouse.insight.${i.id}.text`, p)
  switch (i.id) {
    case 'on-time':
      return { title: title({ pct: num(i.pct) }), text: i.late === 0 ? t('gatehouse.insight.on-time.none') : i.queued === i.late ? t('gatehouse.insight.on-time.all', { late: num(i.late) }) : text({ late: num(i.late), queued: num(i.queued) }), warn: i.pct < 80, filter: { stage: 'late' } }
    case 'swapped':
      return { title: title({ n: num(i.trucks) }), text: text({ of: num(i.of) }), warn: i.trucks * 5 > i.of, filter: { stage: 'swapped' } }
    case 'worst-slot':
      return { title: title({ slot: slotStart(i.slot) }), text: text({ time: durText(i.waitS) }), warn: true, filter: { group: { by: 'slot', key: String(i.slot) } } }
    case 'slow-block':
      return { title: title({ block: i.blockId }), text: text({ time: durText(i.insideS), mean: durText(i.meanS) }), warn: false, filter: { group: { by: 'block', key: i.blockId } } }
    case 'next-peak':
      return { title: title({ slot: slotStart(i.slot) }), text: text({ n: num(i.trucks) }), warn: false, filter: { group: { by: 'slot', key: String(i.slot) } } }
  }
}

const groupBy = ref<GateGroupBy>('job')
const groups = computed(() => (book.value ? groupRows(book.value.rows, groupBy.value) : []))
const groupMax = computed(() => Math.max(1, ...groups.value.map((g) => g.total)))

const { gateFilter: filter } = storeToRefs(store)
const sort = ref<GateSort>('now')
const limit = ref(PAGE)
watch([filter, sort], () => (limit.value = PAGE), { deep: true })
const listed = computed(() => (book.value && store.gateView === 'list' ? sortRows(filterRows(book.value.rows, filter.value), sort.value) : []))
const shown = computed(() => listed.value.slice(0, limit.value))
/** The longest visit on show fills the track, so the bars compare. */
const longestS = computed(() => Math.max(600, ...shown.value.map((r) => r.totalS ?? 0)))
const journeyText = (r: GateRow): string => (r.phases ? GATE_PHASES.filter((p) => r.phases![p] > 0).map((p) => `${phaseText(p)}: ${durText(r.phases![p])}`).join('\n') : '')

function showList(next: Partial<GateFilter>): void {
  filter.value = { ...ALL_TRUCKS, ...next }
  store.setGateView('list')
}
const canShow = (r: GateRow): boolean => r.truckId !== null && r.stage !== 'gone'

/** Slot charts: trucks with the cap as a dashed line, and under it the average queue, on the same slots. */
function scaleOf(max: number, heightPx: number, lines: number, steps: number[]) {
  const step = steps.find((s) => s * lines >= max) ?? Math.ceil(max / lines)
  return { px: (n: number): number => (n / max) * heightPx, ticks: Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step) }
}
const trucksScale = computed(() => scaleOf(Math.max(1, book.value?.capPerSlot ?? 0, ...(book.value?.slots.map((s) => s.total) ?? [])), CHART_PX, 4, [1, 2, 5, 10, 20, 25, 50, 100, 200, 500]))
const waitScale = computed(() => scaleOf(Math.max(10, ...(book.value?.slots.map((s) => (s.meanWaitS ?? 0) / 60) ?? [])), WAIT_PX, 2, [5, 10, 15, 30, 60, 120, 240, 480]))
/** Under the bars: "now", else every so many slots the time of day, or the weekday where a new day starts. */
function tickText(s: GateSlot): string {
  const b = book.value
  if (!b) return ''
  if (s.slot === b.nowSlot) return t('gatehouse.now')
  const everyS = Math.max(3 * 3600, b.slotS * 4)
  if (s.fromS % everyS !== 0 || Math.abs(s.slot - b.nowSlot) < 4) return ''
  return s.slot > 0 && clockAt(s.fromS).day !== clockAt(s.fromS - everyS).day ? clockAt(s.fromS).day : clockAt(s.fromS).time
}

const chartEl = ref<HTMLElement | null>(null)
watch(
  () => store.gateView === 'slots' && book.value !== null,
  async (is) => {
    if (!is) return
    await nextTick()
    const el = chartEl.value
    const now = el?.querySelector<HTMLElement>('.is-now')
    if (el && now) el.scrollLeft = Math.max(0, now.offsetLeft - el.clientWidth / 3)
  },
  { immediate: true },
)

const hovered = ref<{ slot: number; x: number; y: number } | null>(null)
const tip = computed(() => {
  const h = hovered.value
  const s = h && store.gateView === 'slots' && book.value?.slots[h.slot]
  if (!h || !s) return null
  return {
    title: slotText(s.slot),
    slot: s,
    style: { left: `${Math.min(h.x + 14, window.innerWidth - 230)}px`, top: `${Math.min(h.y + 14, window.innerHeight - 230)}px` },
  }
})
const slotLabel = (s: GateSlot): string =>
  [slotText(s.slot), ...stages.value.map((k) => `${t(`gatehouse.stage.${k}`)} ${num(s.stages[k])}`), `${t('gatehouse.col.wait')} ${durText(s.meanWaitS)}`].join(', ')

let timer: ReturnType<typeof setInterval> | null = null
onMounted(() => {
  timer = setInterval(() => {
    if (!store.busy) void store.refreshGatehouse()
  }, REFRESH_MS)
})
onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})
</script>

<template>
  <section
    ref="panelEl"
    class="gatehouse"
    :class="{ sized: float.resized.value }"
    :style="float.style.value"
    data-testid="tt-gatehouse"
    role="dialog"
    :aria-label="t('gatehouse.title')"
  >
    <header
      class="head"
      :title="t('panel.move')"
      v-on="float.handle"
    >
      <TtIcon
        class="grip"
        name="grip"
      />
      <PanelBack panel="gate" />
      <h2>
        <span class="up"><InfoLink
          :to="{ page: 'overview' }"
          from="gate"
          data-testid="tt-gate-dashboard"
        >{{ t('dashboard.title') }}</InfoLink> ›</span>
        {{ t('gatehouse.title') }}
      </h2>
      <div
        class="modes"
        role="radiogroup"
        :aria-label="t('gatehouse.view')"
      >
        <button
          v-for="v in views"
          :key="v"
          type="button"
          role="radio"
          class="mode"
          :class="{ active: store.gateView === v }"
          :aria-checked="store.gateView === v"
          :data-testid="`tt-gate-view-${v}`"
          @click="store.setGateView(v)"
        >
          {{ t(`gatehouse.view.${v}`) }}
        </button>
      </div>
      <button
        type="button"
        class="icon-btn"
        data-testid="tt-gatehouse-close"
        :title="t('gatehouse.close')"
        :aria-label="t('gatehouse.close')"
        @click="store.closeGatehouse()"
      >
        <TtIcon name="close" />
      </button>
    </header>

    <p
      v-if="!book"
      class="muted waiting"
    >
      {{ t('gatehouse.loading') }}
    </p>
    <div
      v-else
      class="content"
    >
      <template v-if="store.gateView === 'overview'">
        <div
          v-if="pulse"
          class="pulse"
          :class="`is-${pulse.state}`"
          data-testid="tt-gate-pulse"
          :data-state="pulse.state"
        >
          <TtIcon
            class="pulse-icon"
            :name="pulse.state === 'clear' ? 'check' : pulse.state === 'busy' ? 'clock' : 'alert'"
          />
          <div class="pulse-words">
            <h3>{{ t(`gatehouse.pulse.${pulse.state}`) }}</h3>
            <p>{{ pulseText }}</p>
          </div>
          <dl class="pulse-facts">
            <div
              v-for="f in pulseFacts"
              :key="f.id"
              :data-testid="`tt-gate-pulse-${f.id}`"
            >
              <dt>{{ f.label }}</dt>
              <dd>{{ f.value }}</dd>
            </div>
          </dl>
        </div>

        <button
          v-if="next"
          type="button"
          class="insight next"
          data-testid="tt-gate-next"
          @click="store.setGateView('forecast')"
        >
          <strong>{{ next.title }}</strong>
          <span>{{ next.peak }} <span class="go">{{ t('gatehouse.next.open') }} ›</span></span>
        </button>

        <div
          class="flow"
          role="group"
          :aria-label="t('gatehouse.flow')"
        >
          <button
            v-for="s in stages"
            :key="s"
            type="button"
            class="step"
            :class="`to-${s}`"
            :title="t('gatehouse.showGroup')"
            :data-testid="`tt-gate-fact-${s}`"
            @click="showList({ stage: s })"
          >
            <strong>{{ num(book.totals.stages[s]) }}</strong>
            <span>{{ t(`gatehouse.stage.${s}`) }}</span>
          </button>
        </div>

        <section
          v-if="book.attendance"
          class="block"
          data-testid="tt-gate-attendance"
        >
          <h3>
            {{ t('gatehouse.attendance') }}
            <span>{{ t('gatehouse.attendance.note') }}</span>
          </h3>
          <ul class="phase-key">
            <li
              v-for="a in ATTENDANCES"
              :key="a"
              :data-testid="`tt-gate-attendance-${a}`"
            >
              {{ t(`gatehouse.attendance.${a}`) }} <strong>{{ num(book.attendance[a]) }}</strong>
            </li>
          </ul>
          <p
            class="muted"
            data-testid="tt-gate-attendance-queue"
          >
            {{ t('gatehouse.attendance.queue', { missed: num(book.attendance.queueMissed), waiting: num(book.attendance.queueOverrun) }) }}
          </p>
        </section>

        <GatePlaces
          v-if="book.handover"
          class="block"
          :now="book.handover"
          :now-s="book.nowS"
        />

        <section class="block">
          <h3>
            {{ t('gatehouse.phases') }}
            <span>{{ visit ? t('gatehouse.phases.note', { n: num(visit.trucks), time: durText(visit.totalS) }) : t('gatehouse.phases.none') }}</span>
          </h3>
          <template v-if="visit">
            <p
              class="muted"
              data-testid="tt-gate-percentiles"
              :title="t('gatehouse.phases.percentilesHint')"
            >
              {{ t('gatehouse.phases.percentiles', { p50: durText(visit.p50S), p95: durText(visit.p95S) }) }}
            </p>
            <div
              class="phase-bar"
              aria-hidden="true"
            >
              <span
                v-for="p in GATE_PHASES"
                :key="p"
                :class="`ph-${p}`"
                :style="{ flexGrow: visit.phases[p] }"
              />
            </div>
            <ul
              class="phase-key"
              data-testid="tt-gate-phases"
            >
              <li
                v-for="p in GATE_PHASES"
                :key="p"
              >
                <span
                  class="swatch"
                  :class="`ph-${p}`"
                />{{ phaseText(p) }} <strong>{{ durText(visit.phases[p]) }}</strong>
              </li>
            </ul>
          </template>
        </section>

        <section
          v-if="insights.length > 0"
          class="block"
        >
          <h3>{{ t('gatehouse.insights') }}</h3>
          <div class="insights">
            <button
              v-for="i in insights"
              :key="i.id"
              type="button"
              class="insight"
              :class="{ warn: i.warn }"
              :title="t('gatehouse.showGroup')"
              :data-testid="`tt-gate-insight-${i.id}`"
              @click="showList(i.filter)"
            >
              <strong>{{ i.title }}</strong>
              <span>{{ i.text }}</span>
            </button>
          </div>
        </section>

        <p
          class="muted"
          data-testid="tt-gate-note"
        >
          {{ note }}
          <template v-if="book.moved > 0">
            <span :title="t('gatehouse.fact.movedHint')">{{ t('gatehouse.fact.moved') }}: {{ num(book.moved) }}.</span>
          </template>
          <template v-if="book.refused > 0">
            <span :title="t('gatehouse.fact.refusedHint')">{{ t('gatehouse.fact.refused') }}: {{ num(book.refused) }}.</span>
          </template>
          <template v-if="book.unbooked > 0">
            <span :title="t('gatehouse.fact.unbookedHint')">{{ t('gatehouse.fact.unbooked') }}: {{ num(book.unbooked) }}.</span>
          </template>
        </p>
      </template>

      <GateLand
        v-else-if="store.gateView === 'land' && store.config && book.land"
        :book="book"
        :land="book.land"
        :config="store.config"
      />

      <GateForecast
        v-else-if="store.gateView === 'forecast' && store.config"
        :book="book"
        :config="store.config"
        @slot="(slot) => showList({ stage: 'due', group: { by: 'slot', key: String(slot) } })"
      />

      <GateVisitTypes
        v-else-if="store.gateView === 'visits' && store.config"
        :book="book"
        :config="store.config"
      />

      <template v-else-if="store.gateView === 'slots'">
        <ul class="legend">
          <li
            v-for="s in stages"
            :key="s"
          >
            <span
              class="swatch"
              :class="`st-${s}`"
            />{{ t(`gatehouse.stage.${s}`) }}
          </li>
          <li v-if="book.capPerSlot !== null">
            <span class="cap-key" />{{ t('gatehouse.cap', { n: num(book.capPerSlot) }) }}
          </li>
        </ul>
        <div class="chart">
          <div
            class="y-axis"
            aria-hidden="true"
          >
            <div :style="{ height: `${CHART_PX}px` }">
              <span
                v-for="k in trucksScale.ticks"
                :key="k"
                :style="{ bottom: `${trucksScale.px(k)}px` }"
              >{{ num(k) }}</span>
            </div>
            <div
              class="second"
              :style="{ height: `${WAIT_PX}px` }"
            >
              <span
                v-for="k in waitScale.ticks"
                :key="k"
                :style="{ bottom: `${waitScale.px(k)}px` }"
              >{{ num(k) }}</span>
            </div>
          </div>
          <div class="chart-body">
            <h4>{{ t('gatehouse.chart.trucks') }}</h4>
            <h4
              class="second"
              :style="{ top: `${CHART_PX}px` }"
            >
              {{ t('gatehouse.chart.wait') }}
            </h4>
            <div
              ref="chartEl"
              class="chart-scroll"
              role="group"
              :aria-label="t('gatehouse.chart.trucks')"
              data-testid="tt-gate-chart"
              @mouseleave="hovered = null"
            >
              <div class="plot">
                <span
                  v-for="k in trucksScale.ticks"
                  :key="`t${k}`"
                  class="grid"
                  :style="{ top: `${CHART_PX - trucksScale.px(k)}px` }"
                />
                <span
                  v-for="k in waitScale.ticks"
                  :key="`w${k}`"
                  class="grid second"
                  :style="{ top: `${CHART_PX + WAIT_PX - waitScale.px(k)}px` }"
                />
                <button
                  v-for="s in book.slots"
                  :key="s.slot"
                  type="button"
                  class="slot"
                  :class="{ 'is-now': s.slot === book.nowSlot }"
                  :aria-label="slotLabel(s)"
                  :data-testid="`tt-gate-slot-${s.slot}`"
                  @mousemove="hovered = { slot: s.slot, x: $event.clientX, y: $event.clientY }"
                  @click="showList({ group: { by: 'slot', key: String(s.slot) } })"
                >
                  <span
                    class="stack"
                    :style="{ height: `${CHART_PX}px` }"
                  >
                    <span
                      v-for="p in parts(s)"
                      :key="p.stage"
                      :class="`st-${p.stage}`"
                      :style="{ height: `${trucksScale.px(p.n)}px` }"
                    />
                  </span>
                  <span
                    class="stack second"
                    :style="{ height: `${WAIT_PX}px` }"
                  >
                    <span
                      v-if="s.meanWaitS !== null"
                      class="ph-wait"
                      :style="{ height: `${waitScale.px(s.meanWaitS / 60)}px` }"
                    />
                  </span>
                  <span class="tick">{{ tickText(s) }}</span>
                </button>
                <span
                  v-if="book.capPerSlot !== null"
                  class="cap"
                  :style="{ top: `${CHART_PX - trucksScale.px(book.capPerSlot)}px` }"
                />
              </div>
            </div>
          </div>
        </div>
        <p class="muted">
          {{ t('gatehouse.chartHint') }}
        </p>
      </template>

      <template v-else-if="store.gateView === 'groups'">
        <div
          class="modes group-by"
          role="radiogroup"
          :aria-label="t('gatehouse.groupBy')"
        >
          <span class="muted">{{ t('gatehouse.groupBy') }}</span>
          <button
            v-for="g in GATE_GROUPS"
            :key="g"
            type="button"
            role="radio"
            class="mode"
            :class="{ active: groupBy === g }"
            :aria-checked="groupBy === g"
            :data-testid="`tt-gate-group-${g}`"
            @click="groupBy = g"
          >
            {{ t(`gatehouse.group.${g}`) }}
          </button>
        </div>
        <ul class="legend">
          <li
            v-for="s in stages"
            :key="s"
          >
            <span
              class="swatch"
              :class="`st-${s}`"
            />{{ t(`gatehouse.stage.${s}`) }}
          </li>
        </ul>
        <p
          v-if="groups.length === 0"
          class="muted"
        >
          {{ t('gatehouse.empty') }}
        </p>
        <div
          v-else
          class="scroll"
        >
          <table data-testid="tt-gate-groups">
            <thead>
              <tr>
                <th>{{ t(`gatehouse.group.${groupBy}`) }}</th>
                <th class="wide">
                  {{ t('gatehouse.col.trucks') }}
                </th>
                <th
                  v-for="s in stages"
                  :key="s"
                  class="n"
                >
                  {{ t(`gatehouse.stage.${s}`) }}
                </th>
                <th
                  v-if="book.booked"
                  class="n"
                  :title="t('gatehouse.fact.lateHint')"
                >
                  {{ t('gatehouse.fact.late') }}
                </th>
                <th
                  class="n"
                  :title="t('gatehouse.col.waitHint')"
                >
                  {{ t('gatehouse.col.wait') }}
                </th>
                <th
                  class="n"
                  :title="t('gatehouse.col.totalHint')"
                >
                  {{ t('gatehouse.col.total') }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="g in groups"
                :key="g.key ?? ''"
              >
                <td>
                  <button
                    type="button"
                    class="link"
                    :title="t('gatehouse.showGroup')"
                    @click="showList({ group: { by: groupBy, key: g.key } })"
                  >
                    {{ groupText(groupBy, g.key) }}
                  </button>
                </td>
                <td class="wide">
                  <span class="group-bar">
                    <span
                      class="track"
                      :style="{ width: `${(100 * g.total) / groupMax}%` }"
                      aria-hidden="true"
                    >
                      <span
                        v-for="p in parts(g)"
                        :key="p.stage"
                        :class="`st-${p.stage}`"
                        :style="{ flexGrow: p.n }"
                      />
                    </span>
                    <strong>{{ num(g.total) }}</strong>
                  </span>
                </td>
                <td
                  v-for="s in stages"
                  :key="s"
                  class="n"
                  :class="{ zero: g.stages[s] === 0 }"
                >
                  {{ num(g.stages[s]) }}
                </td>
                <td
                  v-if="book.booked"
                  class="n"
                  :class="{ zero: g.late === 0 }"
                >
                  {{ num(g.late) }}
                </td>
                <td class="n">
                  {{ durText(g.meanWaitS) }}
                </td>
                <td class="n">
                  {{ durText(g.meanTotalS) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>

      <template v-else>
        <div class="filters">
          <label>
            {{ t('gatehouse.filter.stage') }}
            <select
              v-model="filter.stage"
              data-testid="tt-gate-filter-stage"
            >
              <option value="all">{{ t('gatehouse.filter.all') }}</option>
              <option
                v-for="s in stages"
                :key="s"
                :value="s"
              >{{ t(`gatehouse.stage.${s}`) }}</option>
              <option
                v-if="book.booked"
                value="late"
              >{{ t('gatehouse.fact.late') }}</option>
              <template v-if="book.attendance">
                <option value="cameEarly">{{ t('gatehouse.attendance.early') }}</option>
                <option value="cameLate">{{ t('gatehouse.attendance.late') }}</option>
              </template>
              <option
                v-if="book.booked"
                value="swapped"
              >{{ t('gatehouse.swapped') }}</option>
            </select>
          </label>
          <label>
            {{ t('gatehouse.sort') }}
            <select
              v-model="sort"
              data-testid="tt-gate-sort"
            >
              <option
                v-for="k in GATE_SORTS"
                :key="k"
                :value="k"
              >{{ t(`gatehouse.sort.${k}`) }}</option>
            </select>
          </label>
          <input
            v-model="filter.text"
            type="search"
            data-testid="tt-gate-filter-text"
            :placeholder="t('gatehouse.filter.text')"
            :aria-label="t('gatehouse.filter.text')"
          >
          <button
            v-if="filter.group"
            type="button"
            class="chip"
            data-testid="tt-gate-filter-group"
            :title="t('gatehouse.filter.clear')"
            :aria-label="`${groupText(filter.group.by, filter.group.key)}. ${t('gatehouse.filter.clear')}`"
            @click="filter.group = null"
          >
            {{ groupText(filter.group.by, filter.group.key) }} <TtIcon name="close" />
          </button>
          <span
            class="muted count"
            data-testid="tt-gate-count"
          >{{ t('gatehouse.count', { shown: num(listed.length), total: num(book.rows.length) }) }}</span>
        </div>
        <ul class="legend">
          <li
            v-for="p in GATE_PHASES"
            :key="p"
          >
            <span
              class="swatch"
              :class="`ph-${p}`"
            />{{ phaseText(p) }}
          </li>
        </ul>
        <p
          v-if="listed.length === 0"
          class="muted"
        >
          {{ t(book.rows.length === 0 ? 'gatehouse.empty' : 'gatehouse.filter.none') }}
        </p>
        <div
          v-else
          class="scroll"
        >
          <table data-testid="tt-gate-list">
            <thead>
              <tr>
                <th v-if="book.booked">
                  {{ t('gatehouse.col.booking') }}
                </th>
                <th>{{ t('gatehouse.col.truck') }}</th>
                <th>{{ t('gatehouse.col.job') }}</th>
                <th>{{ t('gatehouse.col.stage') }}</th>
                <th class="n">
                  {{ t('gatehouse.col.arrived') }}
                </th>
                <th class="wide">
                  {{ t('gatehouse.col.journey') }}
                </th>
                <th>{{ t('gatehouse.col.block') }}</th>
                <th>{{ t('gatehouse.col.boxes') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="r in shown"
                :key="r.key"
                :data-stage="r.stage"
              >
                <td
                  v-if="book.booked"
                  :title="r.bookingId ? slotText(r.slot) : undefined"
                >
                  <template v-if="r.bookingId">
                    {{ slotStart(r.slot) }} <span class="muted">{{ r.bookingId }}</span>
                  </template>
                  <template v-else>
                    {{ t('gatehouse.fact.unbooked') }}
                  </template>
                </td>
                <td>
                  <button
                    v-if="canShow(r)"
                    type="button"
                    class="link"
                    :title="t('gatehouse.showTruck', { id: r.truckId as string })"
                    @click="store.select(r.truckId)"
                  >
                    {{ r.truckId }}
                  </button>
                  <template v-else>
                    {{ r.truckId ?? t('inspector.none') }}
                  </template>
                </td>
                <td>
                  {{ jobText(r.job) }}
                  <span
                    v-if="r.swapped"
                    class="tag"
                    :title="t('gatehouse.swappedHint')"
                  >{{ t('gatehouse.swapped') }}</span>
                </td>
                <td>
                  {{ t(`gatehouse.stage.${r.stage}`) }}
                  <span
                    v-if="r.late"
                    class="tag late"
                    :title="t('gatehouse.fact.lateHint')"
                  >{{ t('gatehouse.fact.late') }}</span>
                  <span
                    v-if="r.attendance === 'early' || r.attendance === 'late'"
                    class="tag"
                    :title="t(`gatehouse.attendance.hint.${r.attendance}`)"
                  >{{ t(`gatehouse.attendance.${r.attendance}`) }}</span>
                </td>
                <td class="n">
                  {{ r.arrivedS === null ? t('inspector.none') : clockText(r.arrivedS) }}
                </td>
                <td
                  class="wide"
                  :title="journeyText(r)"
                >
                  <span
                    v-if="r.phases && r.totalS !== null"
                    class="group-bar"
                  >
                    <span
                      class="track"
                      :style="{ width: `${(100 * r.totalS) / longestS}%` }"
                      aria-hidden="true"
                    >
                      <span
                        v-for="p in GATE_PHASES.filter((k) => r.phases![k] > 0)"
                        :key="p"
                        :class="`ph-${p}`"
                        :style="{ flexGrow: r.phases[p] }"
                      />
                    </span>
                    {{ durText(r.totalS) }}
                  </span>
                </td>
                <td>
                  <InfoLink
                    v-if="r.blockId"
                    :to="{ page: 'block', id: r.blockId }"
                    from="gate"
                  >
                    {{ r.blockId }}
                  </InfoLink>
                  <template v-else>
                    {{ t('inspector.none') }}
                  </template>
                </td>
                <td>{{ r.boxes.map((b) => b.containerId).join(', ') || t('inspector.none') }}</td>
              </tr>
            </tbody>
          </table>
          <button
            v-if="listed.length > limit"
            type="button"
            class="more"
            @click="limit += PAGE"
          >
            {{ t('gatehouse.more') }}
          </button>
        </div>
      </template>
    </div>

    <span
      class="resize-handle"
      :title="t('gatehouse.resize')"
      @pointerdown="float.startResize"
      @pointermove="float.moveResize"
      @pointerup="float.endResize"
      @pointercancel="float.endResize"
    />

    <div
      v-if="tip"
      class="tip"
      data-testid="tt-gate-tip"
      :style="tip.style"
    >
      <strong>{{ tip.title }}</strong>
      <dl>
        <template
          v-for="s in stages"
          :key="s"
        >
          <dt>
            <span
              class="swatch"
              :class="`st-${s}`"
            />{{ t(`gatehouse.stage.${s}`) }}
          </dt>
          <dd>{{ num(tip.slot.stages[s]) }}</dd>
        </template>
        <template v-if="book?.booked">
          <dt>{{ t('gatehouse.fact.late') }}</dt>
          <dd>{{ num(tip.slot.late) }}</dd>
        </template>
        <dt>{{ t('gatehouse.col.wait') }}</dt>
        <dd>{{ durText(tip.slot.meanWaitS) }}</dd>
      </dl>
    </div>
  </section>
</template>

<style scoped>
.gatehouse {
  position: absolute;
  top: 3.6rem;
  left: 0.9rem;
  z-index: 8;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  width: min(60rem, calc(100% - 1.8rem));
  max-width: calc(100% - 0.4rem);
  max-height: calc(100% - 12rem);
  overflow: hidden;
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-lg);
  background: var(--tt-panel-strong);
  box-shadow: var(--tt-shadow);
  color: var(--tt-text);
  font-size: var(--tt-text-sm);
  pointer-events: auto;
}

.gatehouse.sized {
  max-height: calc(100% - 0.4rem);
}

.head {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem 0.75rem;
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

h2 {
  flex: 1;
  font-size: 1.45rem;
  font-weight: 750;
  letter-spacing: -0.03em;
  line-height: 1.2;
}

.up {
  color: var(--tt-text-muted);
  font-size: 1.05rem;
  font-weight: 500;
  letter-spacing: 0;
}

.modes {
  flex: none;
  display: flex;
  gap: 2px;
  padding: 3px;
  background: var(--tt-control);
  border-radius: var(--tt-radius);
}

.group-by {
  flex-wrap: wrap;
  align-items: center;
  align-self: flex-start;
}

.group-by .muted {
  padding: 0 0.5rem;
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

.content {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 0.9rem;
  min-height: 0;
  padding: 0.15rem 1.15rem 1.15rem;
  overflow: auto;
  scrollbar-width: thin;
}

.content > * {
  flex: none;
}

h3 {
  margin: 0;
  font-size: var(--tt-text-md);
  font-weight: 650;
}

h3 span {
  margin-left: 0.4rem;
  color: var(--tt-text-muted);
  font-size: var(--tt-text-sm);
  font-weight: 400;
}

/* How the gate is coping: said in words, with the colour and the icon backing them up. */
.pulse {
  --tone: var(--tt-success);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.6rem 0.9rem;
  padding: 0.8rem 1rem;
  background: color-mix(in srgb, var(--tone) 11%, var(--tt-surface-raised));
  border: 1px solid color-mix(in srgb, var(--tone) 45%, var(--tt-border));
  border-radius: var(--tt-radius);
}

.pulse.is-busy {
  --tone: var(--tt-warn);
}

.pulse.is-backed-up {
  --tone: var(--tt-danger);
}

.pulse-icon {
  flex: none;
  color: var(--tone);
  font-size: 1.9rem;
}

.pulse-words {
  flex: 1 1 17rem;
}

.pulse h3 {
  font-size: 1.15rem;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.pulse p {
  margin: 0.15rem 0 0;
  color: var(--tt-text-muted);
}

.pulse-facts {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem 1.5rem;
  margin: 0;
}

.pulse-facts div {
  display: flex;
  flex-direction: column-reverse;
}

.pulse-facts dt {
  color: var(--tt-text-muted);
}

.pulse-facts dd {
  margin: 0;
  font-size: 1.35rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.03em;
  line-height: 1.15;
}

/* The way through the terminal, left to right, each stage pointing at the next. */
.flow {
  display: grid;
  grid-auto-columns: 1fr;
  grid-auto-flow: column;
  gap: 3px;
}

.step {
  --tone: var(--tt-data-done);
  --tip: 0.8rem;
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 0.55rem 1rem 0.6rem 1.5rem;
  background: color-mix(in srgb, var(--tone) 20%, var(--tt-surface-raised));
  border: none;
  clip-path: polygon(0 0, calc(100% - var(--tip)) 0, 100% 50%, calc(100% - var(--tip)) 100%, 0 100%, var(--tip) 50%);
  color: var(--tt-text);
  font: inherit;
  text-align: left;
}

.step:first-child {
  padding-left: 1rem;
  border-radius: var(--tt-radius) 0 0 var(--tt-radius);
  clip-path: polygon(0 0, calc(100% - var(--tip)) 0, 100% 50%, calc(100% - var(--tip)) 100%, 0 100%);
}

.step:hover {
  background: color-mix(in srgb, var(--tone) 34%, var(--tt-surface-raised));
}

.step strong {
  font-size: 1.6rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.03em;
  line-height: 1.15;
}

.to-due,
.to-absent {
  --tone: var(--tt-text-faint);
}

.to-gate {
  --tone: var(--tt-data-discharge);
}

.to-inside {
  --tone: var(--tt-data-load);
}

.block {
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
}

.phase-bar {
  display: flex;
  gap: 2px;
  height: 18px;
}

.phase-bar span {
  flex: 0 1 0;
  border-radius: 4px;
}

.phase-key {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem 1.4rem;
  margin: 0;
  padding: 0;
  color: var(--tt-text-muted);
  list-style: none;
}

.phase-key strong {
  margin-left: 0.25rem;
  color: var(--tt-text);
  font-variant-numeric: tabular-nums;
}

.insights {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(max(15rem, 34%), 1fr));
  gap: 0.5rem;
}

.insight {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
  padding: 0.55rem 0.8rem 0.6rem;
  background: var(--tt-surface-raised);
  border: 1px solid var(--tt-border);
  border-left: 3px solid var(--tt-accent);
  border-radius: var(--tt-radius-sm);
  color: var(--tt-text-muted);
  font: inherit;
  text-align: left;
}

.next {
  align-items: stretch;
}

.next .go {
  color: var(--tt-accent);
  font-weight: 600;
}

.insight.warn {
  border-left-color: var(--tt-warn);
}

.insight:hover {
  background: var(--tt-surface-hover);
}

.insight strong {
  color: var(--tt-text);
  font-size: var(--tt-text-md);
}

/* The parts of a visit. Queueing has the colour of the gate stage, the yard crane that of the terminal. */
.ph-wait {
  background: var(--tt-data-discharge);
}

.ph-in {
  background: var(--tt-data-5);
}

.ph-work {
  background: var(--tt-data-load);
}

.ph-out {
  background: var(--tt-data-done);
}

/* Stages: quiet once it is over, loudest where a truck waits, hollow while it has not come. */
.st-gone {
  background: var(--tt-data-done);
}

.st-inside {
  background: var(--tt-data-load);
}

.st-gate {
  background: var(--tt-data-discharge);
}

.st-due {
  background: var(--tt-control-hover);
  box-shadow: inset 0 0 0 1px var(--tt-text-faint);
}

.st-absent {
  background: repeating-linear-gradient(135deg, var(--tt-text-faint) 0 2px, transparent 2px 5px);
  box-shadow: inset 0 0 0 1px var(--tt-text-faint);
}

.swatch {
  display: inline-block;
  width: 0.65rem;
  height: 0.65rem;
  margin-right: 0.4rem;
  border-radius: 2px;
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
  text-align: left;
  white-space: nowrap;
}

th {
  color: var(--tt-text-muted);
  font-weight: 600;
}

.n {
  font-variant-numeric: tabular-nums;
  text-align: right;
}

.zero {
  color: var(--tt-text-faint);
}

.wide {
  width: 100%;
  min-width: 11rem;
}

.group-bar {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-variant-numeric: tabular-nums;
}

/* The number keeps its room beside the longest bar. */
.track {
  flex: 0 1 auto;
  display: flex;
  gap: 2px;
  min-width: 2px;
  height: 10px;
}

.track span {
  flex: 0 1 0;
  min-width: 1px;
  border-radius: 2px;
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
}

.cap-key {
  width: 1.3rem;
  margin-right: 0.4rem;
  border-top: 1.5px dashed var(--tt-text-muted);
}

.chart {
  display: flex;
  gap: 0.4rem;
}

.y-axis {
  flex: 0 0 1.6rem;
  margin-top: 1.6rem;
  color: var(--tt-text-muted);
  font-size: var(--tt-text-xs);
  font-variant-numeric: tabular-nums;
}

.y-axis div {
  position: relative;
}

/* The second chart stands this far under the first, with its title in the gap. */
.y-axis .second,
.stack.second,
.grid.second {
  margin-top: 2.4rem;
}

.chart-body {
  position: relative;
  flex: 1;
  min-width: 0;
}

.chart-body h4 {
  position: absolute;
  top: 0;
  left: 0;
  z-index: 1;
  margin: 0;
  font-size: var(--tt-text-sm);
  font-weight: 650;
  line-height: 1.2;
  pointer-events: none;
}

.chart-body h4.second {
  margin-top: 2.4rem;
}

.y-axis span {
  position: absolute;
  right: 0;
  line-height: 1;
  transform: translateY(50%);
}

.chart-scroll {
  padding-top: 1.6rem;
  overflow-x: auto;
  scrollbar-width: thin;
}

.plot {
  position: relative;
  display: flex;
  width: max-content;
  min-width: 100%;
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
  position: relative;
  flex: 1 0 14px;
  min-width: 0;
  max-width: 48px;
  padding: 0;
  background: none;
  border: none;
  color: var(--tt-text-muted);
  font: inherit;
}

.slot:hover {
  background: var(--tt-control-hover);
}

.slot.is-now {
  background: var(--tt-accent-soft);
}

.stack {
  display: flex;
  flex-direction: column-reverse;
  width: min(24px, calc(100% - 2px));
  margin: 0 auto;
}

.stack span {
  flex: none;
  box-sizing: border-box;
  border-top: 2px solid var(--tt-surface);
  background-clip: padding-box;
}

.stack span:last-child {
  border-radius: 4px 4px 0 0;
}

.tick {
  display: block;
  width: 0;
  height: 1.3rem;
  margin: 0.25rem auto 0;
  overflow: visible;
  font-size: var(--tt-text-xs);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  text-indent: -0.9rem;
}

/* the first label has no room to its left */
.grid + .slot .tick {
  text-indent: 0;
}

.is-now .tick {
  color: var(--tt-text);
  font-weight: 700;
}

.filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.6rem;
}

.filters label {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  color: var(--tt-text-muted);
}

.filters select,
.filters input {
  padding: 0.3rem 0.55rem;
  background: var(--tt-surface-raised);
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-sm);
  color: var(--tt-text);
  font: inherit;
}

.filters input {
  flex: 1 1 14rem;
  max-width: 22rem;
}

.chip,
.more {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.3rem 0.6rem;
  background: var(--tt-accent-soft);
  border: 1px solid var(--tt-accent-line);
  border-radius: var(--tt-radius-sm);
  color: var(--tt-text);
  font: inherit;
}

.more {
  margin-top: 0.6rem;
}

.count {
  margin-left: auto;
}

.tag {
  margin-left: 0.3rem;
  padding: 0.05rem 0.35rem;
  border: 1px solid var(--tt-border-strong);
  border-radius: 4px;
  color: var(--tt-text-muted);
  font-size: var(--tt-text-xs);
  font-weight: 650;
}

.tag.late {
  background: var(--tt-warn-bg);
  border-color: var(--tt-warn-border);
  color: var(--tt-warn);
}

.resize-handle {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 1.1rem;
  height: 1.1rem;
  cursor: nwse-resize;
  touch-action: none;
}

.resize-handle::after {
  content: '';
  position: absolute;
  right: 5px;
  bottom: 5px;
  width: 7px;
  height: 7px;
  border: solid var(--tt-text-faint);
  border-width: 0 2px 2px 0;
}

.tip {
  position: fixed;
  z-index: 20;
  min-width: 12rem;
  padding: 0.55rem 0.7rem;
  background: var(--tt-surface-raised);
  border: 1px solid var(--tt-border-strong);
  border-radius: var(--tt-radius);
  box-shadow: var(--tt-shadow);
  pointer-events: none;
}

.tip dl {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 0.15rem 0.75rem;
  margin: 0.35rem 0 0;
}

.tip dt {
  color: var(--tt-text-muted);
}

.tip dd {
  margin: 0;
  font-variant-numeric: tabular-nums;
  text-align: right;
}

@media (max-width: 720px) {
  /* The close button stays beside the title; the views get the row below. */
  .modes:not(.group-by) {
    order: 1;
    flex: 1 0 100%;
    flex-wrap: wrap;
    box-sizing: border-box;
  }

  .modes:not(.group-by) .mode {
    flex: 1 0 30%;
    padding-inline: 0.3rem;
  }

  .pulse-words {
    flex-basis: 11rem;
  }

  .pulse-facts {
    gap: 0.4rem 1rem;
  }

  .pulse-facts dd {
    font-size: 1.15rem;
  }

  .flow {
    grid-template-columns: 1fr 1fr;
    grid-auto-flow: row;
  }

  .step,
  .step:first-child {
    padding: 0.5rem 0.8rem;
    border-radius: var(--tt-radius-sm);
    clip-path: none;
  }
}
</style>
