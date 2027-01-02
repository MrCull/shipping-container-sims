<script setup lang="ts">
import TtIcon from './ui/TtIcon.vue'
import { computed, ref } from 'vue'
import type { ExportKind } from '../engine'
import { useStudyStore } from '../store/studyStore'
import { useLogCompareStore } from '../store/logCompareStore'
import { useTwinStore } from '../store/twinStore'
import { describeEndReason } from '../modules/endReason'
import { highlightText } from '../modules/highlights'
import { stripItems } from '../modules/kpiStrip'
import { shuttleTravel } from '../modules/shuttleTravel'
import { trainName } from '../modules/trainText'
import { t } from '../i18n/messages'
import ReportCompare from './report/ReportCompare.vue'
import ReportCopy from './report/ReportCopy.vue'
import ReportShuttles from './report/ReportShuttles.vue'
import ReportLashing from './report/ReportLashing.vue'
import ReportTrucks from './report/ReportTrucks.vue'
import ReportUnfinished from './report/ReportUnfinished.vue'
import ReportWaits from './report/ReportWaits.vue'
import { useFloatingPanel } from '../composables/useFloatingPanel'

/** `embedded`: shown inside the dashboard's report tab (no docking, no close button). */
const props = defineProps<{ embedded?: boolean }>()
const store = useTwinStore()
const logCompare = useLogCompareStore()
const study = useStudyStore()

/** Over the scene the report can be dragged by its header. */
const panelEl = ref<HTMLElement | null>(null)
const float = useFloatingPanel(panelEl, 'tt.report.panel')
const report = computed(() => store.finalReport)
const fmt = computed(() => store.fmt)
const info = computed(() => store.info)

const heading = computed(() => {
  const i = info.value
  if (!i) return ''
  return i.status === 'failed'
    ? t('report.failed', { error: i.firstError ?? '' })
    : t('report.ended', { reason: describeEndReason(i.endReason, fmt.value) })
})

const summary = computed(() => {
  const r = report.value
  if (!r) return ''
  return t('report.summary', {
    moves: fmt.value.number(r.kpis.movesCompleted, 0),
    vessels: fmt.value.number(r.kpis.vesselsCompleted, 0),
    time: fmt.value.duration(r.kpis.simTimeS),
  })
})

const headline = computed(() =>
  report.value
    ? stripItems(report.value.headline).map((i) => ({
        id: i.id,
        label: t(i.labelKey),
        text: i.value === null ? t('unit.none') : i.format(fmt.value, i.value),
      }))
    : [],
)

const highlights = computed(() => (report.value ? report.value.highlights.map((h) => highlightText(h, fmt.value)) : []))

const cranes = computed(() => {
  const r = report.value
  if (!r) return []
  const total = (kpi: string, id: string) => r.series.series[kpi]?.entities[id]?.total ?? null
  const rate = (v: number | null) => (v === null ? t('unit.none') : fmt.value.movesPerHour(v))
  return Object.entries(r.kpis.sts).map(([id, k]) => ({
    id,
    moves: fmt.value.number(k.moves, 0),
    cycles: fmt.value.number(k.cycles, 0),
    twinLifts: fmt.value.number(k.twinLifts, 0),
    // a cycle counts when it starts and a move when the box is down: a crane stopped in its first lift has no ratio yet
    perCycle: k.cycles > 0 && k.moves > 0 ? fmt.value.fixed(k.moves / k.cycles, 2) : t('unit.none'),
    gross: rate(total('sts.gross-moves-per-hour', id)),
    net: rate(total('sts.net-moves-per-hour', id)),
    waitShc: fmt.value.duration(total('sts.wait-shc-s', id) ?? 0),
    waitWork: fmt.value.duration(total('sts.wait-work-s', id) ?? 0),
  }))
})

/** Failed requests of a decision point: each one timed out or came back as an error, never both. */
function failedText(timeouts: number, errors: number): string {
  const n = (v: number) => fmt.value.number(v, 0)
  return timeouts + errors === 0 ? n(0) : t('report.failedSplit', { n: n(timeouts + errors), timeouts: n(timeouts), errors: n(errors) })
}

const handlers = computed(() => {
  const r = report.value
  if (!r) return []
  return Object.entries(r.kpis.handlers).map(([id, h]) => ({
    id,
    handler: h.handler,
    calls: fmt.value.number(h.calls, 0),
    failed: failedText(h.timeouts, h.errors),
    fallbacks: fmt.value.number(h.fallbacks, 0),
    simLatency: fmt.value.duration(h.simLatencyS.mean),
    wallLatency: fmt.value.duration(h.wallLatencyMs.mean / 1000),
    idle: fmt.value.duration(h.equipmentIdleS),
  }))
})

const vessels = computed(() => {
  const r = report.value
  if (!r) return []
  const span = (s: number | null) => (s === null ? t('unit.none') : fmt.value.duration(s))
  return Object.entries(r.kpis.vessels).map(([id, v]) => ({
    id,
    sizeClass: v.sizeClass,
    anchorage: span(v.anchorageWaitS),
    turnaround: span(v.turnaroundS),
  }))
})

/** Seconds after the agreed or planned time, in words. */
function lateness(lateS: number): string {
  if (Math.round(Math.abs(lateS)) === 0) return t('report.onTime')
  return t(lateS > 0 ? 'report.late' : 'report.early', { time: fmt.value.duration(Math.abs(lateS)) })
}

/** Trains (#564): one line for all of them, a row for each. */
const trains = computed(() => {
  const r = report.value?.kpis.rail
  const config = store.config
  if (!r || !config) return null
  const n = (v: number) => fmt.value.number(v, 0)
  return {
    says: t('report.trains.says', { inTime: n(r.trainsInTime), ready: n(r.trainsReady), boxes: n(r.boxesIn + r.boxesOut), share: r.landSharePct === null ? t('unit.none') : t('info.percent', { n: n(r.landSharePct) }) }),
    rows: Object.entries(r.trains).map(([id, k]) => ({
      id,
      name: trainName(id, config),
      boxesIn: n(k.boxesIn),
      boxesOut: n(k.boxesOut),
      missed: n(k.missed),
      work: k.workStartedS === null || k.workDoneS === null ? t('unit.none') : fmt.value.duration(k.workDoneS - k.workStartedS),
      spare: k.spareS === null ? t('report.plan.open') : lateness(-k.spareS),
    })),
  }
})

const travel = computed(() => report.value && shuttleTravel(report.value.series, report.value.headline))

const planRows = computed(() => {
  const r = report.value
  if (!r) return []
  const at = (s: number | null) => (s === null ? t('unit.none') : fmt.value.duration(s))
  return (r.planAccuracy ?? []).map((a) => ({
    id: a.vesselId,
    strategy: a.strategy,
    predictedFinish: at(a.predictedFinishS),
    actualFinish: a.actualFinishS === null ? t('report.plan.open') : at(a.actualFinishS),
    difference: a.actualFinishS === null || a.predictedFinishS === null ? t('unit.none') : lateness(a.actualFinishS - a.predictedFinishS),
    predictedConflict: fmt.value.duration(a.predictedConflictS),
    railWait: fmt.value.duration(a.actualRailWaitS),
    startError: at(a.meanStartErrorS),
  }))
})

const EXPORTS: { kind: ExportKind; label: Parameters<typeof t>[0] }[] = [
  { kind: 'kpi-json', label: 'report.export.kpiJson' },
  { kind: 'kpi-csv', label: 'report.export.kpiCsv' },
  { kind: 'events-json', label: 'report.export.eventsJson' },
  { kind: 'events-csv', label: 'report.export.eventsCsv' },
]
</script>

<template>
  <button
    v-if="!props.embedded && store.runEnded && !store.reportOpen"
    class="reopen"
    :class="{ shifted: store.inspectorOpen }"
    data-testid="tt-report-reopen"
    @click="store.reportOpen = true"
  >
    {{ t('report.show') }}
  </button>
  <component
    :is="props.embedded ? 'section' : 'aside'"
    v-else-if="props.embedded || store.runEnded"
    ref="panelEl"
    :style="props.embedded ? undefined : float.style.value"
    class="report"
    :class="{ shifted: store.inspectorOpen && !props.embedded, embedded: props.embedded }"
    role="region"
    :aria-label="t('report.region')"
    data-testid="tt-final-report"
  >
    <header
      :title="props.embedded ? undefined : t('panel.move')"
      data-testid="tt-report-head"
      v-on="props.embedded ? {} : float.handle"
    >
      <TtIcon
        v-if="!props.embedded"
        class="grip"
        name="grip"
      />
      <h2>{{ t('report.title') }}</h2>
      <button
        v-if="!props.embedded"
        class="close"
        :aria-label="t('report.close')"
        data-testid="tt-report-close"
        @click="store.reportOpen = false"
      >
        <TtIcon name="close" />
      </button>
    </header>
    <p
      class="reason"
      data-testid="tt-report-reason"
    >
      {{ heading }}
    </p>
    <p
      v-if="!report"
      class="muted"
    >
      {{ t('report.loading') }}
    </p>
    <template v-else>
      <p class="muted">
        {{ summary }}
      </p>

      <ReportUnfinished
        :kpis="report.kpis"
        :trucks-leaving="report.trucksLeaving"
        :reason="heading"
      />

      <section
        class="card highlights"
        data-testid="tt-report-highlights"
      >
        <h3>{{ t('report.highlights') }}</h3>
        <ul v-if="highlights.length">
          <li
            v-for="(text, i) in highlights"
            :key="i"
          >
            {{ text }}
          </li>
        </ul>
        <p
          v-else
          class="muted"
        >
          {{ t('report.noHighlights') }}
        </p>
      </section>

      <section class="card">
        <h3>{{ t('report.headline') }}</h3>
        <dl class="kpis">
          <template
            v-for="item in headline"
            :key="item.id"
          >
            <dt>{{ item.label }}</dt>
            <dd :data-testid="`tt-report-${item.id}`">
              {{ item.text }}
            </dd>
          </template>
        </dl>
      </section>

      <ReportCompare :run="report.run" />

      <section class="card">
        <h3>{{ t('report.cranes') }}</h3>
        <div class="scroll">
          <table>
            <thead>
              <tr>
                <th>{{ t('report.col.crane') }}</th>
                <th>{{ t('report.col.moves') }}</th>
                <th :title="t('report.col.cyclesHint')">
                  {{ t('report.col.cycles') }}
                </th>
                <th>{{ t('report.col.twinLifts') }}</th>
                <th>{{ t('report.col.perCycle') }}</th>
                <th>{{ t('report.col.gross') }}</th>
                <th>{{ t('report.col.net') }}</th>
                <th>{{ t('report.col.waitShc') }}</th>
                <th>{{ t('report.col.waitWork') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="c in cranes"
                :key="c.id"
                :data-testid="`tt-report-crane-${c.id}`"
              >
                <th scope="row">
                  {{ c.id }}
                </th>
                <td>{{ c.moves }}</td>
                <td>{{ c.cycles }}</td>
                <td>{{ c.twinLifts }}</td>
                <td>{{ c.perCycle }}</td>
                <td>{{ c.gross }}</td>
                <td>{{ c.net }}</td>
                <td>{{ c.waitShc }}</td>
                <td>{{ c.waitWork }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <ReportShuttles
        v-if="travel"
        :travel="travel"
      />

      <ReportLashing
        v-if="report.kpis.lashing"
        :lashing="report.kpis.lashing"
      />

      <ReportTrucks
        v-if="report.kpis.landside"
        :landside="report.kpis.landside"
      />

      <ReportWaits :warm-up="report.kpis.warmUp !== undefined" />

      <section class="card">
        <h3>{{ t('report.vessels') }}</h3>
        <table>
          <thead>
            <tr>
              <th>{{ t('report.col.vessel') }}</th>
              <th>{{ t('report.col.sizeClass') }}</th>
              <th>{{ t('report.col.anchorage') }}</th>
              <th>{{ t('report.col.turnaround') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="v in vessels"
              :key="v.id"
            >
              <th scope="row">
                {{ v.id }}
              </th>
              <td>{{ v.sizeClass }}</td>
              <td>{{ v.anchorage }}</td>
              <td>{{ v.turnaround }}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section
        v-if="trains && trains.rows.length > 0"
        class="card"
        data-testid="tt-report-trains"
      >
        <h3>{{ t('report.trains') }}</h3>
        <p class="muted">
          {{ trains.says }}
        </p>
        <div class="scroll">
          <table>
            <thead>
              <tr>
                <th
                  v-for="c in (['train', 'in', 'out', 'missed', 'work', 'ready'] as const)"
                  :key="c"
                >
                  {{ t(`report.trains.${c}`) }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="r in trains.rows"
                :key="r.id"
              >
                <th scope="row">
                  {{ r.name }}
                </th>
                <td>{{ r.boxesIn }}</td>
                <td>{{ r.boxesOut }}</td>
                <td>{{ r.missed }}</td>
                <td>{{ r.work }}</td>
                <td>{{ r.spare }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section
        v-if="planRows.length > 0"
        class="card"
        data-testid="tt-report-plan-accuracy"
      >
        <h3>{{ t('report.plan') }}</h3>
        <div class="scroll">
          <table>
            <thead>
              <tr>
                <th>{{ t('report.col.vessel') }}</th>
                <th>{{ t('report.col.planStrategy') }}</th>
                <th>{{ t('report.col.predictedFinish') }}</th>
                <th>{{ t('report.col.actualFinish') }}</th>
                <th>{{ t('report.col.finishDifference') }}</th>
                <th>{{ t('report.col.predictedConflict') }}</th>
                <th>{{ t('report.col.railWait') }}</th>
                <th>{{ t('report.col.startError') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="p in planRows"
                :key="p.id"
              >
                <th scope="row">
                  {{ p.id }}
                </th>
                <td>{{ p.strategy }}</td>
                <td>{{ p.predictedFinish }}</td>
                <td>{{ p.actualFinish }}</td>
                <td :data-testid="`tt-report-plan-difference-${p.id}`">
                  {{ p.difference }}
                </td>
                <td>{{ p.predictedConflict }}</td>
                <td>{{ p.railWait }}</td>
                <td>{{ p.startError }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section
        v-if="handlers.length > 0"
        class="card"
        data-testid="tt-report-handlers"
      >
        <h3>{{ t('report.handlers') }}</h3>
        <div class="scroll">
          <table>
            <thead>
              <tr>
                <th>{{ t('report.col.handler') }}</th>
                <th>{{ t('report.col.calls') }}</th>
                <th :title="t('report.col.failedHint')">
                  {{ t('report.col.failed') }}
                </th>
                <th :title="t('report.col.fallbacksHint')">
                  {{ t('report.col.fallbacks') }}
                </th>
                <th>{{ t('report.col.simLatency') }}</th>
                <th>{{ t('report.col.wallLatency') }}</th>
                <th>{{ t('report.col.equipmentIdle') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="h in handlers"
                :key="h.id"
                :data-testid="`tt-report-handler-${h.id}`"
              >
                <th
                  scope="row"
                  :title="h.handler"
                >
                  {{ h.id }}
                </th>
                <td>{{ h.calls }}</td>
                <td>{{ h.failed }}</td>
                <td>{{ h.fallbacks }}</td>
                <td>{{ h.simLatency }}</td>
                <td>{{ h.wallLatency }}</td>
                <td>{{ h.idle }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="card">
        <h3>{{ t('report.export') }}</h3>
        <ReportCopy :run="report.run" />
        <div class="exports">
          <button
            v-for="e in EXPORTS"
            :key="e.kind"
            class="export-btn"
            :data-testid="`tt-export-${e.kind}`"
            @click="store.downloadExport(e.kind)"
          >
            {{ t(e.label) }}
          </button>
          <button
            class="export-btn"
            data-testid="tt-report-log-compare"
            @click="logCompare.open = true"
          >
            {{ t('logs.open') }}
          </button>
          <button
            class="export-btn"
            data-testid="tt-report-forecast-study"
            @click="study.show({ kind: 'forecast' })"
          >
            {{ t('study.forecast.open') }}
          </button>
        </div>
      </section>
      <p class="muted hash">
        {{ t('report.hash', { hash: report.eventLogHash }) }}
      </p>
    </template>
  </component>
</template>

<style scoped src="./report/report.css"></style>

<style scoped>
.report {
  position: absolute;
  top: 0.6rem;
  right: 5rem;
  bottom: 0.8rem;
  z-index: 7;
  box-sizing: border-box;
  max-height: calc(100% - 1.4rem);
  width: min(26rem, calc(100% - 1.6rem));
  overflow-y: auto;
  padding: 0.8rem 0.9rem;
  border-radius: 10px;
  border: 1px solid var(--tt-success);
  background: var(--tt-panel-strong);
  color: var(--tt-text);
  font-family: var(--tt-font);
  font-size: 0.85rem;
}

header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.report:not(.embedded) header {
  cursor: grab;
  touch-action: none;
  user-select: none;
}

.report:not(.embedded) header:active {
  cursor: grabbing;
}

.grip {
  margin: 0 0.3rem 0 -0.3rem;
  color: var(--tt-text-faint);
  font-size: 1.1rem;
  stroke-width: 3;
}

h2 {
  flex: 1;
  font-size: 1.1rem;
}

.report.embedded {
  position: static;
  max-height: none;
  width: auto;
  max-width: 60rem;
  margin: 0 auto;
  border-color: var(--tt-border);
  background: transparent;
  overflow: visible;
}

.close,
.reopen {
  border: 1px solid var(--tt-hairline);
  border-radius: 6px;
  background: var(--tt-control);
  color: var(--tt-text);
  cursor: pointer;
  font: inherit;
}

.close {
  padding: 0.1rem 0.45rem;
}

.close:hover,
.reopen:hover {
  background: var(--tt-surface-hover);
}

.reopen {
  position: absolute;
  right: 3.4rem;
  top: 0.6rem;
  z-index: 7;
  padding: 0.35rem 0.8rem;
  border-color: var(--tt-success);
}

.reason {
  margin: 0.4rem 0 0.2rem;
  font-weight: 600;
}

.hash {
  margin-top: 0.6rem;
  word-break: break-all;
}

.highlights {
  border-color: var(--tt-accent);
}

.highlights ul {
  margin: 0;
  padding-left: 1.1rem;
  display: grid;
  gap: 0.3rem;
}
</style>

<style scoped>
/* on a phone the inspector is a sheet at the bottom, not a column at the side */
@media (min-width: 721px) {
  .report.shifted,
  .reopen.shifted {
    right: 24rem;
  }
}

/* a phone has no room to leave free at its right */
@media (max-width: 720px) {
  .report:not(.embedded) {
    right: 0.8rem;
  }
}
</style>
