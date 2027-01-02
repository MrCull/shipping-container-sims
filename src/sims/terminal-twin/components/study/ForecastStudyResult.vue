<script setup lang="ts">
/** How good the forecasts of a ship's finish were (#665): per workload and moment, beside a simple rate. */
import { computed } from 'vue'
import ForecastErrorChart from './ForecastErrorChart.vue'
import { useStudyText } from '../../composables/useStudyText'
import type { ForecastResult } from '../../worker/study'
import { t, tCount } from '../../i18n/messages'

const props = defineProps<{ result: ForecastResult }>()
const { span, signed, num } = useStudyText()
const SHOWN_CALLS = 200
const report = computed(() => props.result.report)
const time = (s: number | null): string => (s === null ? '–' : span(s))
const change = (s: number | null): string => (s === null ? '–' : signed(s))
const gain = (s: number | null): string => (s === null ? '–' : t(s < 0 ? 'study.forecast.bigger' : 'study.forecast.smaller', { time: span(Math.abs(s)) }))
const split = computed(() => t('study.forecast.split', { fit: report.value.split.fit.days.length, calibration: report.value.split.calibration.days.length, test: report.value.split.test.days.length }))
const noRange = computed(() => report.value.scores.some((s) => s.calls > 0 && s.ranges === 0))
const rows = computed(() => report.value.rows.slice(0, SHOWN_CALLS))

/** The first forecast, over everything judged. */
const finding = computed(() => {
  const first = report.value.scores.filter((s) => s.checkpoint === 'initial' && s.predictor === 'plan' && s.medianS !== null)
  if (first.length === 0) return t('study.forecast.nothing')
  return first.map((s) => {
    const rate = report.value.scores.find((r) => r.layout === s.layout && r.workload === s.workload && r.checkpoint === 'initial' && r.predictor === 'rate')
    const said = t(s.medianS! > 0 ? 'study.forecast.late' : 'study.forecast.early', { workload: s.workload, time: span(s.medianS!), calls: s.calls })
    // over the same ships only
    return rate?.medianSizeS != null && rate.calls === s.calls ? `${said} ${t('study.forecast.closer', { plan: span(s.medianSizeS!), rate: span(rate.medianSizeS) })}` : said
  }).join(' ')
})
/** One chart for each terminal and workload. */
const charts = computed(() => [...new Set(report.value.scores.map((s) => `${s.layout} ${s.workload}`))].map((id) => ({ id, scores: report.value.scores.filter((s) => `${s.layout} ${s.workload}` === id) })))
</script>

<template>
  <section
    class="result"
    data-testid="tt-study-forecast"
    :data-basis="report.basis"
  >
    <p
      class="conclusion"
      role="status"
      data-testid="tt-study-finding"
    >
      {{ finding }}
    </p>
    <p
      v-if="result.partial"
      data-testid="tt-study-partial"
    >
      {{ t('study.forecast.partial', { done: result.partial.done, of: result.partial.of }) }}
    </p>
    <p
      v-if="result.data.failed"
      class="error"
      data-testid="tt-study-failed-days"
    >
      {{ tCount('study.forecast.failed', result.data.failed.length, { n: num(result.data.failed.length) }) }}
    </p>
    <ForecastErrorChart
      v-for="c in charts"
      :key="c.id"
      :report="report"
      :scores="c.scores"
    />
    <p
      v-if="charts.length"
      class="muted"
    >
      {{ t('study.forecast.chart.note') }}
    </p>
    <p class="muted">
      <b data-testid="tt-study-basis">{{ t(`study.forecast.basis.${report.basis}`) }}</b> {{ split }}
    </p>
    <h3>{{ t('study.forecast.figures') }}</h3>
    <div class="scroll">
      <table>
        <thead>
          <tr>
            <th>{{ t('study.forecast.col.forecast') }}</th>
            <th>{{ t('study.forecast.col.calls') }}</th>
            <th>{{ t('study.forecast.col.bias') }}</th>
            <th>{{ t('study.forecast.col.size') }}</th>
            <th>{{ t('study.forecast.col.inside') }}</th>
            <th>{{ t('study.forecast.col.width') }}</th>
            <th>{{ t('study.forecast.col.score') }}</th>
            <th>{{ t('study.forecast.col.open') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="s in report.scores"
            :key="`${s.layout}-${s.workload}-${s.checkpoint}-${s.predictor}`"
            data-testid="tt-study-score"
          >
            <th>{{ s.workload }}, {{ t(`study.forecast.at.${s.checkpoint}`) }}, {{ t(`study.forecast.by.${s.predictor}`) }}</th>
            <td>{{ num(s.calls) }}</td>
            <td>{{ change(s.medianS) }}</td>
            <td>{{ time(s.medianSizeS) }}</td>
            <td>{{ s.coverage === null ? '–' : t('study.percentOf', { pct: num(s.coverage * 100), n: num(s.ranges) }) }}</td>
            <td>{{ time(s.widthS) }}</td>
            <td>{{ time(s.scoreS) }}</td>
            <td>{{ num(s.unfinished) }} / {{ num(s.missing) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p class="muted">
      {{ t('study.forecast.note') }}
    </p>
    <p
      v-if="noRange"
      class="muted"
      data-testid="tt-study-no-range"
    >
      {{ t('study.forecast.noRange', { n: report.minDays }) }}
    </p>
    <ul class="muted">
      <li
        v-for="p in report.paired.filter((x) => x.calls > 0)"
        :key="`${p.layout}-${p.workload}-${p.checkpoint}-${p.against}`"
      >
        {{ p.workload }}, {{ p.checkpoint === 'both' ? '' : `${t(`study.forecast.at.${p.checkpoint}`)}, ` }}{{ t(`study.forecast.pair.${p.against}`, { better: num(p.better), calls: num(p.calls), gain: gain(p.gainS) }) }}
      </li>
    </ul>
    <p
      v-if="report.censored.unfinished > 0"
      class="error"
      data-testid="tt-study-censored"
    >
      {{ tCount('study.forecast.unfinished', report.censored.unfinished, { n: num(report.censored.unfinished) }) }}
    </p>
    <p
      v-if="report.censored.finishedBeforeRefresh > 0"
      class="muted"
    >
      {{ tCount('study.forecast.doneWithinHour', report.censored.finishedBeforeRefresh, { n: num(report.censored.finishedBeforeRefresh) }) }}
    </p>
    <details>
      <summary>{{ t('study.forecast.each') }}</summary>
      <div class="scroll">
        <table>
          <thead>
            <tr>
              <th>{{ t('study.forecast.col.call') }}</th>
              <th>{{ t('study.forecast.col.made') }}</th>
              <th>{{ t('study.forecast.col.error') }}</th>
              <th>{{ t('study.forecast.col.rateError') }}</th>
              <th>{{ t('study.forecast.col.range') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="r in rows"
              :key="`${r.shift}-${r.call}-${r.checkpoint}`"
            >
              <th>{{ r.shift }}, {{ r.call }}</th>
              <td>{{ t(`study.forecast.at.${r.checkpoint}`) }}</td>
              <td>{{ r.status === 'scored' ? change(r.plan.errorS) : t(`study.forecast.status.${r.status}`) }}</td>
              <td>{{ change(r.rate?.errorS ?? null) }}</td>
              <td>{{ r.plan.inRange === null ? '–' : t(r.plan.inRange ? 'study.forecast.in' : 'study.forecast.out') }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p
        v-if="report.rows.length > rows.length"
        class="muted"
      >
        {{ t('study.forecast.more', { n: num(report.rows.length - rows.length) }) }}
      </p>
    </details>
    <div
      v-if="result.excluded.length"
      class="muted"
      data-testid="tt-study-excluded"
    >
      {{ t('study.forecast.excluded') }}
      <ul lang="en">
        <li
          v-for="(e, i) in result.excluded"
          :key="i"
        >
          {{ e.record }}: {{ e.message }}
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped src="../modals/runsDialog.css"></style>
<style scoped src="./study.css"></style>
<style scoped>
summary {
  cursor: pointer;
  font-size: var(--tt-text-sm);
}
</style>
