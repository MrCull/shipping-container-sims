<script setup lang="ts">
/**
 * Truck bookings, opened by clicking the gatehouse in 3D or from the bottom bar. Three views of the same trucks: a
 * summary with a table grouped by job, time slot, yard block or ship; a chart per time slot; and a list to filter and
 * search. A group or a bar opens the list on its trucks, and a truck that is here can be picked out in the 3D view. All
 * counting is in `modules/gateBookings.ts`; this only draws it. Refreshes once a second while open (never per frame).
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import TtIcon from './ui/TtIcon.vue'
import { useFloatingPanel } from '../composables/useFloatingPanel'
import { filterRows, GATE_GROUPS, GATE_STAGES, GATE_VIEWS, groupRows, type GateFilter, type GateGroupBy, type GateRow, type GateSlot, type GateTotals } from '../modules/gateBookings'
import { useTwinStore } from '../store/twinStore'
import { t, type MessageKey } from '../i18n/messages'

const store = useTwinStore()

const REFRESH_MS = 1000
const PAGE = 100
const CHART_PX = 190

const panelEl = ref<HTMLElement | null>(null)
const float = useFloatingPanel(panelEl, 'tt.gatehouse.panel')

const book = computed(() => store.gateBook)
const num = (n: number): string => store.fmt.number(n, 0)
const day0 = computed(() => store.fmt.shortClock(store.choice.startDateTime, store.gateBook ? store.gateBook.nowSlot * store.gateBook.slotS : 0).day)

/** The time of day, with the weekday when it is not today's. */
function clockText(s: number): string {
  const c = store.fmt.shortClock(store.choice.startDateTime, s)
  return c.day === day0.value ? c.time : `${c.day} ${c.time}`
}
const slotText = (slot: number): string => {
  const slotS = book.value?.slotS ?? 0
  return t('gatehouse.slot', { from: clockText(slot * slotS), to: store.fmt.shortClock(store.choice.startDateTime, (slot + 1) * slotS).time })
}
const jobText = (job: string): string => t(`gatehouse.job.${job}` as MessageKey)
const shipText = (id: string): string => store.config?.vessels.find((v) => v.id === id)?.name ?? id
const durText = (s: number | null): string => (s === null ? t('inspector.none') : t('gatehouse.minutes', { n: num(s / 60) }))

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

/** Headline figures; the ones with a `filter` open the list on those trucks. */
const facts = computed(() => {
  const b = book.value
  if (!b) return []
  const out: { id: string; label: string; value: string; title?: string; bad?: boolean; filter?: GateFilter['stage'] }[] = [
    { id: 'total', label: t(b.booked ? 'gatehouse.fact.booked' : 'gatehouse.fact.arrived'), value: num(b.totals.total - b.unbooked), filter: 'all' },
    ...GATE_STAGES.filter((s) => b.booked || s !== 'due').map((s) => ({ id: s, label: t(`gatehouse.stage.${s}`), value: num(b.totals.stages[s]), filter: s })),
  ]
  if (b.booked) {
    out.push({ id: 'late', label: t('gatehouse.fact.late'), value: num(b.totals.late), title: t('gatehouse.fact.lateHint'), bad: b.totals.late > 0, filter: 'late' })
    out.push({ id: 'refused', label: t('gatehouse.fact.refused'), value: num(b.refused), title: t('gatehouse.fact.refusedHint') })
    if (b.unbooked > 0) out.push({ id: 'unbooked', label: t('gatehouse.fact.unbooked'), value: num(b.unbooked), title: t('gatehouse.fact.unbookedHint') })
  }
  out.push({ id: 'visit', label: t('gatehouse.fact.visit'), value: durText(b.totals.meanTurnS), title: t('gatehouse.fact.visitHint') })
  return out
})

const stages = computed(() => GATE_STAGES.filter((s) => book.value?.booked || s !== 'due'))
/** The stacked parts of a slot or a row, in the order trucks go through them, bottom first. */
const parts = (g: GateTotals) => (['gone', 'inside', 'gate', 'due'] as const).map((stage) => ({ stage, n: g.stages[stage] })).filter((p) => p.n > 0)

const groupBy = ref<GateGroupBy>('job')
const groups = computed(() => (book.value ? groupRows(book.value.rows, groupBy.value) : []))

const filter = ref<GateFilter>({ stage: 'all', group: null, text: '' })
const limit = ref(PAGE)
watch(filter, () => (limit.value = PAGE), { deep: true })
const listed = computed(() => (book.value ? filterRows(book.value.rows, filter.value) : []))

function showList(next: Partial<GateFilter>): void {
  filter.value = { stage: 'all', group: null, text: '', ...next }
  store.setGateView('list')
}
const canShow = (r: GateRow): boolean => r.truckId !== null && r.stage !== 'gone'

/** Slot chart: whole trucks up the side, the cap as a dashed line. */
const chartMax = computed(() => Math.max(1, book.value?.capPerSlot ?? 0, ...(book.value?.slots.map((s) => s.total) ?? [])))
const px = (n: number): number => (n / chartMax.value) * CHART_PX
const yTicks = computed(() => {
  const raw = chartMax.value / 4
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500].find((s) => s >= raw) ?? 1000
  return Array.from({ length: Math.floor(chartMax.value / step) + 1 }, (_, i) => i * step)
})
/** Under the bars: "now", else every so many slots the time of day, or the weekday where a new day starts. */
function tickText(s: GateSlot): string {
  const b = book.value
  if (!b) return ''
  if (s.slot === b.nowSlot) return t('gatehouse.now')
  if (s.fromS % Math.max(3 * 3600, b.slotS * 4) !== 0 || Math.abs(s.slot - b.nowSlot) < 4) return ''
  const at = (x: number) => store.fmt.shortClock(store.choice.startDateTime, x)
  return s.slot > 0 && at(s.fromS).day !== at(s.fromS - Math.max(3 * 3600, b.slotS * 4)).day ? at(s.fromS).day : at(s.fromS).time
}

const chartEl = ref<HTMLElement | null>(null)
watch(
  () => store.gateView === 'slots' && book.value !== null,
  async (shown) => {
    if (!shown) return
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
  const s = h && book.value?.slots[h.slot]
  if (!h || !s) return null
  return {
    title: slotText(s.slot),
    slot: s,
    style: { left: `${Math.min(h.x + 14, window.innerWidth - 230)}px`, top: `${Math.min(h.y + 14, window.innerHeight - 200)}px` },
  }
})
const slotLabel = (s: GateSlot): string => [slotText(s.slot), ...stages.value.map((k) => `${t(`gatehouse.stage.${k}`)} ${num(s.stages[k])}`)].join(', ')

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
      <h2>{{ t('gatehouse.title') }}</h2>
      <div
        class="modes"
        role="radiogroup"
        :aria-label="t('gatehouse.view')"
      >
        <button
          v-for="v in GATE_VIEWS"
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
      <p
        class="muted"
        data-testid="tt-gate-note"
      >
        {{ note }}
      </p>

      <template v-if="store.gateView === 'summary'">
        <div class="facts">
          <component
            :is="f.filter ? 'button' : 'div'"
            v-for="f in facts"
            :key="f.id"
            class="fact"
            :class="{ bad: f.bad }"
            :type="f.filter ? 'button' : undefined"
            :title="f.title"
            :data-testid="`tt-gate-fact-${f.id}`"
            @click="f.filter && showList({ stage: f.filter })"
          >
            <span class="fact-label">
              <span
                v-if="f.id === 'due' || f.id === 'gate' || f.id === 'inside' || f.id === 'gone'"
                class="swatch"
                :class="`st-${f.id}`"
              />{{ f.label }}
            </span>
            <strong>{{ f.value }}</strong>
          </component>
        </div>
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
                <th class="n">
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
                >
                  {{ t('gatehouse.fact.late') }}
                </th>
                <th class="n">
                  {{ t('gatehouse.fact.visit') }}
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
                  <span
                    class="bar-row"
                    aria-hidden="true"
                  >
                    <span
                      v-for="p in parts(g)"
                      :key="p.stage"
                      :class="`st-${p.stage}`"
                      :style="{ flexGrow: p.n }"
                    />
                  </span>
                </td>
                <td class="n strong">
                  {{ num(g.total) }}
                </td>
                <td
                  v-for="s in stages"
                  :key="s"
                  class="n"
                >
                  {{ num(g.stages[s]) }}
                </td>
                <td
                  v-if="book.booked"
                  class="n"
                >
                  {{ num(g.late) }}
                </td>
                <td class="n">
                  {{ durText(g.meanTurnS) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>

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
            :style="{ height: `${CHART_PX}px` }"
          >
            <span
              v-for="k in yTicks"
              :key="k"
              :style="{ bottom: `${px(k)}px` }"
            >{{ num(k) }}</span>
          </div>
          <div
            ref="chartEl"
            class="chart-scroll"
            role="group"
            :aria-label="t('gatehouse.chart')"
            data-testid="tt-gate-chart"
            @mouseleave="hovered = null"
          >
            <div class="plot">
              <span
                v-for="k in yTicks"
                :key="k"
                class="grid"
                :style="{ top: `${CHART_PX - px(k)}px` }"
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
                    :style="{ height: `${px(p.n)}px` }"
                  />
                </span>
                <span class="tick">{{ tickText(s) }}</span>
              </button>
              <span
                v-if="book.capPerSlot !== null"
                class="cap"
                :style="{ top: `${CHART_PX - px(book.capPerSlot)}px` }"
              />
            </div>
          </div>
        </div>
        <p class="muted">
          {{ t('gatehouse.chartHint') }}
        </p>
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
                <th v-if="book.booked">
                  {{ t('gatehouse.col.slot') }}
                </th>
                <th>{{ t('gatehouse.col.truck') }}</th>
                <th>{{ t('gatehouse.col.job') }}</th>
                <th>{{ t('gatehouse.col.stage') }}</th>
                <th>{{ t('gatehouse.col.boxes') }}</th>
                <th>{{ t('gatehouse.col.block') }}</th>
                <th class="n">
                  {{ t('gatehouse.col.arrived') }}
                </th>
                <th class="n">
                  {{ t('gatehouse.col.visit') }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="r in listed.slice(0, limit)"
                :key="r.key"
                :data-stage="r.stage"
              >
                <td v-if="book.booked">
                  {{ r.bookingId ?? t('gatehouse.fact.unbooked') }}
                </td>
                <td v-if="book.booked">
                  {{ slotText(r.slot) }}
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
                <td>{{ jobText(r.job) }}</td>
                <td>
                  <span
                    class="swatch"
                    :class="`st-${r.stage}`"
                  />{{ t(`gatehouse.stage.${r.stage}`) }}
                  <span
                    v-if="r.late"
                    class="late"
                    :title="t('gatehouse.fact.lateHint')"
                  >{{ t('gatehouse.fact.late') }}</span>
                </td>
                <td>{{ r.boxes.map((b) => b.containerId).join(', ') || t('inspector.none') }}</td>
                <td>{{ r.blockId ?? t('inspector.none') }}</td>
                <td class="n">
                  {{ r.arrivedS === null ? t('inspector.none') : clockText(r.arrivedS) }}
                </td>
                <td class="n">
                  {{ durText(r.turnS) }}
                </td>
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

.facts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(8.2rem, 1fr));
  gap: 0.5rem;
}

.fact {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
  padding: 0.5rem 0.7rem 0.55rem;
  background: var(--tt-surface-raised);
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius);
  color: var(--tt-text);
  font: inherit;
  text-align: left;
}

button.fact:hover {
  border-color: var(--tt-border-strong);
}

.fact-label {
  color: var(--tt-text-muted);
  white-space: nowrap;
}

.fact strong {
  font-size: 1.45rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.03em;
  line-height: 1.15;
}

.fact.bad strong {
  color: var(--tt-warn);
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

.strong {
  font-weight: 700;
}

.bar-row {
  display: flex;
  gap: 2px;
  height: 5px;
  margin-top: 0.3rem;
}

.bar-row span {
  flex: 1 1 0;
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
  position: relative;
  flex: 0 0 1.6rem;
  margin-top: 0.5rem;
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

.chart-scroll {
  flex: 1;
  min-width: 0;
  padding-top: 0.5rem;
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

.late {
  margin-left: 0.4rem;
  padding: 0.05rem 0.35rem;
  background: var(--tt-warn-bg);
  border: 1px solid var(--tt-warn-border);
  border-radius: 4px;
  color: var(--tt-warn);
  font-size: var(--tt-text-xs);
  font-weight: 650;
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
</style>
