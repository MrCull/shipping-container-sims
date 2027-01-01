<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { fixtures } from '../../scenario/fixtures'
import { t, tCount } from '../../i18n/messages'
import { scenarioDisplayName } from '../../modules/scenarioPicker'
import { DISPATCH_STRATEGIES, GUARD_KPI, GUARD_TOLERANCE_PCT, guardKey, kpiOf, pairDifference, PRIMARY_KPI, strategySettings, type PairSide, type SeedPair, verdictKey } from '../../modules/strategyComparison'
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

/** The numbers the sides would run with. */
const chosen = computed(() => resolveScenario(c.scenario))
function settingsOf(strategy: string): string {
  const own = chosen.value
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
function shown(kpi: Kpi, v: number | null): string {
  if (v === null) return t('unit.none')
  const x = v * scale(kpi)
  // two decimals, more where those would show a small figure as zero: an interval just short of zero is conclusive
  return fmt.value.number(x, x !== 0 && Math.abs(x) < 0.005 ? 6 : 2)
}
const signed = (kpi: Kpi, v: number | null): string => (v !== null && v > 0 ? `+${shown(kpi, v)}` : shown(kpi, v))
const meanText = (kpi: Kpi, m: Comparison['baseline']): string => tCount('compare.mean', m.n, { value: shown(kpi, m.mean), n: m.n })

const rows = computed(() => {
  const o = c.outcome
  if (!o) return []
  return ([[PRIMARY_KPI, o.primary, verdictKey(o.primary.verdict)], [GUARD_KPI, o.guardKpi, guardKey(o.guard.status)]] as const).map(([kpi, k, verdict]) => ({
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
  return KPIS.filter((kpi) => kpiOf(side, kpi) === null).map((kpi) => t(`compare.noValue.${kpi}`, { strategy }))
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
      class="panel"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tt-compare-title"
      tabindex="-1"
      data-tt-popup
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

<style scoped src="./runsDialog.css"></style>
