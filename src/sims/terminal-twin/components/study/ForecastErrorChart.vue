<script setup lang="ts">
/** Every judged ship of one terminal as a mark: how much earlier or later it was done than forecast (#685). */
import { computed } from 'vue'
import { useStudyText } from '../../composables/useStudyText'
import { t, tCount } from '../../i18n/messages'
import type { ForecastReport, ForecastScore } from '../../study/forecast/evaluate'

const props = defineProps<{ report: ForecastReport; scores: ForecastScore[] }>()
const { span, signed, num } = useStudyText()

const SCALES_S = [300, 600, 1200, 1800, 3600, 7200, 14_400, 21_600, 28_800, 43_200, 64_800, 86_400]
/** Marks lie on a few lines under each other, so that equal errors do not hide one another. */
const LINES = 5

const rows = computed(() => props.scores.map((s) => {
  const own = props.report.rows.filter((r) => r.layout === s.layout && r.workload === s.workload && r.checkpoint === s.checkpoint && r[s.predictor] !== null)
  const ranges = props.report.offsets.filter((o) => o.usable && o.layout === s.layout && o.workload === s.workload && o.checkpoint === s.checkpoint && o.predictor === s.predictor)
  const marks = own.flatMap((r) => {
    const p = r[s.predictor]!
    return p.errorS === null ? [] : [{ id: `${r.shift} ${r.call}`, errorS: p.errorS, inRange: p.inRange }]
  })
  return { s, marks, band: ranges.length === 1 ? ranges[0] : null, inside: marks.filter((m) => m.inRange).length }
}))
const scaleS = computed(() => {
  const most = Math.max(0, ...rows.value.flatMap(({ marks, band }) => [...marks.map((m) => Math.abs(m.errorS)), ...(band ? [Math.abs(band.lowS), Math.abs(band.highS)] : [])]))
  return SCALES_S.find((s) => s >= most) ?? Math.ceil(most / 86_400) * 86_400
})
const x = (s: number): string => `${50 + (s / scaleS.value) * 50}%`
const ticks = computed(() => [-1, -0.5, 0, 0.5, 1].map((f) => ({ f, text: f === 0 ? t('study.forecast.chart.zero') : signed(f * scaleS.value) })))
const name = (s: ForecastScore): string => t('study.forecast.chart.row', { by: t(`study.forecast.by.${s.predictor}`), at: t(`study.forecast.at.${s.checkpoint}`) })
const middle = (s: ForecastScore): string => (s.medianS === null ? t('study.forecast.chart.none') : t('study.forecast.chart.middle', { time: signed(s.medianS) }))
/** The ships without a mark. */
const open = (s: ForecastScore): string =>
  [s.unfinished > 0 ? tCount('study.forecast.chart.open', s.unfinished, { n: num(s.unfinished) }) : '', s.missing > 0 ? tCount('study.forecast.chart.missing', s.missing, { n: num(s.missing) }) : ''].filter(Boolean).join(', ')
const words = ({ s, band, inside }: (typeof rows.value)[number]): string =>
  [tCount('study.forecast.chart.ships', s.calls, { n: num(s.calls) }), middle(s), band ? t('study.forecast.chart.inside', { n: num(inside), of: num(s.ranges), from: signed(band.lowS), to: signed(band.highS) }) : '', open(s)].filter(Boolean).join(', ')
const markText = (m: { id: string; errorS: number }): string => `${m.id}: ${m.errorS === 0 ? t('study.forecast.chart.zero') : t(m.errorS > 0 ? 'study.cranes.later' : 'study.cranes.earlier', { time: span(m.errorS) })}`
</script>

<template>
  <figure data-testid="tt-study-error-chart">
    <figcaption>{{ t('study.forecast.chart.title', { workload: scores[0].workload }) }}</figcaption>
    <p class="muted key">
      <span><i class="mark" />{{ t('study.forecast.key.ship') }}</span>
      <template v-if="rows.some((r) => r.band)">
        <span><i class="mark out" />{{ t('study.forecast.key.out') }}</span>
        <span><i class="band" />{{ t('study.forecast.key.band') }}</span>
      </template>
      <span><i class="middle" />{{ t('study.forecast.key.middle') }}</span>
    </p>
    <div
      v-for="r in rows"
      :key="`${r.s.checkpoint} ${r.s.predictor}`"
      class="row"
      :data-by="r.s.predictor"
      data-testid="tt-study-error-row"
    >
      <span class="name">{{ name(r.s) }}</span>
      <span
        class="track"
        role="img"
        :aria-label="`${name(r.s)}: ${words(r)}`"
      >
        <i
          v-if="r.band"
          class="band"
          :style="{ left: x(r.band.lowS), right: `calc(100% - ${x(r.band.highS)})` }"
        />
        <i class="zero" />
        <i
          v-for="(m, i) in r.marks"
          :key="m.id"
          class="mark"
          :class="{ out: m.inRange === false }"
          :style="{ left: x(m.errorS), top: `${((i % LINES) + 1) * (100 / (LINES + 1))}%` }"
          :title="markText(m)"
        />
        <i
          v-if="r.s.medianS !== null"
          class="middle"
          :style="{ left: x(r.s.medianS) }"
        />
      </span>
      <span class="when">{{ middle(r.s) }}<small v-if="open(r.s)">{{ open(r.s) }}</small></span>
    </div>
    <div
      class="row axis"
      aria-hidden="true"
    >
      <span class="track"><span
        v-for="k in ticks"
        :key="k.f"
        :class="{ half: Math.abs(k.f) === 0.5 }"
        :style="{ left: `${50 + k.f * 50}%`, transform: `translateX(${-50 - Math.trunc(k.f) * 50}%)` }"
      >{{ k.text }}</span></span>
    </div>
  </figure>
</template>

<style scoped src="../modals/runsDialog.css"></style>
<style scoped>
figure {
  margin: 0;
}

figcaption {
  font-size: 0.95rem;
  font-weight: 650;
}

.row {
  display: grid;
  grid-template-columns: 11rem minmax(0, 1fr) 11rem;
  gap: 0.2rem 0.8rem;
  align-items: center;
  margin-top: 0.5rem;
  font-size: var(--tt-text-sm);
}

.row[data-by='plan'] {
  --series: var(--tt-data-0);
}

.row[data-by='rate'] {
  --series: var(--tt-data-1);
}

.track {
  position: relative;
  height: 2.4rem;
  background: var(--tt-surface-sunken);
  border-radius: var(--tt-radius-sm);
}

.track > i {
  position: absolute;
}

.mark {
  width: 9px;
  height: 9px;
  background: var(--series, var(--tt-data-0));
  border: 1px solid var(--tt-surface);
  border-radius: 50%;
}

.track > .mark {
  margin: -4.5px 0 0 -4.5px;
}

.mark.out {
  background: var(--tt-surface);
  border: 2px solid var(--series, var(--tt-data-0));
  border-radius: 0;
  transform: rotate(45deg);
}

.track > .band {
  top: 0;
  bottom: 0;
}

.band {
  background: color-mix(in srgb, var(--series, var(--tt-data-0)) 22%, transparent);
  border-right: 1px solid var(--series, var(--tt-data-0));
  border-left: 1px solid var(--series, var(--tt-data-0));
}

.track > .zero {
  inset: -0.25rem auto -0.25rem 50%;
  border-left: 1px solid var(--tt-border-strong);
}

.track > .middle {
  top: 0;
  bottom: 0;
  width: 3px;
  margin-left: -1.5px;
}

.middle {
  background: var(--tt-text);
}

.when {
  font-variant-numeric: tabular-nums;
}

.when small {
  display: block;
  color: var(--tt-text-muted);
}

.axis {
  margin-top: 0.2rem;
  color: var(--tt-text-muted);
}

.axis .track {
  grid-column: 2;
  height: 1.3rem;
  background: none;
}

.axis .track span {
  position: absolute;
  white-space: nowrap;
}

.key {
  display: flex;
  flex-wrap: wrap;
  gap: 0.2rem 1rem;
  margin: 0.3rem 0;
}

.key i {
  display: inline-block;
  margin-right: 0.4rem;
}

.key .band {
  width: 1.3rem;
  height: 0.75rem;
  vertical-align: -1px;
}

.key .middle {
  width: 3px;
  height: 0.8rem;
  vertical-align: -2px;
}

@media (max-width: 640px) {
  .row {
    grid-template-columns: minmax(0, 1fr) auto;
  }

  .track,
  .axis .track {
    grid-row: 2;
    grid-column: 1 / -1;
  }

  .axis .half {
    display: none;
  }
}
</style>
