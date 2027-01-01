<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { fixtures } from '../../scenario/fixtures'
import { t, tCount, type MessageKey } from '../../i18n/messages'
import { scenarioDisplayName } from '../../modules/scenarioPicker'
import { DISPATCH_STRATEGIES, GUARD_KPI, GUARD_TOLERANCE_PCT, kpiOf, pairDifference, PRIMARY_KPI, strategySettings, type PairSide, type SeedPair } from '../../modules/strategyComparison'
import { paramNumber } from '../../modules/strategyTuning'
import { useCompareStore } from '../../store/compareStore'
import { resolveScenario, scenarioCatalogue, useTwinStore } from '../../store/twinStore'
import type { Comparison } from '../../experiment/statistics'
import type { ScenarioConfig } from '../../scenario/types'

/** Compares two dispatch strategies of the shuttle carriers over paired seeds (#653), from the start screen or the settings. */
const c = useCompareStore()
const fmt = computed(() => useTwinStore().fmt)
const dialog = ref<HTMLElement | null>(null)
const openedFrom = document.activeElement
onMounted(() => dialog.value?.focus())
onBeforeUnmount(() => {
  if (openedFrom instanceof HTMLElement) openedFrom.focus({ preventScroll: true })
})

/** Scenarios with shuttle carriers: the others never ask for a dispatch. */
const catalogue = scenarioCatalogue()
const groups = [
  { label: 'compare.benches', names: catalogue.filter((s) => s.kind === 'fixture' && fixtures[s.name].shcs?.length).map((s) => s.name) },
  { label: 'compare.scenarios', names: catalogue.filter((s) => s.kind === 'preset').map((s) => s.name) },
] as const

const running = computed(() => c.status === 'running')
const hoursText = (s: number): string => fmt.value.number(s / 3600, 2)

const settingsText = (config: ScenarioConfig): string =>
  strategySettings(config).map((s) => `${s.label}: ${paramNumber(fmt.value, s.value)}`).join(', ') || t('compare.noSettings')

/** The numbers a side would run with. */
function settingsOf(strategy: string): string {
  const own = resolveScenario(c.scenario)
  return settingsText({ ...own, decisions: { ...own.decisions, points: { ...own.decisions?.points, shcDispatch: { strategy } } } })
}

const planText = computed(() => {
  const q = c.question
  if (!q) return ''
  return tCount('compare.plan', q.seeds.length, { pairs: q.seeds.length, runs: q.seeds.length * 2, hours: hoursText(q.warmUpS + q.measuredS) })
})

const total = computed(() => c.asked?.plan.replicates.length ?? 0)
const askedText = computed(() => {
  const q = c.asked?.question
  return q ? t('compare.resultOf', { scenario: scenarioDisplayName(q.scenario), challenger: q.challenger, baseline: q.baseline, warmUp: hoursText(q.warmUpS), measured: hoursText(q.measuredS) }) : ''
})

/** The strategies of the result and the numbers they ran with. */
const sides = computed(() => c.pairs.slice(0, 1).flatMap((p) => [p.baseline, p.challenger]).map((s) => `${s.strategy}: ${settingsText(s.scenario)}`))

const KPIS = [PRIMARY_KPI, GUARD_KPI] as const
type Kpi = (typeof KPIS)[number]
const kpiLabel = (kpi: Kpi): string => t(`compare.kpi.${kpi}`)
/** Empty driving is a ratio in the report and a percentage here; rounded only for show. */
const scale = (kpi: Kpi): number => (kpi === PRIMARY_KPI ? 100 : 1)
const shown = (kpi: Kpi, v: number | null): string => (v === null ? t('unit.none') : fmt.value.number(v * scale(kpi), 2))
const signed = (kpi: Kpi, v: number | null): string => (v !== null && v > 0 ? `+${shown(kpi, v)}` : shown(kpi, v))
const meanText = (kpi: Kpi, m: Comparison['baseline']): string => tCount('compare.mean', m.n, { value: shown(kpi, m.mean), n: m.n })

const VERDICTS = { better: 'better', worse: 'worse', 'no difference detected': 'open', 'insufficient data': 'short' } as const
const rows = computed(() => {
  const o = c.outcome
  if (!o) return []
  const guard: MessageKey = o.guard.status === 'insufficient data' ? 'compare.verdict.short' : `compare.guard.${o.guard.status}`
  return ([[PRIMARY_KPI, o.primary, `compare.verdict.${VERDICTS[o.primary.verdict]}`], [GUARD_KPI, o.guardKpi, guard]] as const).map(([kpi, k, verdict]) => ({
    label: kpiLabel(kpi),
    baseline: meanText(kpi, k.baseline),
    challenger: meanText(kpi, k.configStats),
    pairs: k.n,
    difference: signed(kpi, k.meanDiff),
    interval: k.ci ? t('compare.interval', { from: signed(kpi, k.ci[0]), to: signed(kpi, k.ci[1]) }) : t('unit.none'),
    verdict: t(verdict),
  }))
})

/** Why a run gives no figure. */
function notes(side: PairSide): string[] {
  const { strategy, result } = side
  if (!result) return []
  if (!side.valid) return [t('compare.failed', { strategy, reason: result.error ?? result.firstError ?? tCount('compare.invariants', result.invariantViolations, { n: result.invariantViolations }) })]
  return KPIS.filter((kpi) => kpiOf(side, kpi) === null).map((kpi) => t('compare.noValue', { strategy, kpi: kpiLabel(kpi) }))
}
const pairNotes = (p: SeedPair): string => [...notes(p.baseline), ...notes(p.challenger)].join('; ')
</script>

<template>
  <div
    class="backdrop"
    @click.self="c.open = false"
  >
    <section
      ref="dialog"
      class="compare"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tt-compare-title"
      tabindex="-1"
      data-testid="tt-compare"
    >
      <h2 id="tt-compare-title">
        {{ t('compare.title') }}
      </h2>
      <p class="muted">
        {{ t('compare.intro') }}
      </p>

      <form
        novalidate
        @submit.prevent="c.start()"
      >
        <fieldset :disabled="running">
          <legend>{{ t('compare.question') }}</legend>
          <div class="grid">
            <label class="wide">
              <span>{{ t('compare.scenario') }}</span>
              <select
                v-model="c.scenario"
                name="compare-scenario"
              >
                <optgroup
                  v-for="g in groups"
                  :key="g.label"
                  :label="t(g.label)"
                >
                  <option
                    v-for="n in g.names"
                    :key="n"
                    :value="n"
                  >{{ scenarioDisplayName(n) }}</option>
                </optgroup>
              </select>
            </label>
            <label>
              <span>{{ t('compare.baseline') }}</span>
              <select
                v-model="c.baseline"
                name="compare-baseline"
              >
                <option
                  v-for="s in DISPATCH_STRATEGIES"
                  :key="s"
                >{{ s }}</option>
              </select>
              <small>{{ settingsOf(c.baseline) }}</small>
            </label>
            <label>
              <span>{{ t('compare.challenger') }}</span>
              <select
                v-model="c.challenger"
                name="compare-challenger"
              >
                <option
                  v-for="s in DISPATCH_STRATEGIES"
                  :key="s"
                >{{ s }}</option>
              </select>
              <small>{{ settingsOf(c.challenger) }}</small>
            </label>
            <label>
              <span>{{ t('compare.warmUp') }}</span>
              <input
                v-model="c.warmUpText"
                inputmode="decimal"
                name="compare-warm-up"
              >
            </label>
            <label>
              <span>{{ t('compare.measured') }}</span>
              <input
                v-model="c.measuredText"
                inputmode="decimal"
                name="compare-measured"
              >
            </label>
            <label class="wide">
              <span>{{ t('compare.seeds') }}</span>
              <input
                v-model="c.seedsText"
                name="compare-seeds"
              >
              <small>{{ t('compare.seedsHint') }}</small>
            </label>
          </div>
          <p class="muted">
            {{ t('compare.rules', { pct: fmt.percent(GUARD_TOLERANCE_PCT) }) }}
          </p>
        </fieldset>

        <p
          v-if="c.problem || c.failure"
          class="error"
          role="alert"
          data-testid="tt-compare-problem"
        >
          {{ c.problem ?? c.failure }}
        </p>
        <div class="go">
          <button
            v-if="running"
            type="button"
            class="btn"
            data-testid="tt-compare-cancel"
            @click="c.cancel()"
          >
            {{ t('compare.cancel') }}
          </button>
          <button
            v-else
            type="submit"
            class="btn primary"
            :disabled="c.problem !== null"
            data-testid="tt-compare-start"
          >
            {{ t('compare.start') }}
          </button>
          <span
            v-if="!running"
            class="muted"
            data-testid="tt-compare-plan"
          >{{ planText }}</span>
          <template v-else>
            <progress
              :value="c.results.length"
              :max="total"
              :aria-label="t('compare.progress', { done: c.results.length, total })"
            />
            <span
              class="muted"
              role="status"
              data-testid="tt-compare-progress"
            >{{ t('compare.progress', { done: c.results.length, total }) }}</span>
          </template>
        </div>
        <p
          v-if="running"
          class="muted"
        >
          {{ t('compare.closeHint') }}
        </p>
      </form>

      <section
        v-if="c.asked"
        class="result"
        data-testid="tt-compare-result"
      >
        <h3>{{ t('compare.result') }}</h3>
        <p class="muted">
          {{ askedText }}
          <span
            v-for="s in sides"
            :key="s"
            class="side"
          >{{ s }}</span>
        </p>
        <p
          v-if="c.status === 'cancelled'"
          class="conclusion"
          data-testid="tt-compare-conclusion"
        >
          {{ t('compare.cancelled', { done: c.results.length, total }) }}
        </p>
        <template v-if="c.outcome">
          <p
            class="conclusion"
            role="status"
            data-testid="tt-compare-conclusion"
            :data-conclusion="c.outcome.conclusion"
          >
            {{ t(`compare.conclusion.${c.outcome.conclusion}`, { challenger: c.asked.question.challenger, baseline: c.asked.question.baseline }) }}
          </p>
          <div class="scroll">
            <table data-testid="tt-compare-measures">
              <thead>
                <tr>
                  <th scope="col">
                    {{ t('compare.col.measure') }}
                  </th>
                  <th scope="col">
                    {{ c.asked.question.baseline }}
                  </th>
                  <th scope="col">
                    {{ c.asked.question.challenger }}
                  </th>
                  <th scope="col">
                    {{ t('compare.col.pairs') }}
                  </th>
                  <th scope="col">
                    {{ t('compare.col.difference') }}
                  </th>
                  <th scope="col">
                    {{ t('compare.col.interval') }}
                  </th>
                  <th scope="col">
                    {{ t('compare.col.verdict') }}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="r in rows"
                  :key="r.label"
                >
                  <th scope="row">
                    {{ r.label }}
                  </th>
                  <td>{{ r.baseline }}</td>
                  <td>{{ r.challenger }}</td>
                  <td>{{ r.pairs }}</td>
                  <td>{{ r.difference }}</td>
                  <td>{{ r.interval }}</td>
                  <td>{{ r.verdict }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>

        <template v-if="c.results.length > 0">
          <h3>{{ t('compare.byPair') }}</h3>
          <div class="scroll">
            <table data-testid="tt-compare-pairs">
              <thead>
                <tr>
                  <th
                    scope="col"
                    rowspan="2"
                  >
                    {{ t('compare.col.seed') }}
                  </th>
                  <th
                    v-for="kpi in KPIS"
                    :key="kpi"
                    scope="colgroup"
                    colspan="3"
                  >
                    {{ kpiLabel(kpi) }}
                  </th>
                  <th
                    scope="col"
                    rowspan="2"
                  >
                    {{ t('compare.col.note') }}
                  </th>
                </tr>
                <tr>
                  <template
                    v-for="kpi in KPIS"
                    :key="kpi"
                  >
                    <th scope="col">
                      {{ c.asked.question.baseline }}
                    </th>
                    <th scope="col">
                      {{ c.asked.question.challenger }}
                    </th>
                    <th scope="col">
                      {{ t('compare.col.difference') }}
                    </th>
                  </template>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="p in c.pairs"
                  :key="p.seed"
                  :data-seed="p.seed"
                >
                  <th scope="row">
                    {{ p.seed }}
                  </th>
                  <template
                    v-for="kpi in KPIS"
                    :key="kpi"
                  >
                    <td>{{ shown(kpi, kpiOf(p.baseline, kpi)) }}</td>
                    <td>{{ shown(kpi, kpiOf(p.challenger, kpi)) }}</td>
                    <td>{{ signed(kpi, pairDifference(p, kpi)) }}</td>
                  </template>
                  <td class="note">
                    {{ pairNotes(p) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="muted">
            {{ t('compare.differenceNote') }}
          </p>
          <details>
            <summary>{{ t('compare.reproduce') }}</summary>
            <p
              v-for="p in c.pairs"
              :key="p.seed"
            >
              <code>{{ p.baseline.command }}</code>
              <code>{{ p.challenger.command }}</code>
            </p>
          </details>
        </template>
      </section>

      <div class="end">
        <button
          type="button"
          class="btn"
          data-testid="tt-compare-close"
          @click="c.open = false"
        >
          {{ t('compare.close') }}
        </button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.backdrop {
  position: absolute;
  inset: 0;
  z-index: 70; /* over the start screen and the settings, which open it */
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
  background: var(--tt-scrim);
}

.compare {
  display: flex;
  flex-direction: column;
  gap: 0.9rem;
  width: min(60rem, 100%);
  max-height: 100%;
  overflow: auto;
  padding: 1.5rem 1.6rem;
  background: var(--tt-surface);
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-lg);
  box-shadow: var(--tt-shadow-lg);
  color: var(--tt-text);
  font-family: var(--tt-font);
}

.compare:focus-visible {
  outline: none;
}

h2 {
  font-size: 1.25rem;
  font-weight: 700;
}

h3,
legend {
  margin-bottom: 0.4rem;
  font-size: 0.95rem;
  font-weight: 650;
}

form,
.result {
  display: flex;
  flex-direction: column;
  gap: 0.7rem;
}

.result {
  padding-top: 0.9rem;
  border-top: 1px solid var(--tt-hairline);
}

fieldset {
  min-width: 0;
  padding: 0;
  border: none;
}

.grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.75rem 0.9rem;
  margin-bottom: 0.7rem;
}

.wide {
  grid-column: 1 / -1;
}

label {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  font-size: var(--tt-text-sm);
  font-weight: 500;
  color: var(--tt-text-muted);
}

small {
  font-weight: 400;
}

input,
select {
  min-width: 0;
  height: 2.25rem;
  padding: 0 0.7rem;
  font: inherit;
  color: var(--tt-text);
  background: var(--tt-surface-sunken);
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-sm);
}

input:focus-visible,
select:focus-visible {
  outline: none;
  border-color: var(--tt-accent);
  box-shadow: var(--tt-ring);
}

.muted {
  font-size: var(--tt-text-sm);
  line-height: 1.5;
  color: var(--tt-text-muted);
}

.side {
  display: block;
}

.error {
  font-size: var(--tt-text-sm);
  color: var(--tt-danger);
}

.conclusion {
  padding: 0.6rem 0.8rem;
  font-weight: 600;
  background: var(--tt-surface-sunken);
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-sm);
}

.go {
  display: flex;
  flex-wrap: wrap;
  gap: 0.8rem;
  align-items: center;
}

progress {
  flex: 1;
  min-width: 8rem;
  accent-color: var(--tt-accent);
}

.end {
  display: flex;
  justify-content: flex-end;
}

.btn {
  height: 2.4rem;
  padding: 0 1rem;
  font-size: var(--tt-text-sm);
  font-weight: 550;
  color: var(--tt-text);
  background: var(--tt-control);
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-sm);
}

.btn:hover:not(:disabled) {
  background: var(--tt-control-hover);
}

.btn.primary {
  color: var(--tt-on-accent);
  background: var(--tt-accent);
  border-color: var(--tt-accent);
}

.btn:disabled {
  opacity: 0.5;
}

/* A wide table scrolls in its own box, never the window. */
.scroll {
  overflow-x: auto;
}

table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.78rem;
  font-variant-numeric: tabular-nums;
}

th,
td {
  padding: 0.3rem 0.5rem;
  text-align: right;
  font-weight: 400;
  border-bottom: 1px solid var(--tt-hairline);
}

thead th {
  color: var(--tt-text-muted);
  font-weight: 550;
  vertical-align: bottom;
}

th:first-child,
.note {
  text-align: left;
}

thead tr + tr th:first-child {
  text-align: right;
}

details {
  font-size: var(--tt-text-sm);
}

summary {
  cursor: pointer;
}

code {
  display: block;
  margin-top: 0.35rem;
  font-family: var(--tt-font-mono);
  font-size: 0.72rem;
  overflow-wrap: anywhere;
}

@media (max-width: 560px) {
  .grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
