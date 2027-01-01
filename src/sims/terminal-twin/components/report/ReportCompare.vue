<script setup lang="ts">
/** The final report's baseline card (#634): pin this run, and read a later run against the pinned one. */
import { computed } from 'vue'
import { compareRuns, comparisonWarnings } from '../../modules/runComparison'
import { settingsText, warmUpText, type RunSummary } from '../../modules/runSummary'
import { scenarioDisplayName } from '../../modules/scenarioPicker'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const props = defineProps<{ run: RunSummary }>()
const store = useTwinStore()

const isBaseline = computed(() => store.baseline === props.run)
/** The baseline to read this run against: none while nothing, or this very run, is pinned. */
const base = computed(() => (isBaseline.value ? null : store.baseline))
const rows = computed(() => (base.value ? compareRuns(base.value, props.run, store.fmt) : []))
const warnings = computed(() => (base.value ? comparisonWarnings(base.value, props.run) : []))
const facts = computed(() => {
  const b = base.value
  if (!b) return []
  const row = (label: string, of: (s: RunSummary) => string) => ({ label, baseline: of(b), current: of(props.run) })
  return [
    row(t('report.copy.scenario'), (s) => t('report.copy.scenarioValue', { name: scenarioDisplayName(s.scenario), settings: settingsText(s) })),
    row(t('report.copy.seed'), (s) => String(s.seed)),
    row(t('report.copy.warmUp'), (s) => warmUpText(s, store.fmt)),
    row(t('report.copy.measured'), (s) => store.fmt.duration(s.measuredS)),
  ]
})
</script>

<template>
  <section
    class="card"
    data-testid="tt-report-compare"
  >
    <h3>{{ t('report.compare') }}</h3>
    <p
      v-if="!base"
      class="muted"
    >
      {{ t(isBaseline ? 'report.compare.isBaseline' : 'report.compare.hint') }}
    </p>
    <template v-else>
      <ul
        v-if="warnings.length > 0"
        class="warnings"
        data-testid="tt-report-compare-warnings"
      >
        <li
          v-for="w in warnings"
          :key="w"
        >
          {{ t(w) }}
        </li>
      </ul>
      <div class="scroll">
        <table>
          <thead>
            <tr>
              <td />
              <th scope="col">
                {{ t('report.compare.baseline') }}
              </th>
              <th scope="col">
                {{ t('report.compare.current') }}
              </th>
              <th scope="col">
                {{ t('report.compare.changeHead') }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="f in facts"
              :key="f.label"
              class="fact"
            >
              <th scope="row">
                {{ f.label }}
              </th>
              <td>{{ f.baseline }}</td>
              <td>{{ f.current }}</td>
              <td />
            </tr>
            <tr
              v-for="r in rows"
              :key="r.id"
              :data-testid="`tt-report-compare-${r.id}`"
            >
              <th scope="row">
                {{ r.label }}
              </th>
              <td>{{ r.baseline }}</td>
              <td>{{ r.current }}</td>
              <td>{{ r.change }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
    <div class="exports">
      <button
        v-if="!run.failed && !isBaseline"
        type="button"
        class="export-btn"
        data-testid="tt-report-pin"
        @click="store.setBaseline(run)"
      >
        {{ t(store.baseline ? 'report.compare.replace' : 'report.compare.pin') }}
      </button>
      <button
        v-if="store.baseline"
        type="button"
        class="export-btn"
        data-testid="tt-report-unpin"
        @click="store.setBaseline(null)"
      >
        {{ t('report.compare.clear') }}
      </button>
    </div>
  </section>
</template>

<style scoped src="./report.css"></style>

<style scoped>
.exports {
  margin-top: 0.4rem;
}

.warnings {
  margin: 0 0 0.4rem;
  padding-left: 1.1rem;
  color: var(--tt-warn);
  font-size: 0.8rem;
}

.fact td,
.fact th {
  color: var(--tt-text-muted);
}
</style>
