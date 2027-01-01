<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { t, tCount } from '../../i18n/messages'
import { CHALLENGE_SEEDS, CHALLENGE_STRATEGIES, PAIRING_PARAM, pairingSpec, REFERENCE_STRATEGY, type Dispatch, type RunProblem } from '../../modules/shuttleChallenge'
import { paramError, paramLabel, paramNumber } from '../../modules/strategyTuning'
import { useChallengeStore, type Attempt } from '../../store/challengeStore'
import { useTwinStore } from '../../store/twinStore'

/** Beat the baseline (#659): a target for empty driving and finish, a choice of dispatch and the score of each try. */
const c = useChallengeStore()
const fmt = computed(() => useTwinStore().fmt)
const dialog = ref<HTMLElement | null>(null)
const openedFrom = document.activeElement
onMounted(() => dialog.value?.focus())
onBeforeUnmount(() => {
  if (openedFrom instanceof HTMLElement) openedFrom.focus({ preventScroll: true })
})

/** Three decimals, as the KPI is reported, and more where those would show a difference as zero. */
const digits = (v: number): number => (v !== 0 && Math.abs(v) < 0.0005 ? 15 : 3)
const distanceText = (m: number): string => fmt.value.length(m, digits(m))
const timeText = (s: number): string => t('unit.seconds', { value: fmt.value.number(s, digits(s)) })
const signed = (v: number, text: (v: number) => string): string => (v > 0 ? `+${text(v)}` : text(v))

const spec = computed(() => pairingSpec(c.strategy))
const label = computed(() => (spec.value ? paramLabel(PAIRING_PARAM, spec.value) : ''))
const pairingError = computed(() => (spec.value ? paramError(c.pairingText, spec.value, fmt.value) : null))
function settingsText(d: Dispatch): string {
  return d.pairingM === null ? d.strategy : `${d.strategy}, ${paramLabel(PAIRING_PARAM, pairingSpec(d.strategy))}: ${paramNumber(fmt.value, d.pairingM)}`
}

const reference = computed(() => c.round?.reference ?? null)
function problemText(p: RunProblem): string {
  if (p.kind === 'invariant') return tCount('challenge.problem.invariant', p.count, { n: p.count })
  if (p.kind === 'unfinished') return t('challenge.problem.unfinished', { done: p.done, planned: p.planned, left: p.left, ships: p.ships })
  if (p.kind === 'error') return t('challenge.problem.error', { message: p.message })
  return t(`challenge.problem.${p.kind}`)
}

/** The last try, as shown; null before the first. */
const result = computed(() => {
  const [a, r] = [c.last, reference.value]
  if (!a || !r) return null
  const { score } = a
  const settings = settingsText(a.dispatch)
  if (!score.valid) return { verdict: 'invalid' as const, settings, says: [problemText(score.problem)], rows: [] }
  const run = a.result.completion!
  const { distanceM, timeS, verdict } = score
  return {
    verdict,
    settings,
    says: [
      distanceM < 0 ? t('challenge.say.less', { distance: distanceText(-distanceM) }) : distanceM > 0 ? t('challenge.say.more', { distance: distanceText(distanceM) }) : t('challenge.say.same'),
      timeS < 0 ? t('challenge.say.sooner', { time: timeText(-timeS) }) : timeS > 0 ? t('challenge.say.later', { time: timeText(timeS) }) : t('challenge.say.onTime'),
      score.identical ? t('challenge.say.identical') : t('challenge.say.switches', { own: run.shcKindSwitches, baseline: r.shcKindSwitches }),
    ],
    rows: [
      { id: 'distance', label: t('challenge.distance'), baseline: distanceText(r.shcEmptyDistanceM!), yours: distanceText(run.shcEmptyDistanceM!), difference: signed(distanceM, distanceText), met: distanceM < 0 },
      { id: 'time', label: t('challenge.time'), baseline: timeText(r.finishedAtS), yours: timeText(run.finishedAtS), difference: signed(timeS, timeText), met: timeS <= 0 },
    ],
  }
})

function attemptRow({ dispatch, score }: Attempt) {
  const none = t('unit.none')
  return {
    settings: settingsText(dispatch),
    distance: score.valid ? signed(score.distanceM, distanceText) : none,
    time: score.valid ? signed(score.timeS, timeText) : none,
    result: t(`challenge.short.${score.valid ? score.verdict : 'invalid'}`),
  }
}
/** Latest first. */
const attempts = computed(() => (c.round?.attempts ?? []).map(attemptRow).reverse())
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
      aria-labelledby="tt-challenge-title"
      tabindex="-1"
      data-tt-popup
      data-testid="tt-challenge"
    >
      <h2 id="tt-challenge-title">
        {{ t('challenge.title') }}
      </h2>
      <p class="muted">
        {{ t('challenge.intro') }}
      </p>

      <form
        novalidate
        @submit.prevent="c.attempt()"
      >
        <label>
          <span>{{ t('challenge.round') }}</span>
          <select
            v-model="c.seed"
            name="challenge-round"
            :disabled="c.running === 'attempt'"
          >
            <option :value="CHALLENGE_SEEDS[0]">{{ t('challenge.round.practice', { seed: CHALLENGE_SEEDS[0] }) }}</option>
            <option :value="CHALLENGE_SEEDS[1]">{{ t('challenge.round.second', { seed: CHALLENGE_SEEDS[1] }) }}</option>
          </select>
          <small>{{ t('challenge.roundHint') }}</small>
        </label>

        <section
          class="target"
          aria-live="polite"
          data-testid="tt-challenge-target"
        >
          <h3>{{ t('challenge.target') }}</h3>
          <template v-if="reference">
            <ul>
              <li>{{ t('challenge.target.distance', { distance: distanceText(reference.shcEmptyDistanceM!) }) }}</li>
              <li>{{ t('challenge.target.time', { time: timeText(reference.finishedAtS), duration: fmt.duration(reference.finishedAtS) }) }}</li>
              <li>{{ t('challenge.target.work', { n: reference.planned.length }) }}</li>
            </ul>
            <p class="muted">
              {{ t('challenge.target.by', { strategy: REFERENCE_STRATEGY }) }}
            </p>
          </template>
          <p
            v-else-if="c.running === 'reference'"
            class="muted"
          >
            {{ t('challenge.target.run', { strategy: REFERENCE_STRATEGY }) }}
          </p>
          <template v-else>
            <p
              v-if="c.round?.problem"
              class="error"
              role="alert"
            >
              {{ t('challenge.target.failed', { reason: problemText(c.round.problem) }) }}
            </p>
            <button
              type="button"
              class="btn"
              data-testid="tt-challenge-again"
              @click="c.runReference()"
            >
              {{ t('challenge.target.again') }}
            </button>
          </template>
        </section>

        <fieldset :disabled="c.running === 'attempt'">
          <legend>{{ t('challenge.choice') }}</legend>
          <div class="grid">
            <label>
              <span>{{ t('challenge.strategy') }}</span>
              <select
                v-model="c.strategy"
                name="challenge-strategy"
              >
                <option
                  v-for="s in CHALLENGE_STRATEGIES"
                  :key="s"
                >{{ s }}</option>
              </select>
            </label>
            <label v-if="spec">
              <span>{{ label }}</span>
              <input
                v-model="c.pairingText"
                inputmode="decimal"
                name="challenge-pairing"
                :aria-invalid="pairingError !== null"
              >
              <small
                v-if="pairingError"
                class="error"
                role="alert"
              >{{ pairingError }}</small>
            </label>
          </div>
          <p class="muted">
            {{ t(`challenge.about.${c.strategy as (typeof CHALLENGE_STRATEGIES)[number]}`) }}
          </p>
        </fieldset>

        <div class="go">
          <button
            v-if="c.running !== 'none'"
            type="button"
            class="btn"
            data-testid="tt-challenge-stop"
            @click="c.cancel()"
          >
            {{ t('challenge.stop') }}
          </button>
          <button
            v-else
            type="submit"
            class="btn primary"
            :disabled="!c.canTry"
            data-testid="tt-challenge-try"
          >
            {{ t('challenge.try') }}
          </button>
          <span
            v-if="c.running === 'attempt'"
            class="muted"
            role="status"
          >{{ t('challenge.running') }}</span>
        </div>
      </form>

      <section
        v-if="result"
        class="result"
        data-testid="tt-challenge-result"
      >
        <h3>{{ t('challenge.result') }}</h3>
        <p class="muted">
          {{ t('challenge.resultOf', { settings: result.settings }) }}
        </p>
        <div
          class="conclusion"
          role="status"
          data-testid="tt-challenge-verdict"
          :data-verdict="result.verdict"
        >
          {{ t(`challenge.verdict.${result.verdict}`) }}
          <ul>
            <li
              v-for="say in result.says"
              :key="say"
            >
              {{ say }}
            </li>
          </ul>
        </div>
        <div
          v-if="result.rows.length"
          class="scroll"
        >
          <table data-testid="tt-challenge-measures">
            <thead>
              <tr>
                <th scope="col">
                  {{ t('challenge.col.measure') }}
                </th>
                <th scope="col">
                  {{ t('challenge.col.baseline') }}
                </th>
                <th scope="col">
                  {{ t('challenge.col.yours') }}
                </th>
                <th scope="col">
                  {{ t('challenge.col.difference') }}
                </th>
                <th scope="col">
                  {{ t('challenge.col.target') }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="r in result.rows"
                :key="r.id"
              >
                <th scope="row">
                  {{ r.label }}
                </th>
                <td>{{ r.baseline }}</td>
                <td>{{ r.yours }}</td>
                <td>{{ r.difference }}</td>
                <td>{{ r.met ? t('challenge.met') : t('challenge.missed') }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <h3>{{ t('challenge.attempts') }}</h3>
        <div class="scroll">
          <table data-testid="tt-challenge-attempts">
            <thead>
              <tr>
                <th scope="col">
                  {{ t('challenge.col.settings') }}
                </th>
                <th scope="col">
                  {{ t('challenge.distance') }}
                </th>
                <th scope="col">
                  {{ t('challenge.time') }}
                </th>
                <th scope="col">
                  {{ t('challenge.col.result') }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(a, i) in attempts"
                :key="attempts.length - i"
              >
                <th scope="row">
                  {{ a.settings }}
                </th>
                <td>{{ a.distance }}</td>
                <td>{{ a.time }}</td>
                <td>{{ a.result }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <details>
          <summary>{{ t('challenge.reproduce') }}</summary>
          <code>{{ c.round?.referenceCommand }}</code>
          <code>{{ c.last?.command }}</code>
        </details>
      </section>

      <div class="end">
        <button
          type="button"
          class="btn"
          data-testid="tt-challenge-close"
          @click="c.open = false"
        >
          {{ t('challenge.close') }}
        </button>
      </div>
    </section>
  </div>
</template>

<style scoped src="./runsDialog.css"></style>
<style scoped>
.target {
  padding: 0.7rem 0.9rem;
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-sm);
}

ul {
  margin: 0 0 0.3rem;
  padding-left: 1.2rem;
  font-size: var(--tt-text-sm);
  font-weight: 400;
  line-height: 1.5;
  list-style: disc;
}

.conclusion ul {
  margin: 0.3rem 0 0;
}
</style>
