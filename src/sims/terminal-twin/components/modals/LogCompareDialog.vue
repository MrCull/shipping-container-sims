<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { t, tCount } from '../../i18n/messages'
import { MAX_LOG_BYTES, MAX_LOG_DEPTH } from '../../modules/eventLogFile'
import LogEvents, { type LogRow } from './LogEvents.vue'
import type { Choice, EventLine, LogSummary } from '../../modules/logComparison'
import { useLogCompareStore } from '../../store/logCompareStore'
import { useTwinStore } from '../../store/twinStore'

/** Compares two event-log files (#660): the first different choice of a job, pad or slot, and the first raw difference. */
const c = useLogCompareStore()
const fmt = computed(() => useTwinStore().fmt)
const dialog = ref<HTMLElement | null>(null)
const openedFrom = document.activeElement
onMounted(() => dialog.value?.focus())
onBeforeUnmount(() => {
  if (openedFrom instanceof HTMLElement) openedFrom.focus({ preventScroll: true })
})

const SIDES = ['a', 'b'] as const
const nameOf = (side: 'a' | 'b'): string => side.toUpperCase()
const size = MAX_LOG_BYTES / 1024 / 1024
const picked = (side: 'a' | 'b', e: Event): void => c.pick(side, (e.target as HTMLInputElement).files?.[0] ?? null)

const refusal = computed(() => {
  const r = c.refusal
  return r && t(`logs.fault.${r.fault}`, { side: r.side ? nameOf(r.side) : '', event: r.event ?? '', field: r.field ?? '', size, depth: MAX_LOG_DEPTH })
})

/** In full: a difference in time can be a matter of milliseconds. */
const timeText = (s: number): string => t('unit.seconds', { value: fmt.value.number(s, 20) })
const summaryText = (s: LogSummary): string =>
  t('logs.summary', { events: fmt.value.number(s.events, 0), scenario: s.scenario ?? t('logs.unknown'), seed: s.seed ?? t('logs.unknown') })

function choiceText(choice: Choice | null): string {
  if (!choice) return ''
  if (choice.kind === 'pad') return choice.padId === null ? t('logs.choice.noPad') : t('logs.choice.pad', { pad: choice.padId })
  if (choice.kind === 'slot') return choice.slotId === null ? t('logs.choice.noSlot') : t('logs.choice.slot', { slot: choice.slotId })
  if (choice.jobId === null) return t('logs.choice.noJob')
  const at = { job: choice.jobId, box: choice.containerId ?? t('logs.unknown') }
  if (!choice.twin) return t('logs.choice.job', at)
  return t(choice.twin.taken ? 'logs.choice.jobTwin' : 'logs.choice.jobAlone', { ...at, twin: choice.twin.containerId })
}
const decisionText = (d: { point: string; subject: string; t: number }): string => t(d.subject ? 'logs.decision' : 'logs.decisionOnly', { point: d.point, subject: d.subject, time: timeText(d.t) })

const d = computed(() => c.comparison?.decisions ?? null)
const raw = computed(() => c.comparison?.raw ?? null)
const row = (log: string | null, marked = false) => (e: EventLine): LogRow => ({ ...e, log, marked })
const one = (log: string, e: EventLine | null): LogRow[] => (e ? [row(log, true)(e)] : [])
const rawRows = computed<LogRow[]>(() => {
  const r = raw.value
  return r ? [...r.before.map(row(null)), ...one(nameOf('a'), r.a), ...r.afterA.map(row(nameOf('a'))), ...one(nameOf('b'), r.b), ...r.afterB.map(row(nameOf('b')))] : []
})
/** Where the comparison of the choices ended without a different one; null when it did not. */
const edge = computed(() => {
  const f = d.value
  return f?.kind === 'boundary' ? { paths: f.paths, rows: [...one(nameOf('a'), f.a), ...one(nameOf('b'), f.b)] } : null
})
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
      aria-labelledby="tt-logs-title"
      tabindex="-1"
      data-tt-popup
      data-testid="tt-logs"
    >
      <h2 id="tt-logs-title">
        {{ t('logs.title') }}
      </h2>
      <p class="muted">
        {{ t('logs.intro', { size }) }}
      </p>
      <p class="muted">
        {{ t('logs.caution') }}
      </p>

      <form
        novalidate
        @submit.prevent="c.start()"
      >
        <div class="grid">
          <label
            v-for="side in SIDES"
            :key="side"
          >
            <span>{{ t(`logs.file.${side}`) }}</span>
            <input
              type="file"
              class="file"
              accept=".json,application/json"
              :data-testid="`tt-logs-file-${side}`"
              @change="picked(side, $event)"
            >
          </label>
        </div>
        <div class="go">
          <button
            v-if="c.running"
            type="button"
            class="btn"
            data-testid="tt-logs-stop"
            @click="c.cancel()"
          >
            {{ t('logs.stop') }}
          </button>
          <button
            v-else
            type="submit"
            class="btn primary"
            :disabled="!c.canStart"
            data-testid="tt-logs-start"
          >
            {{ t('logs.start') }}
          </button>
          <span
            v-if="c.running"
            class="muted"
            role="status"
          >{{ t('logs.running') }}</span>
        </div>
        <p
          v-if="refusal"
          class="error"
          role="alert"
          data-testid="tt-logs-refusal"
        >
          {{ refusal }}
        </p>
      </form>

      <section
        v-if="c.comparison && d"
        class="result"
        data-testid="tt-logs-result"
      >
        <p class="muted">
          <span
            v-for="side in SIDES"
            :key="side"
            class="side"
          >{{ t(`logs.file.${side}`) }}: {{ summaryText(c.comparison[side]) }}</span>
        </p>

        <h3>{{ t('logs.choices') }}</h3>
        <div
          class="conclusion"
          role="status"
          data-testid="tt-logs-finding"
          :data-kind="d.kind"
        >
          {{ t(`logs.kind.${d.kind}`) }}
          <template v-if="d.kind === 'different'">
            <p>{{ decisionText(d) }}</p>
            <dl>
              <dt>{{ t('logs.file.a') }}</dt>
              <dd>{{ choiceText(d.choiceA) }} <span class="by">{{ d.handlerA }}</span></dd>
              <dt>{{ t('logs.file.b') }}</dt>
              <dd>{{ choiceText(d.choiceB) }} <span class="by">{{ d.handlerB }}</span></dd>
            </dl>
            <p class="muted">
              {{ t('logs.chosen') }}
            </p>
          </template>
          <p v-if="d.kind === 'boundary'">
            {{ t(`logs.why.${d.why}`) }}
          </p>
        </div>
        <p
          class="muted"
          data-testid="tt-logs-counts"
        >
          {{ tCount('logs.compared', d.compared, { n: fmt.number(d.compared, 0) }) }}
          {{ d.others > 0 ? tCount('logs.others', d.others, { n: fmt.number(d.others, 0) }) : '' }}
        </p>
        <p
          v-if="d.open > 0"
          class="muted"
          data-testid="tt-logs-unanswered"
        >
          {{ tCount('logs.unanswered', d.open, { n: fmt.number(d.open, 0) }) }}
        </p>
        <p
          v-if="d.lastDecision && d.kind !== 'same'"
          class="muted"
        >
          {{ t('logs.lastDecision', { what: decisionText(d.lastDecision), choice: choiceText(d.lastDecision.choice) }) }}
        </p>
        <p
          v-if="d.lastEvent && d.kind === 'boundary'"
          class="muted"
        >
          {{ t('logs.lastEvent', { type: d.lastEvent.a.type, time: timeText(d.lastEvent.a.t), seq: d.lastEvent.a.seq }) }}
        </p>
        <div
          v-if="d.asides.length"
          class="muted"
          data-testid="tt-logs-asides"
        >
          {{ t('logs.asides') }}
          <ul>
            <li
              v-for="a in d.asides"
              :key="a"
            >
              {{ t(`logs.aside.${a}`) }}
            </li>
          </ul>
        </div>
        <ul
          v-if="d.failures.length"
          class="muted"
          data-testid="tt-logs-failures"
        >
          <li
            v-for="(f, i) in d.failures"
            :key="i"
          >
            {{ t(f.failure === 'timeout' ? 'logs.failure.timeout' : 'logs.failure.error', { side: nameOf(f.side), point: f.point, time: timeText(f.t) }) }}
          </li>
          <li v-if="d.moreFailures > 0">
            {{ tCount('logs.moreFailures', d.moreFailures, { n: fmt.number(d.moreFailures, 0) }) }}
          </li>
        </ul>

        <LogEvents
          v-if="edge"
          :paths="edge.paths"
          :rows="edge.rows"
          :time-text="timeText"
          data-testid="tt-logs-edge"
        />

        <h3>{{ t('logs.raw') }}</h3>
        <p
          class="muted"
          data-testid="tt-logs-raw"
        >
          <template v-if="!raw">
            {{ t('logs.raw.none') }}
          </template>
          <template v-else>
            {{ t('logs.raw.at', { n: fmt.number(raw.common, 0) }) }}
            {{ !raw.a || !raw.b ? t('logs.raw.shorter', { side: nameOf(raw.a ? 'b' : 'a') }) : raw.paths.shown.length === 0 ? t('logs.raw.order') : '' }}
          </template>
          {{ t('logs.raw.cli') }}
        </p>
        <LogEvents
          v-if="raw"
          :paths="raw.paths"
          :rows="rawRows"
          :time-text="timeText"
        />
      </section>

      <div class="end">
        <button
          type="button"
          class="btn"
          data-testid="tt-logs-close"
          @click="c.close()"
        >
          {{ t('logs.close') }}
        </button>
      </div>
    </section>
  </div>
</template>

<style scoped src="./runsDialog.css"></style>
<style scoped>
.file {
  height: auto;
  padding: 0.5rem;
}

.conclusion p,
.conclusion dl {
  margin: 0.3rem 0 0;
  font-size: var(--tt-text-sm);
  font-weight: 400;
}

dl {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 0.15rem 0.8rem;
}

dt {
  color: var(--tt-text-muted);
}

dd {
  margin: 0;
  overflow-wrap: anywhere;
}

.by {
  color: var(--tt-text-muted);
}

ul {
  margin: 0.2rem 0 0;
  padding-left: 1.2rem;
  list-style: disc;
}
</style>
