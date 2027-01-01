<script setup lang="ts">
/** Why a pad was chosen, and what another rule takes for the same request (#656). Keyed by event, so what was tried goes with it. */
import { computed, shallowRef } from 'vue'
import type { DecisionsConfig, EventOf, WtpPadSelectionRequest } from '../../engine'
import { PAD_RULES, recordedPad, scorePads, startRule, type PadRow, type PadRule, type PadRuleName } from '../../modules/padChoice'
import { paramKey, parseParam, tunableParams, type ParamTexts } from '../../modules/strategyTuning'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'
import StrategyParamField from '../setup/StrategyParamField.vue'

const props = defineProps<{ request: WtpPadSelectionRequest; resolved: EventOf<'DecisionResolved'> | null }>()
const store = useTwinStore()
const DP = 'wtpPadSelection'

const decisions = store.config?.decisions
const recorded = props.resolved && recordedPad(props.resolved, decisions)
const start = startRule(recorded, decisions)

const name = shallowRef<PadRuleName>(start.name)
/** The numbers as typed, by param; the start rule's where nothing is typed. */
const texts = shallowRef<ParamTexts>({})
const asDecisions = computed((): DecisionsConfig => ({ points: { [DP]: { strategy: name.value, ...(name.value === 'balanced' ? { params: { ...start.weights } } : {}) } } }))
const fields = computed(() => tunableParams(asDecisions.value, texts.value, DP).map((f) => ({ ...f, changed: f.text !== String(f.spec.default) })))

const setText = (param: string, text: string): void => {
  texts.value = { ...texts.value, [paramKey(DP, param)]: text }
}
function backToStart(): void {
  name.value = start.name
  texts.value = {}
}

/** The rule as set here; null while a number is not valid. */
const rule = computed((): PadRule | null => {
  const weights = { ...start.weights }
  for (const f of fields.value) {
    const value = parseParam(f.text, f.spec)
    if (value === null) return null
    weights[f.name as keyof typeof weights] = value
  }
  return { name: name.value, weights }
})
const scores = computed(() => rule.value && scorePads(props.request, rule.value, [recorded?.padId ?? null]))

/** The table no longer shows the rule of the run. */
const trial = computed(() => JSON.stringify(rule.value) !== JSON.stringify(recorded?.rule ?? null))
const caption = computed(() => t('inspector.pad.table', { rule: name.value }))

const padName = (id: string | null): string => id ?? t('inspector.pad.none')
const m = (v: number): string => store.fmt.number(v, 1)
function part(row: PadRow, value: string, metres: number): string {
  if (!row.load) return t('inspector.pad.cell.missing')
  return name.value === 'balanced' ? t('inspector.pad.cell', { value, metres: m(metres) }) : t('inspector.pad.cell.unused', { value })
}
const answer = computed(() => (recorded ? t(`inspector.pad.by.${recorded.by}`, { pad: padName(recorded.padId), strategy: recorded.strategy ?? '' }) : t('inspector.pad.open')))
const mismatch = recorded?.rule && !recorded.reproduced ? t('inspector.pad.mismatch', { strategy: recorded.rule.name, pad: padName(scorePads(props.request, recorded.rule).winner) }) : null
const beyond = !recorded?.strategy || recorded.rule ? null : t(recorded.strategy === 'balanced-stack-first' ? 'inspector.pad.stackFirst' : 'inspector.pad.unscored')
</script>

<template>
  <section
    class="pads"
    data-testid="tt-pad-choice"
    :aria-label="t('inspector.pad')"
  >
    <h3>{{ t('inspector.pad') }}</h3>
    <p data-testid="tt-pad-recorded">
      <strong>{{ t('inspector.pad.recorded') }}</strong> {{ answer }}
    </p>
    <p
      v-if="mismatch"
      class="warn"
      data-testid="tt-pad-mismatch"
    >
      {{ mismatch }}
    </p>
    <p
      v-if="beyond"
      data-testid="tt-pad-beyond"
    >
      {{ beyond }}
    </p>

    <fieldset data-testid="tt-pad-what-if">
      <legend>{{ t('inspector.pad.whatIf') }}</legend>
      <label>
        {{ t('inspector.pad.rule') }}
        <select
          v-model="name"
          data-testid="tt-pad-rule"
        >
          <option
            v-for="r in PAD_RULES"
            :key="r"
            :value="r"
          >
            {{ r }}
          </option>
        </select>
      </label>
      <StrategyParamField
        v-for="f in fields"
        :key="f.name"
        :param="f"
        :name="`pad-${f.name}`"
        @typed="setText(f.name, $event)"
        @left="setText(f.name, $event)"
        @reset="setText(f.name, String(f.spec.default))"
      />
      <button
        type="button"
        data-testid="tt-pad-back"
        @click="backToStart"
      >
        {{ t('inspector.pad.back') }}
      </button>
      <p
        role="status"
        data-testid="tt-pad-takes"
      >
        <template v-if="scores">
          <strong>{{ t('inspector.pad.takes', { pad: padName(scores.winner) }) }}</strong><template v-if="recorded">
            ({{ t(scores.winner === recorded.padId ? 'inspector.pad.same' : 'inspector.pad.other') }})
          </template>
        </template>
        <template v-else>
          {{ t('inspector.pad.invalid') }}
        </template>
      </p>
    </fieldset>

    <template v-if="scores">
      <p
        v-if="trial"
        data-testid="tt-pad-trial"
      >
        {{ t('inspector.pad.trial') }}
      </p>
      <div
        v-if="scores.rows.length > 0"
        class="scroll"
        tabindex="0"
        role="region"
        :aria-label="caption"
      >
        <table data-testid="tt-pad-table">
          <caption>{{ caption }}</caption>
          <thead>
            <tr>
              <th
                v-for="c in (['pad', 'distance', 'fill', 'queued', 'total'] as const)"
                :key="c"
                scope="col"
              >
                {{ t(`inspector.pad.col.${c}`) }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in scores.rows"
              :key="row.id"
              :data-pad="row.id"
            >
              <th scope="row">
                {{ row.id }}
                <span
                  v-if="row.id === scores.winner"
                  class="mark rule"
                >{{ t('inspector.pad.mark.rule') }}</span>
                <span
                  v-if="row.id === recorded?.padId"
                  class="mark"
                >{{ t('inspector.pad.mark.run') }}</span>
              </th>
              <td>{{ m(row.distanceM) }}</td>
              <td>{{ part(row, row.load ? store.fmt.percent(row.load.fill * 100) : '', row.fillM) }}</td>
              <td>{{ part(row, row.load ? store.fmt.number(row.load.queued, 0) : '', row.queuedM) }}</td>
              <td>{{ m(row.totalM) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p
        v-if="scores.tie"
        data-testid="tt-pad-tie"
      >
        {{ t('inspector.pad.tie') }}
      </p>
      <p
        v-if="scores.loadMissing && name === 'balanced'"
        data-testid="tt-pad-load-missing"
      >
        {{ t('inspector.pad.loadMissing') }}
      </p>
      <p data-testid="tt-pad-free">
        {{ t('inspector.pad.free', { free: scores.free, all: request.wtpPads.length, ...scores.excluded }) }}
      </p>
    </template>
    <p class="muted">
      {{ t('inspector.pad.note') }}
    </p>
  </section>
</template>

<style scoped>
.pads {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  font-size: 0.78rem;
}

h3 {
  margin-top: 0.3rem;
  font-size: 0.72rem;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--tt-text-muted);
}

fieldset {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  min-width: 0;
  padding: 0.5rem 0.6rem;
  border: 1px dashed var(--tt-border-strong);
  border-radius: 8px;
}

legend {
  padding: 0 0.3rem;
  font-weight: 600;
}

label {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

select,
button {
  min-height: 2rem;
  padding: 0 0.6rem;
  border: 1px solid var(--tt-border);
  border-radius: 6px;
  background: var(--tt-control);
  color: var(--tt-text);
  font: inherit;
}

select {
  flex: 1;
}

.scroll {
  overflow-x: auto;
}

table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.7rem;
}

caption {
  padding-bottom: 0.2rem;
  text-align: left;
  color: var(--tt-text-muted);
}

th,
td {
  padding: 0.2rem 0.3rem;
  border-bottom: 1px solid var(--tt-hairline);
  text-align: right;
  vertical-align: top;
}

th:first-child {
  text-align: left;
}

.mark {
  display: block;
  width: fit-content;
  padding: 0 0.3rem;
  border: 1px solid var(--tt-border-strong);
  border-radius: 4px;
  font-weight: 400;
}

.mark.rule {
  border-color: var(--tt-accent);
}

.warn {
  color: var(--tt-danger);
}

.muted {
  color: var(--tt-text-muted);
  font-size: 0.75rem;
}
</style>
