<script setup lang="ts">
/** The what-if studies (#663, #664, #665): what is asked, the runs on their way, and the answer. The run on screen stands still and stays as it is. */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import CraneStudyResult from '../study/CraneStudyResult.vue'
import ForecastStudyResult from '../study/ForecastStudyResult.vue'
import OutageStudyResult from '../study/OutageStudyResult.vue'
import StudyProgress from '../study/StudyProgress.vue'
import { useStudyText } from '../../composables/useStudyText'
import { hasMessage, t, type MessageKey } from '../../i18n/messages'
import { yardCraneNameOf } from '../../modules/yardCraneText'
import { exampleShiftFile } from '../../study/forecast/example'
import { MIN_CALIBRATION_DAYS } from '../../study/forecast/evaluate'
import { SPLIT_GROUPS } from '../../study/forecast/types'
import { hasPairedTrucks } from '../../study/common'
import { MAX_SHIFT_FILE_BYTES, useStudyStore } from '../../store/studyStore'

const c = useStudyStore()
const { clock, roughly } = useStudyText()
const dialog = ref<HTMLElement | null>(null)
const openedFrom = document.activeElement
onMounted(() => dialog.value?.focus())
onBeforeUnmount(() => {
  if (openedFrom instanceof HTMLElement) openedFrom.focus({ preventScroll: true })
})

const SHOWN_ISSUES = 50
const kind = computed(() => c.subject?.kind ?? 'forecast')
const intro = computed(() => {
  const s = c.subject
  if (s?.kind === 'cranes') return t('study.cranes.intro', { ship: c.run?.scenario.vessels.find((v) => v.id === s.vesselId)?.name ?? s.vesselId })
  if (s?.kind === 'outage') return t('study.outage.intro', { asc: c.run ? yardCraneNameOf(s.ascId, c.run.scenario) : s.ascId, time: clock(c.run?.atS ?? 0) })
  return t('study.forecast.intro')
})
/** Said before anything is run: the trucks of the three runs would not be the same. */
const randomTrucks = computed(() => kind.value === 'outage' && c.run !== null && !hasPairedTrucks(c.run.scenario))
const refusal = computed(() => {
  const r = c.refusal
  if (!r) return null
  const key = `study.refused.${r.code}`
  return t(hasMessage(key) ? (key as MessageKey) : 'study.refused.failed', { why: r.message })
})
/** What will be run, what comes out, and roughly how long it takes. */
const plan = computed(() => {
  if (c.problem || (!c.run && !c.file)) return null
  const n = c.runs
  if (kind.value === 'cranes') return [t(c.transfer ? 'study.plan.cranesTransfer' : 'study.plan.cranes', { n }), t('study.plan.cranesOut')]
  if (kind.value === 'outage') return [t('study.plan.outage', { end: clock(c.outageEndS ?? 0) }), t('study.plan.outageOut')]
  if (c.file) return [t('study.plan.file')]
  const days = c.days!
  return [t('study.plan.forecast', { n, ...days }), t('study.plan.forecastOut'), ...(days.calibration < MIN_CALIBRATION_DAYS ? [t('study.plan.noRange', { n: MIN_CALIBRATION_DAYS })] : [])]
})
const eta = computed(() => {
  const e = c.estimate
  if (!e) return null
  const [low, high] = [roughly(e.lowS), roughly(e.highS)]
  return {
    time: e.highS < 60 ? t('study.eta.short') : e.lowS < 60 || low === high ? t('study.eta.upTo', { high }) : t('study.eta', { low, high }),
    more: [...(e.long ? [t('study.eta.long')] : []), ...(e.highS < 60 ? [] : [t(e.measured ? 'study.eta.measured' : 'study.eta.guess'), t('study.eta.stay')]), ...(kind.value === 'forecast' ? [t('study.eta.keeps')] : [])].join(' '),
  }
})

function download(name: string, content: unknown): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(content, null, 1)], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}
</script>

<template>
  <div
    class="backdrop"
    @click.self="c.close()"
  >
    <section
      ref="dialog"
      class="panel"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tt-study-title"
      tabindex="-1"
      data-tt-popup
      data-testid="tt-study"
      :data-kind="kind"
    >
      <h2 id="tt-study-title">
        {{ t(`study.${kind}.title`) }}
      </h2>
      <p class="muted">
        {{ intro }}
      </p>

      <p
        v-if="randomTrucks"
        class="error"
        data-testid="tt-study-random-trucks"
      >
        {{ t('study.refused.random-trucks') }}
      </p>
      <form
        v-else
        novalidate
        @submit.prevent="c.start()"
      >
        <label
          v-if="kind === 'cranes'"
          class="check"
        >
          <input
            v-model="c.transfer"
            type="checkbox"
            :disabled="c.running"
            data-testid="tt-study-transfer-too"
          >
          <span>{{ t('study.cranes.transferToo') }}</span>
        </label>
        <div
          v-else-if="kind === 'outage'"
          class="grid"
        >
          <label>
            <span>{{ t('study.outage.minutes') }}</span>
            <input
              v-model="c.minutesText"
              inputmode="decimal"
              :disabled="c.running"
              data-testid="tt-study-minutes"
            >
          </label>
          <label>
            <span>{{ t('study.outage.follow') }}</span>
            <input
              v-model="c.followText"
              inputmode="decimal"
              :disabled="c.running"
              data-testid="tt-study-follow"
            >
          </label>
        </div>
        <template v-else>
          <div
            v-if="c.run && !c.file"
            class="grid three"
          >
            <label
              v-for="g in SPLIT_GROUPS"
              :key="g"
            >
              <span>{{ t(`study.forecast.days.${g}`) }}</span>
              <input
                v-model="c.daysText[g]"
                inputmode="numeric"
                :disabled="c.running"
                :data-testid="`tt-study-days-${g}`"
              >
            </label>
          </div>
          <label>
            <span>{{ t('study.forecast.file') }}</span>
            <input
              type="file"
              class="file"
              accept=".json,application/json"
              data-testid="tt-study-file"
              @change="c.pickFile(($event.target as HTMLInputElement).files?.[0] ?? null)"
            >
          </label>
          <p class="muted">
            {{ t('study.forecast.fileNote') }}
            <button
              type="button"
              class="link"
              data-testid="tt-study-example"
              @click="download('terminal-twin-example-shifts.json', exampleShiftFile())"
            >
              {{ t('study.forecast.example') }}
            </button>
          </p>
        </template>
        <div
          v-if="plan && !c.running && !c.result"
          class="plan"
          data-testid="tt-study-plan"
        >
          <p>{{ plan.join(' ') }}</p>
          <p
            v-if="eta"
            data-testid="tt-study-eta"
            :data-long="c.estimate?.long"
          >
            <b>{{ eta.time }}</b> {{ eta.more }}
          </p>
        </div>
        <div class="go">
          <button
            v-if="c.running"
            type="button"
            class="btn"
            data-testid="tt-study-stop"
            @click="c.stop()"
          >
            {{ t(c.canJudge ? 'study.stopAndJudge' : 'study.stop') }}
          </button>
          <button
            v-else
            type="submit"
            class="btn primary"
            :disabled="!c.canStart"
            data-testid="tt-study-start"
          >
            {{ t('study.start') }}
          </button>
          <StudyProgress v-if="c.running" />
        </div>
        <p
          v-if="c.problem"
          class="error"
          role="alert"
          data-testid="tt-study-problem"
        >
          {{ t(`study.problem.${c.problem}`, { size: MAX_SHIFT_FILE_BYTES / 1024 / 1024 }) }}
        </p>
      </form>
      <div
        v-if="c.refusal"
        class="error"
        role="alert"
        data-testid="tt-study-refusal"
        :data-code="c.refusal.code"
      >
        {{ refusal }}
        <ul
          v-if="c.refusal.issues.length"
          lang="en"
        >
          <li
            v-for="(i, n) in c.refusal.issues.slice(0, SHOWN_ISSUES)"
            :key="n"
          >
            {{ i.record }}: {{ i.message }}
          </li>
        </ul>
        <p v-if="c.refusal.issues.length > SHOWN_ISSUES">
          {{ t('study.moreIssues', { n: c.refusal.issues.length - SHOWN_ISSUES }) }}
        </p>
      </div>

      <template v-if="c.result">
        <CraneStudyResult
          v-if="c.result.type === 'cranes'"
          :study="c.result.result"
          :scenario="c.run!.scenario"
        />
        <OutageStudyResult
          v-else-if="c.result.type === 'outage'"
          :study="c.result.result"
        />
        <ForecastStudyResult
          v-else
          :result="c.result.result"
        />
      </template>

      <div class="end">
        <button
          v-if="c.result"
          type="button"
          class="btn"
          data-testid="tt-study-save"
          @click="download(`terminal-twin-${kind}-study.json`, c.result.result)"
        >
          {{ t('study.save') }}
        </button>
        <button
          type="button"
          class="btn"
          data-testid="tt-study-close"
          @click="c.close()"
        >
          {{ t('study.close') }}
        </button>
      </div>
    </section>
  </div>
</template>

<style scoped src="./runsDialog.css"></style>
<style scoped>
.grid.three {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.check {
  flex-direction: row;
  align-items: center;
  gap: 0.5rem;
}

.check input {
  height: auto;
}

.file {
  height: auto;
  padding: 0.5rem;
}

.plan {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  padding: 0.6rem 0.8rem;
  font-size: var(--tt-text-sm);
  line-height: 1.5;
  background: var(--tt-surface-sunken);
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-sm);
}

.plan [data-long='true'] {
  color: var(--tt-warn);
}

.link {
  padding: 0;
  color: var(--tt-accent);
  text-decoration: underline;
  background: none;
  border: none;
}

.end {
  gap: 0.6rem;
}

ul {
  margin: 0.3rem 0 0;
  padding-left: 1.2rem;
  list-style: disc;
}
</style>
