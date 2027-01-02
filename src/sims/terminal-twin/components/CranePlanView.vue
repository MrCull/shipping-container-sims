<script setup lang="ts">
/**
 * Crane plan view (#288): the whole vessel's plan, bays across in quay order, time down, one band per crane, the
 * actual progress over the plan, a now line and the predicted conflicts, under the plan's headline figures. All the
 * geometry is the pure model in `modules/cranePlanView.ts`; this only draws it. Each crane heads its bays and has a
 * stable colour; hover a crane (header, bar or key) to highlight all its packages, click it to pin the highlight and
 * select the crane in the 3D view. Click a package to land on its bay in the Bays view. The columns share the width of
 * the chart, which scrolls under its header and opens at the now line. Over each crane's bays stands its card
 * (`CranePlanCard.vue`): how late it runs, its speed and its waiting. Every bay has a slim lane with its first plan, then
 * red for how far past that it ended (striped: should end), beside the bars of what really happens. Where the bridge or the
 * funnel stands between two bays (#568) the columns leave a slim gap with its name. The key sits right of the chart when the panel is
 * wide enough (a container query), under it otherwise.
 */
import { computed, nextTick, ref, watch } from 'vue'
import { gapsAt, isLate, ON_TIME_S, type PlanBar } from '../modules/cranePlanView'
import CranePlanCard from './CranePlanCard.vue'
import { craneSummary, sharedWait, WAIT_KINDS, waitShares } from '../modules/craneWork'
import { hoursMinutes, slipText } from '../modules/cranePlanText'
import { stripOf } from '../modules/bayView'
import { useCranePlanModel } from '../composables/useCranePlanModel'
import { useStudyStore } from '../store/studyStore'
import { useTwinStore } from '../store/twinStore'
import { t, type MessageKey } from '../i18n/messages'

const store = useTwinStore()
const study = useStudyStore()

const MAX_HEIGHT_PX = 760
const MIN_HEIGHT_PX = 160
/** A bar at least this tall (px) shows its move count. */
const LABEL_MIN_PX = 15
/** The gap in the time axis kept free of tick labels round the now label (px). */
const NOW_CLEAR_PX = 14

const { model, works, at, clockText } = useCranePlanModel()

const scale = computed(() => {
  const m = model.value
  if (!m) return 1
  const span = m.t1 - m.t0
  return Math.max(MIN_HEIGHT_PX, Math.min(MAX_HEIGHT_PX, span * 0.5)) / span
})
const heightPx = computed(() => (model.value ? Math.ceil((model.value.t1 - model.value.t0) * scale.value) : 0))
/** Left edge of a column and width of a run of them: CSS shares the width of the chart between them and the gaps (#568). */
const gaps = (col: number): number => gapsAt(model.value?.columns ?? [], col)
const colX = (col: number, inset = '0px'): string => `calc(var(--gutter) + ${col} * var(--col) + ${gaps(col)} * var(--break) + ${inset})`
const colW = (from: number, to: number, inset = '0px'): string => `calc(${to - from + 1} * var(--col) + ${gaps(to) - gaps(from)} * var(--break) - 2 * ${inset})`
/** The middle of a fractional column position, and the distance between two of them. */
const midX = (col: number): string => `calc(var(--gutter) + ${col + 0.5} * var(--col) + ${gaps(col)} * var(--break))`
const midW = (a: number, b: number): string => `calc(${Math.abs(b - a)} * var(--col) + ${Math.abs(gaps(b) - gaps(a))} * var(--break))`
/** The bridge and the funnel between the bays: each a slim break left of its column. */
const breaks = computed(() => (model.value?.columns ?? []).flatMap((c, col) => c.gaps.map((kind, i) => ({ kind, left: `calc(${colX(col)} - ${c.gaps.length - i} * var(--break))` }))))

/** Each crane's part: boxes done and left over its bays (both plans), and when its last package ends. */
const parts = computed(() => {
  const m = model.value
  const data = store.bayViewData
  if (!m || !data) return []
  const strips = [...stripOf(data, 'discharge'), ...stripOf(data, 'load')]
  return m.bands.map((b) => {
    const mine = strips.filter((e) => b.bayNumbers.includes(e.number))
    const total = mine.reduce((n, e) => n + e.total, 0)
    const left = total - mine.reduce((n, e) => n + e.done, 0)
    const own = m.bars.filter((x) => x.stsId === b.stsId)
    const time = clockText(Math.max(...own.map((x) => x.toS)))
    const finished = own.every((x) => x.actual && x.status === 'complete' && x.toS <= m.nowS)
    return {
      ...b,
      left,
      slip: m.craneSlips[b.stsId],
      summary: craneSummary(works.value.get(b.stsId), m.nowS),
      done: total > 0 ? `${Math.round((100 * (total - left)) / total)}%` : '0%',
      text: finished ? t('cranePlan.key.finished', { time }) : t('cranePlan.key.toGo', { n: store.fmt.number(left, 0), time }),
    }
  })
})
/** A wait shorter than this is not drawn on its bar (s); the shares count them all. */
const SHOWN_WAIT_S = 60
/** Each crane's waits so far, on the bar of the job it was doing. */
const waits = computed(() => {
  const m = model.value
  if (!m) return []
  return m.bars.filter((b) => b.actual).flatMap((b) => {
    const endS = Math.min(b.toS, m.nowS)
    return (works.value.get(b.stsId)?.waits ?? []).flatMap((w) => {
      const fromS = Math.max(w.fromS, b.fromS)
      const toS = Math.min(w.toS ?? endS, endS)
      return toS - fromS >= SHOWN_WAIT_S ? [{ id: `${b.id}-${w.fromS}`, kind: w.kind, stsId: b.stsId, col: b.col, fromS, toS }] : []
    })
  })
})
const y = (s: number): number => (s - (model.value?.t0 ?? 0)) * scale.value
const pad2 = (n: number): string => String(n).padStart(2, '0')
const dur = (s: number): string => store.fmt.duration(s)

/** Hour labels: the time of day, the weekday where a new day starts; none under the now label. */
const ticks = computed(() => {
  let day = at(model.value?.t0 ?? 0).day
  return (model.value?.ticks ?? []).map((s) => {
    const c = at(s)
    const newDay = c.day !== day
    day = c.day
    return { s, label: newDay ? `${c.day} ${c.time}` : c.time, hidden: Math.abs(y(s) - y(model.value?.nowS ?? 0)) < NOW_CLEAR_PX }
  })
})

/** Headline figures: the finish first planned and expected, the slip between them, waiting, and any conflicts predicted. */
const facts = computed(() => {
  const m = model.value
  if (!m) return []
  const slipS = m.finishS - m.plannedFinishS
  const onTime = Math.abs(slipS) < ON_TIME_S
  const finished = m.baySlips.every((b) => b.done)
  const waiting = sharedWait(parts.value.map((p) => p.summary))
  const full = (s: number): string => `${at(s).day} ${at(s).time}`
  return [
    { id: 'due', label: t('cranePlan.fact.due'), value: clockText(m.plannedFinishS), title: full(m.plannedFinishS) },
    {
      id: 'finish',
      label: t(finished ? 'cranePlan.fact.finished' : 'cranePlan.fact.finish'),
      value: clockText(m.finishS),
      title: finished ? full(m.finishS) : t('cranePlan.fact.finishTip', { time: full(m.finishS) }),
    },
    {
      id: 'late',
      label: t(onTime ? 'cranePlan.fact.onPlan' : slipS > 0 ? 'cranePlan.fact.late' : 'cranePlan.fact.early'),
      value: onTime ? t('cranePlan.fact.onTime') : hoursMinutes(slipS),
      title: t('cranePlan.fact.planned', { time: full(m.plannedFinishS) }),
      bad: isLate(slipS),
    },
    ...(waiting === null ? [] : [{ id: 'waiting', label: t('cranePlan.fact.waiting'), value: `${store.fmt.number(100 * waiting, 0)}%`, title: t('cranePlan.fact.waitingTip') }]),
    ...(m.conflicts.length === 0
      ? []
      : [{ id: 'conflicts', label: t('cranePlan.fact.conflicts'), value: String(m.conflicts.length), title: t('cranePlan.fact.conflictTime', { time: dur(Math.round(m.conflictS)) }), bad: true }]),
  ]
})

/** Open at the now line, a third of the way down. */
const scrollEl = ref<HTMLElement | null>(null)
const ready = computed(() => model.value !== null)
watch(
  ready,
  async (is) => {
    if (!is) return
    await nextTick()
    const el = scrollEl.value
    if (el) el.scrollTop = Math.max(0, y(model.value?.nowS ?? 0) - el.clientHeight / 3)
  },
  { immediate: true },
)

/** Highlight: the crane under the pointer, or the one pinned by a click (the pin wins while the pointer is away). */
const hoverSts = ref<string | null>(null)
const pinnedSts = ref<string | null>(null)
const lit = computed(() => hoverSts.value ?? pinnedSts.value)
const dim = (sts: string): boolean => lit.value !== null && lit.value !== sts

function pin(sts: string): void {
  const same = pinnedSts.value === sts
  pinnedSts.value = same ? null : sts
  if (!same) store.select(sts) // the crane in the 3D view and the inspector
}

function range(from: number, to: number | null): string {
  return to === null ? t('cranePlan.rangeOpen', { from: at(from).time }) : t('cranePlan.range', { from: at(from).time, to: at(to).time })
}

/** Hover: the package under the pointer and where to draw its tooltip (client coordinates). */
const hovered = ref<{ id: string; x: number; y: number } | null>(null)
function hover(b: PlanBar, e: MouseEvent): void {
  hoverSts.value = b.stsId
  hovered.value = { id: b.id, x: e.clientX, y: e.clientY }
}
function leave(): void {
  hoverSts.value = null
  hovered.value = null
}
const tip = computed(() => {
  const h = hovered.value
  const b = h && model.value?.bars.find((x) => x.id === h.id)
  if (!h || !b) return null
  const d = b.details
  const rows = [
    { label: t('cranePlan.tip.crane'), value: d.stsId },
    { label: t('cranePlan.tip.moves'), value: String(d.moves) },
    { label: t('cranePlan.tip.state'), value: t(`bayViewer.pkgState.${d.status}` as MessageKey) },
    { label: t('cranePlan.tip.planned'), value: range(d.plannedStartS, d.plannedEndS) },
  ]
  if (d.status !== 'complete') rows.push({ label: t('cranePlan.tip.predicted'), value: range(d.predictedStartS, d.predictedEndS) })
  if (d.actualStartS !== null) rows.push({ label: t('cranePlan.tip.actual'), value: range(d.actualStartS, d.actualEndS) })
  const endS = Math.min(b.toS, model.value?.nowS ?? 0)
  const kinds = b.actual && endS > b.fromS ? waitShares(works.value.get(b.stsId)?.waits ?? [], b.fromS, endS) : []
  const share = kinds.reduce((n, k) => n + k.share, 0)
  if (share >= 0.005) rows.push({ label: t('cranePlan.tip.waiting'), value: t('cranePlan.tip.waitingFor', { pct: `${store.fmt.number(100 * share, 0)}%`, kind: t(`cranePlan.waitShort.${kinds[0].kind}`) }) })
  return {
    title: barName(b),
    rows,
    style: { left: `${Math.min(h.x + 14, window.innerWidth - 270)}px`, top: `${Math.min(h.y + 14, window.innerHeight - 220)}px` },
  }
})
function barName(b: PlanBar): string {
  const kind = t(`bayViewer.pkg.${b.kind}` as MessageKey)
  return `${t('cranePlan.bay', { bay: pad2(model.value?.columns[b.col].number ?? 0) })} · ${t('bayViewer.pkgLine', { kind, section: t(`bayViewer.${b.section}` as MessageKey) })}`
}

const conflictTitle = (c: { stsA: string; stsB: string; obstacle: boolean; fromS: number; toS: number }): string =>
  t(c.obstacle ? 'cranePlan.conflictObstacle' : 'cranePlan.conflict', { a: c.stsA, b: c.stsB, from: at(c.fromS).time, to: at(c.toS).time })

/** The key's slip entries, drawn with the chart's classes. */
const SLIP_KEY = [
  { id: 'plan', swatch: ['lane-plan'] },
  { id: 'ranLate', swatch: ['lane-late'] },
  { id: 'runsLate', swatch: ['lane-late', 'expected'] },
] as const

/** The key's mark entries: one per mark, drawn with the same classes as the chart; the full sentence is the tooltip. */
const KEY: { id: string; swatch: string[] }[] = [
  { id: 'discharge', swatch: ['bar', 'kind-discharge', 'actual'] },
  { id: 'load', swatch: ['bar', 'kind-load', 'actual'] },
  { id: 'hatch', swatch: ['bar', 'kind-hatch-remove', 'actual'] },
  { id: 'active', swatch: ['bar', 'kind-discharge', 'actual', 'status-active'] },
  { id: 'predicted', swatch: ['bar', 'kind-discharge'] },
  { id: 'conflict', swatch: ['conflict'] },
  { id: 'obstacle', swatch: ['obstacle'] },
  { id: 'now', swatch: ['now'] },
]

/** A bay range as text: "18 to 12". */
function bayRangeText(nums: number[]): string {
  if (nums.length === 0) return ''
  const a = pad2(nums[0])
  const b = pad2(nums[nums.length - 1])
  return a === b ? a : t('cranePlan.key.bays', { from: a, to: b })
}
</script>

<template>
  <div
    class="crane-plan"
    data-testid="tt-crane-plan"
  >
    <p
      v-if="!store.cranePlanData"
      class="muted"
      data-testid="tt-crane-plan-empty"
    >
      {{ store.bayViewData ? t('cranePlan.none') : t('cranePlan.loading') }}
    </p>
    <template v-else-if="model">
      <dl
        class="facts"
        data-testid="tt-crane-plan-summary"
      >
        <div
          v-for="f in facts"
          :key="f.id"
          :class="{ bad: f.bad }"
          :title="f.title"
          :data-testid="`tt-crane-plan-fact-${f.id}`"
        >
          <dt>{{ f.label }}</dt>
          <dd>{{ f.value }}</dd>
        </div>
      </dl>
      <div class="studies">
        <button
          type="button"
          data-testid="tt-crane-plan-study"
          @click="study.show({ kind: 'cranes', vesselId: store.cranePlanData.vesselId })"
        >
          {{ t('study.cranes.open') }}
        </button>
        <button
          type="button"
          data-testid="tt-crane-plan-forecast-study"
          @click="study.show({ kind: 'forecast' })"
        >
          {{ t('study.forecast.open') }}
        </button>
      </div>
      <div class="layout">
        <div class="split">
          <div
            ref="scrollEl"
            class="scroll"
          >
            <div
              class="chart"
              :style="{ '--n': model.columns.length, '--breaks': breaks.length }"
            >
              <div
                class="head-row"
                :aria-label="t('cranePlan.bayAxis')"
              >
                <div class="cards">
                  <CranePlanCard
                    v-for="p in parts"
                    :key="`card-${p.stsId}`"
                    :class="[`tt-crane-${p.colour}`, { dim: dim(p.stsId) }]"
                    :data-testid="`tt-crane-plan-card-${p.stsId}`"
                    :style="{ marginLeft: colX(p.colFrom, 'var(--gap)'), width: colW(p.colFrom, p.colTo, 'var(--gap)') }"
                    :slip="p.slip"
                    :summary="p.summary"
                    :left="p.left"
                    :now-s="model.nowS"
                    :due="clockText(p.slip.dueS)"
                    :end="at(p.slip.endS).day === at(p.slip.dueS).day ? at(p.slip.endS).time : clockText(p.slip.endS)"
                    @mouseenter="hoverSts = p.stsId"
                    @mouseleave="hoverSts = null"
                  />
                </div>
                <div class="heads">
                  <button
                    v-for="b in model.bands"
                    :key="b.stsId"
                    type="button"
                    class="band-head"
                    :class="[`tt-crane-${b.colour}`, { dim: dim(b.stsId), pinned: pinnedSts === b.stsId }]"
                    :style="{ left: colX(b.colFrom, 'var(--gap)'), width: colW(b.colFrom, b.colTo, 'var(--gap)') }"
                    :title="t('cranePlan.chipTip', { sts: b.stsId })"
                    @mouseenter="hoverSts = b.stsId"
                    @mouseleave="hoverSts = null"
                    @click="pin(b.stsId)"
                  >
                    {{ b.stsId }}
                  </button>
                  <button
                    v-for="(c, i) in model.columns"
                    :key="c.bay"
                    type="button"
                    class="col-head"
                    :class="{ dim: dim(c.stsId) }"
                    :data-testid="`tt-crane-plan-col-${c.number}`"
                    :data-sts="c.stsId"
                    :style="{ left: colX(i), width: colW(i, i) }"
                    :title="t('cranePlan.colTip', { sts: c.stsId, bay: pad2(c.number) })"
                    @mouseenter="hoverSts = c.stsId"
                    @mouseleave="hoverSts = null"
                    @click="pin(c.stsId)"
                  >
                    {{ pad2(c.number) }}
                  </button>
                </div>
              </div>
              <div
                class="body"
                :style="{ height: `${heightPx}px` }"
                :aria-label="t('cranePlan.timeAxis')"
              >
                <template
                  v-for="k in ticks"
                  :key="k.s"
                >
                  <span
                    class="grid"
                    :style="{ top: `${y(k.s)}px` }"
                  />
                  <span
                    v-if="!k.hidden"
                    class="tick"
                    :style="{ top: `${y(k.s)}px` }"
                  >{{ k.label }}</span>
                </template>
                <div
                  v-for="b in model.bands"
                  :key="b.stsId"
                  class="band"
                  :class="[`tt-crane-${b.colour}`, { lit: lit === b.stsId }]"
                  :data-testid="`tt-crane-plan-band-${b.stsId}`"
                  :style="{ left: colX(b.colFrom, 'var(--gap)'), width: colW(b.colFrom, b.colTo, 'var(--gap)') }"
                />
                <span
                  v-for="b in breaks"
                  :key="b.kind"
                  class="break"
                  :data-testid="`tt-crane-plan-gap-${b.kind}`"
                  :style="{ left: b.left }"
                >{{ t(`bayViewer.gap.${b.kind}`) }}</span>
                <div
                  v-for="c in model.conflicts"
                  :key="`${c.stsA}-${c.stsB}-${c.fromS}`"
                  class="conflict"
                  data-testid="tt-crane-plan-conflict"
                  :title="conflictTitle(c)"
                  :style="{
                    left: midX(Math.min(c.colA, c.colB)),
                    width: `max(6px, ${midW(c.colA, c.colB)})`,
                    top: `${y(c.fromS)}px`,
                    height: `${Math.max(2, (c.toS - c.fromS) * scale)}px`,
                  }"
                />
                <template
                  v-for="s in model.baySlips"
                  :key="`slip-${s.bay}`"
                >
                  <span
                    class="lane lane-plan"
                    :class="{ dim: dim(s.stsId) }"
                    :style="{ left: colX(s.col, 'var(--pad)'), top: `${y(s.planFromS)}px`, height: `${(s.planToS - s.planFromS) * scale}px` }"
                  />
                  <span
                    v-if="s.slipS > ON_TIME_S"
                    class="lane lane-late"
                    :class="{ minor: !isLate(s.slipS), expected: !s.done, dim: dim(s.stsId) }"
                    :style="{ left: colX(s.col, 'var(--pad)'), top: `${y(s.planToS)}px`, height: `${s.slipS * scale}px` }"
                  />
                  <span
                    class="slip-tag"
                    :class="{ late: isLate(s.slipS), dim: dim(s.stsId) }"
                    :data-testid="`tt-crane-plan-slip-${model.columns[s.col].number}`"
                    :style="{ left: colX(s.col), width: colW(s.col, s.col), top: `${y(Math.max(s.toS, s.planToS)) + 2}px` }"
                  ><span>{{ slipText(s.slipS, 'badge') }}</span></span>
                </template>
                <span
                  v-for="w in waits"
                  :key="w.id"
                  class="wait"
                  :class="[`wait-${w.kind}`, { dim: dim(w.stsId) }]"
                  :style="{ left: colX(w.col), top: `${y(w.fromS)}px`, height: `${Math.max(1.5, (w.toS - w.fromS) * scale)}px` }"
                />
                <template
                  v-for="b in model.bars"
                  :key="b.id"
                >
                  <div
                    v-if="b.ghost && hovered?.id === b.id"
                    class="ghost"
                    :style="{
                      left: colX(b.col, '(var(--pad) - 1px)'),
                      width: colW(b.col, b.col, '(var(--pad) - 1px)'),
                      top: `${y(b.ghost.fromS)}px`,
                      height: `${Math.max(3, (b.ghost.toS - b.ghost.fromS) * scale)}px`,
                    }"
                  />
                  <button
                    type="button"
                    class="bar"
                    :class="[`kind-${b.kind}`, `status-${b.status}`, { actual: b.actual, dim: dim(b.stsId) }]"
                    :data-testid="`tt-crane-plan-pkg-${b.id}`"
                    :data-kind="b.kind"
                    :data-status="b.status"
                    :data-sts="b.stsId"
                    :aria-label="`${barName(b)}, ${b.stsId}. ${t('cranePlan.tip.open')}`"
                    :style="{
                      left: colX(b.col),
                      top: `${y(b.fromS)}px`,
                      height: `${Math.max(3, (b.toS - b.fromS) * scale - 1)}px`,
                    }"
                    @mouseenter="hover(b, $event)"
                    @mousemove="hover(b, $event)"
                    @mouseleave="leave"
                    @click="store.showBayFromPlan(b.bay)"
                  >
                    <span
                      v-if="(b.toS - b.fromS) * scale >= LABEL_MIN_PX && b.moves > 0"
                      class="moves"
                    >{{ b.moves }}</span>
                  </button>
                </template>
                <div
                  v-for="o in model.obstacles"
                  :key="o.stsId"
                  class="obstacle"
                  data-testid="tt-crane-plan-obstacle"
                  :title="t('cranePlan.obstacle', { sts: o.stsId, vessel: o.vesselId })"
                  :style="{ left: midX(o.col) }"
                >
                  <span>{{ o.stsId }}</span>
                </div>
                <div
                  class="now"
                  data-testid="tt-crane-plan-now"
                  :style="{ top: `${y(model.nowS)}px` }"
                >
                  <span :title="t('cranePlan.key.now')">{{ at(model.nowS).time }}</span>
                </div>
              </div>
            </div>
          </div>
          <aside
            class="key"
            data-testid="tt-crane-plan-key"
            :aria-label="t('cranePlan.key')"
          >
            <h3>{{ t('cranePlan.key.cranes') }}</h3>
            <ul>
              <li
                v-for="b in parts"
                :key="b.stsId"
              >
                <button
                  type="button"
                  class="crane-chip"
                  :class="[`tt-crane-${b.colour}`, { dim: dim(b.stsId), pinned: pinnedSts === b.stsId }]"
                  :data-testid="`tt-crane-plan-key-crane-${b.stsId}`"
                  :title="t('cranePlan.chipTip', { sts: b.stsId })"
                  @mouseenter="hoverSts = b.stsId"
                  @mouseleave="hoverSts = null"
                  @click="pin(b.stsId)"
                >
                  <span class="dot" />
                  <span class="chip-sts">{{ b.stsId }}</span>
                  <span class="chip-bays">{{ t('cranePlan.key.baysOf', { bays: bayRangeText(b.bayNumbers) }) }}</span>
                  <span class="chip-text">{{ b.text }}</span>
                  <span
                    class="chip-bar"
                    :style="{ '--done': b.done }"
                  />
                </button>
              </li>
            </ul>
            <h3>{{ t('cranePlan.key.slip') }}</h3>
            <ul>
              <li
                v-for="k in SLIP_KEY"
                :key="k.id"
                class="mark"
                :data-testid="`tt-crane-plan-key-${k.id}`"
                :title="t(`cranePlan.key.${k.id}`)"
              >
                <span
                  class="swatch"
                  :class="k.swatch"
                />
                <span>{{ t(`cranePlan.short.${k.id}`) }}</span>
              </li>
            </ul>
            <h3>{{ t('cranePlan.key.waiting') }}</h3>
            <ul>
              <li
                v-for="k in WAIT_KINDS"
                :key="k"
                class="mark"
                :data-testid="`tt-crane-plan-key-wait-${k}`"
                :title="t(`cranePlan.waitTip.${k}`)"
              >
                <span
                  class="swatch"
                  :class="`wait-${k}`"
                />
                <span>{{ t(`cranePlan.wait.${k}`) }}</span>
              </li>
            </ul>
            <h3>{{ t('cranePlan.key.marks') }}</h3>
            <ul>
              <li
                v-for="k in KEY"
                :key="k.id"
                class="mark"
                :data-testid="`tt-crane-plan-key-${k.id}`"
                :title="t(`cranePlan.key.${k.id}` as MessageKey)"
              >
                <span
                  class="swatch"
                  :class="k.swatch"
                />
                <span>{{ t(`cranePlan.short.${k.id}` as MessageKey) }}</span>
              </li>
            </ul>
            <p
              class="muted"
              data-testid="tt-crane-plan-strategy"
            >
              {{ t('cranePlan.plannedBy', { strategy: model.strategy, revision: model.revision }) }}
            </p>
          </aside>
        </div>
      </div>
    </template>
    <div
      v-if="tip"
      class="tip"
      data-testid="tt-crane-plan-tooltip"
      :style="tip.style"
    >
      <strong>{{ tip.title }}</strong>
      <dl>
        <template
          v-for="r in tip.rows"
          :key="r.label"
        >
          <dt>{{ r.label }}</dt>
          <dd>{{ r.value }}</dd>
        </template>
      </dl>
      <p>{{ t('cranePlan.tip.open') }}</p>
    </div>
  </div>
</template>

<style scoped>
.crane-plan {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 0.9rem;
  min-height: 0;
  padding: 0.15rem 1.15rem 1.15rem;
}

.muted {
  color: var(--tt-text-muted);
}

.facts {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 2.2rem;
  margin: 0;
}

.studies {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.studies button {
  padding: 0.35rem 0.8rem;
  font: inherit;
  font-size: var(--tt-text-sm);
  color: var(--tt-text);
  background: var(--tt-control);
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-sm);
}

.studies button:hover {
  background: var(--tt-control-hover);
}

.facts div {
  display: flex;
  flex-direction: column-reverse;
}

.facts dt {
  color: var(--tt-text-muted);
}

.facts dd {
  margin: 0;
  font-size: 1.6rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.03em;
  line-height: 1.2;
}

.facts .bad dd {
  color: var(--tt-danger);
}

/* The panel's width decides where the key goes. The tooltip stays outside: it is placed in the window. */
.layout {
  flex: 1 1 auto;
  display: flex;
  min-height: 0;
  container-type: inline-size;
}

.split {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 1rem;
  min-width: 0;
  min-height: 0;
}

.scroll {
  flex: 1 1 14rem;
  min-width: 0;
  min-height: 0;
  overflow: auto;
  scrollbar-width: thin;
  container-type: inline-size;
}

.key {
  flex: 0 0 7rem;
  overflow: auto;
  scrollbar-width: thin;
}

@container (min-width: 600px) {
  .split {
    flex-direction: row;
  }

  .scroll {
    flex: 1;
  }

  .key {
    flex: 0 0 12rem;
  }
}

.chart {
  --gutter: 5.2rem;
  /* the whole ship fits: a ULCV's 24 bays too, with slimmer bars */
  --break: 1.1rem;
  --col: max(1.3rem, calc((100cqw - var(--gutter) - var(--breaks) * var(--break)) / var(--n)));
  --pad: clamp(1px, calc(var(--col) * 0.1 - 1px), 5px);
  /* the part of a column that holds the bay's first plan; the bars take the rest */
  --lane: calc(var(--col) * 0.28);
  --gap: clamp(1px, calc(var(--col) * 0.05), 2px);
  position: relative;
  width: calc(var(--gutter) + var(--n) * var(--col) + var(--breaks) * var(--break));
}

.head-row {
  position: sticky;
  top: 0;
  z-index: 5;
  background: var(--tt-surface);
}

/* All cards share one grid cell, so each is as tall as the tallest and no taller. */
.cards {
  display: grid;
  grid-template-columns: 100%;
}

.cards > * {
  grid-area: 1 / 1;
}

.heads {
  position: relative;
  height: 3.3rem;
}

.band-head,
.col-head {
  position: absolute;
  box-sizing: border-box;
  padding: 0;
  border: 0;
  background: none;
  color: var(--tt-text);
  font: inherit;
}

.band-head {
  top: 0;
  height: 1.6rem;
  overflow: hidden;
  background: color-mix(in srgb, var(--tt-crane) 24%, transparent);
  border-top: 3px solid var(--tt-crane);
  font-weight: 650;
  white-space: nowrap;
}

.band-head.pinned,
.crane-chip.pinned {
  box-shadow: inset 0 0 0 2px var(--tt-crane);
}

.col-head {
  top: 1.6rem;
  height: 1.6rem;
  color: var(--tt-text-muted);
  font-variant-numeric: tabular-nums;
}

.col-head:hover {
  color: var(--tt-text);
}

.card.dim,
.lane.dim,
.slip-tag.dim,
.wait.dim,
.band-head.dim,
.col-head.dim,
.crane-chip.dim {
  opacity: 0.35;
}

.body {
  position: relative;
}

.grid {
  position: absolute;
  left: var(--gutter);
  right: 0;
  border-top: 1px solid var(--tt-hairline);
}

.tick {
  position: absolute;
  left: 0;
  width: calc(var(--gutter) - 0.5rem);
  color: var(--tt-text-muted);
  font-size: var(--tt-text-xs);
  font-variant-numeric: tabular-nums;
  text-align: right;
  white-space: nowrap;
  transform: translateY(-50%);
}

.band {
  position: absolute;
  top: 0;
  bottom: 0;
  background: var(--tt-control);
}

.band.lit {
  background: color-mix(in srgb, var(--tt-crane) 16%, transparent);
}

/* No bays here: the band breaks off for the bridge or the funnel. */
.break {
  position: absolute;
  top: 0;
  bottom: 0;
  box-sizing: border-box;
  width: var(--break);
  padding-top: 0.4rem;
  background: var(--tt-surface);
  color: var(--tt-text-muted);
  font-size: var(--tt-text-xs);
  line-height: var(--break);
  white-space: nowrap;
  writing-mode: vertical-rl;
}

/* Solid = really happened; pale with an edge = still a prediction. Opaque, so a ghost behind never shows through. */
.bar {
  --kind: var(--tt-data-discharge);
  position: absolute;
  z-index: 1;
  box-sizing: border-box;
  width: calc(var(--col) - var(--lane) - var(--pad));
  margin-left: var(--lane);
  padding: 0;
  overflow: hidden;
  background: color-mix(in srgb, var(--kind) 24%, var(--tt-surface));
  border: 1px solid color-mix(in srgb, var(--kind) 65%, var(--tt-surface));
  border-radius: 3px;
  color: var(--tt-text);
  cursor: pointer;
  container-type: inline-size;
  font: inherit;
  font-size: min(var(--tt-text-xs), calc(var(--col) * 0.44));
  font-weight: 600;
  line-height: 1;
}

.bar.kind-load {
  --kind: var(--tt-data-load);
}

.bar.kind-hatch-remove,
.bar.kind-hatch-replace {
  --kind: var(--tt-data-done);
}

.bar.actual .moves {
  display: block;
  margin-right: 38%; /* clear of the waits */
}

.bar.actual {
  background: color-mix(in srgb, var(--kind) 85%, var(--tt-surface));
}

.bar.status-active.actual {
  border: 2px solid var(--tt-data-active);
  box-shadow: 0 0 0 1px var(--tt-data-active);
}

.bar:hover {
  border-color: var(--tt-text);
  z-index: 3;
}

.bar.dim {
  opacity: 0.2;
}

.moves {
  margin: 0 -3px; /* three digits on a slim bar */
  font-variant-numeric: tabular-nums;
}

.ghost {
  position: absolute;
  z-index: 4;
  box-sizing: border-box;
  border: 2px dashed var(--tt-text);
  border-radius: 3px;
  pointer-events: none;
}

.lane {
  position: absolute;
  z-index: 1;
  width: calc(var(--lane) - var(--pad) - 1px);
  pointer-events: none;
}

.lane-plan {
  box-sizing: border-box;
  border: 1.5px dashed var(--tt-text-muted);
  border-radius: 3px;
}

.lane-late {
  --over: var(--tt-danger);
  background: var(--over);
  border-radius: 0 0 3px 3px;
}

/* Too little to colour red (`LATE_S`). */
.lane-late.minor {
  --over: var(--tt-text-faint);
}

.lane-late.expected {
  background: repeating-linear-gradient(135deg, var(--over) 0 4px, color-mix(in srgb, var(--over) 25%, var(--tt-surface)) 4px 9px);
}

.slip-tag {
  position: absolute;
  z-index: 3;
  container-type: inline-size;
  height: 1.2rem;
  color: var(--tt-text-muted);
  font-size: var(--tt-text-xs);
  font-variant-numeric: tabular-nums;
  line-height: 1.2rem;
  text-align: center;
  white-space: nowrap;
  pointer-events: none;
}

.slip-tag.late {
  color: var(--tt-danger);
  font-weight: 700;
}

/* a whole ULCV in a small panel: the lanes and the cards still show the slip */
@container (max-width: 3.2rem) {
  .slip-tag span {
    display: none;
  }
}

/* No room for a count beside the waits: the tooltip has it. */
@container (max-width: 1.8rem) {
  .bar.actual .moves {
    display: none;
  }
}

/* Over the right of the bar, clear of its move count. */
.wait {
  position: absolute;
  z-index: 2;
  width: calc(var(--col) * 0.28);
  margin-left: calc(var(--col) * 0.72 - var(--pad));
  background: var(--wait);
  pointer-events: none;
}

.key .swatch[class*='wait-'] {
  background: var(--wait);
  border-radius: 3px;
}

.conflict {
  position: absolute;
  z-index: 3;
  box-sizing: border-box;
  background: color-mix(in srgb, var(--tt-danger) 35%, transparent);
  border: 1px solid var(--tt-danger);
  border-radius: 2px;
}

.obstacle {
  position: absolute;
  top: 0;
  bottom: 0;
  z-index: 1;
  border-left: 2px dashed var(--tt-text-muted);
  pointer-events: none;
}

.obstacle span {
  margin-left: 2px;
  color: var(--tt-text-muted);
  font-size: var(--tt-text-xs);
}

.now {
  position: absolute;
  left: 0;
  right: 0;
  z-index: 4;
  border-top: 2px solid var(--tt-accent);
  pointer-events: none;
}

.now span {
  position: absolute;
  left: 0;
  top: -1px;
  box-sizing: border-box;
  width: calc(var(--gutter) - 0.25rem);
  padding: 0.1rem 0.25rem;
  background: var(--tt-accent);
  border-radius: 4px;
  color: var(--tt-on-accent);
  font-size: var(--tt-text-xs);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  text-align: right;
  white-space: nowrap;
  transform: translateY(-50%);
}

.key h3 {
  margin: 0 0 0.35rem;
  font-size: var(--tt-text-md);
  font-weight: 650;
}

.key ul {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(9.5rem, 1fr));
  gap: 0.15rem 0.5rem;
  margin: 0 0 1rem;
  padding: 0;
  list-style: none;
}

.mark {
  display: flex;
  align-items: center;
  gap: 0.55rem;
  min-height: 1.45rem;
  color: var(--tt-text-muted);
}

.key .swatch {
  position: relative;
  inset: auto;
  flex: none;
  box-sizing: border-box;
  width: 1.35rem;
  height: 0.8rem;
}

.key .swatch.obstacle {
  width: 0;
  margin: 0 calc(0.675rem - 1px);
}

.key .swatch.now {
  height: 0;
}

.crane-chip {
  display: grid;
  grid-template-columns: auto auto 1fr;
  align-items: center;
  gap: 0.1rem 0.5rem;
  width: 100%;
  padding: 0.35rem 0.4rem 0.45rem;
  background: none;
  border: none;
  border-radius: var(--tt-radius-sm);
  color: var(--tt-text);
  font: inherit;
  text-align: left;
}

.chip-text {
  grid-column: 2 / -1;
  color: var(--tt-text-muted);
  font-variant-numeric: tabular-nums;
}

.chip-bar {
  grid-column: 2 / -1;
  height: 4px;
  margin-top: 0.15rem;
  border-radius: 2px;
  background: linear-gradient(to right, var(--tt-crane) var(--done), var(--tt-border) var(--done));
}

.crane-chip:hover {
  background: var(--tt-control-hover);
}

.dot {
  flex: none;
  width: 0.7rem;
  height: 0.7rem;
  background: var(--tt-crane);
  border-radius: 2px;
}

.chip-sts {
  font-weight: 650;
}

.chip-bays {
  color: var(--tt-text-muted);
  white-space: nowrap;
}

.tip {
  position: fixed;
  z-index: 20;
  width: max-content;
  max-width: 16rem;
  padding: 0.55rem 0.7rem;
  background: var(--tt-surface-raised);
  border: 1px solid var(--tt-border-strong);
  border-radius: var(--tt-radius);
  box-shadow: var(--tt-shadow);
  pointer-events: none;
}

.tip dl {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 0.15rem 0.75rem;
  margin: 0.35rem 0;
}

.tip dt,
.tip p {
  color: var(--tt-text-muted);
}

.tip dd {
  margin: 0;
  font-variant-numeric: tabular-nums;
}
</style>
