<script setup lang="ts">
/** One yard crane: what it is doing now, how much of its time goes on digging, and what waits in its block. */
import { computed } from 'vue'
import HourBars from './HourBars.vue'
import InfoLink from './InfoLink.vue'
import MachineChips from './MachineChips.vue'
import StateBar from './StateBar.vue'
import StateStrip from './StateStrip.vue'
import { aroundLink, minutes, minutesSeconds, periodText } from '../../modules/infoText'
import { averageYardCrane, yardJobRate, yardJobTime, worksJob, type YardCranesData } from '../../modules/yardCranes'
import { waitingJobText, yardActivityLabel, yardCraneDoing, yardCraneName, yardCraneShort, yardStates } from '../../modules/yardCraneText'
import { useStudyStore } from '../../store/studyStore'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const SHOWN_JOBS = 6

const props = defineProps<{ data: YardCranesData; id: string }>()
const store = useTwinStore()
const study = useStudyStore()

const crane = computed(() => props.data.cranes.find((c) => c.id === props.id)!)
const other = computed(() => props.data.cranes.find((c) => c.blockId === crane.value.blockId && c.id !== props.id) ?? null)
const block = computed(() => props.data.blocks.find((b) => b.id === crane.value.blockId)!)
const end = computed(() => crane.value.end ?? 'only')
const period = computed(() => periodText(props.data.periodS))
const average = computed(() => averageYardCrane(props.data, crane.value.end))
const rate = computed(() => yardJobRate([crane.value]))
const jobTime = computed(() => yardJobTime([crane.value]))
const blockAverage = computed(() => props.data.blocks.reduce((n, b) => n + b.waitS, 0) / props.data.blocks.length)
const count = (n: number): string => store.fmt.number(n, 0)
const chips = computed(() => props.data.cranes.map((c) => ({ id: c.id, state: c.now.activity, stateLabel: yardActivityLabel(c.now.activity), name: yardCraneName(c), short: yardCraneShort(c) })))

/** An idle crane beside waiting jobs looks wrong: say whose jobs they are. */
const whyIdle = computed((): string => {
  if (crane.value.now.task !== null || block.value.waiting.length === 0) return ''
  const own = block.value.waiting.filter((j) => worksJob(crane.value.end, j)).length
  return own === 0 ? t('info.asc.idle.other') : t(own === 1 ? 'info.asc.idle.ownOne' : 'info.asc.idle.own', { n: own })
})

/** Under a figure: the period, and the average crane's figure at the same end of the blocks. */
const note = (value: string | null, key: 'info.asc.fact.rate' | 'info.asc.fact.average' = 'info.asc.fact.average'): string =>
  value === null ? period.value : t(key, { period: period.value, average: t(`info.asc.average.${end.value}`, { value }) })

const strip = computed(() => crane.value.strip.map((s) => ({ state: s.activity, label: yardActivityLabel(s.activity), fromS: s.fromS, toS: s.toS, waits: s.activity === 'clear' })))
const quayNote = computed(() => aroundLink('info.asc.fact.quay', { period: period.value, value: minutes(blockAverage.value) }))
const waitingTitle = aroundLink('info.asc.waiting')
</script>

<template>
  <div
    class="stack"
    data-testid="tt-info-yard-crane"
    :data-id="id"
  >
    <MachineChips
      :machines="chips"
      :current="id"
      :label="t('info.asc.chips')"
      :pairs="crane.end !== null"
    />
    <div class="card status">
      <p
        class="lead"
        data-testid="tt-info-lead"
      >
        <i
          class="dot"
          :class="`state-${crane.now.activity}`"
        />
        <span>{{ yardCraneDoing(crane, data.nowS) }} {{ whyIdle }}</span>
      </p>
      <button
        v-if="other && !store.runEnded"
        type="button"
        class="study"
        data-testid="tt-info-outage-study"
        @click="study.show({ kind: 'outage', ascId: id })"
      >
        {{ t('study.outage.open') }}
      </button>
    </div>

    <div class="facts">
      <div
        class="card"
        data-testid="tt-info-digging"
      >
        <span class="label">{{ t('info.asc.label.dig') }}</span>
        <strong :class="{ bad: average && crane.split.dig > 1.25 * average.split.dig }">{{ minutes(crane.split.dig) }}</strong>
        <p class="note">
          {{ note(average && minutes(average.split.dig)) }}
        </p>
      </div>
      <div
        class="card"
        data-testid="tt-info-rate"
      >
        <span class="label">{{ t('info.asc.label.rate') }}</span>
        <strong>{{ rate === null ? '–' : count(rate) }}</strong>
        <p class="note">
          {{ note(average && count(average.perHour), 'info.asc.fact.rate') }}
        </p>
      </div>
      <div class="card">
        <span class="label">{{ t('info.asc.label.jobTime') }}</span>
        <strong>{{ jobTime === null ? '–' : minutesSeconds(jobTime) }}</strong>
        <p class="note">
          {{ note(average && average.jobS !== null ? minutesSeconds(average.jobS) : null) }}
        </p>
      </div>
      <div class="card">
        <span class="label">{{ t('info.asc.label.jobs') }}</span>
        <strong>{{ count(crane.jobs) }}</strong>
        <p class="note">
          {{ note(average && count(average.jobs)) }}
        </p>
      </div>
      <div
        class="card"
        data-testid="tt-info-idle"
      >
        <span class="label">{{ t('info.asc.label.idle') }}</span>
        <strong>{{ minutes(crane.split.idle) }}</strong>
        <p class="note">
          {{ note(average && minutes(average.split.idle)) }}
        </p>
      </div>
      <div
        class="card"
        data-testid="tt-info-block-wait"
      >
        <span class="label">{{ t('info.asc.label.quay') }}</span>
        <strong>{{ minutes(block.waitS) }}</strong>
        <p class="note">
          {{ quayNote[0] }}<InfoLink :to="{ page: 'block', id: block.id }">
            {{ t('info.block', { id: block.id }) }}
          </InfoLink>{{ quayNote[1] }}
        </p>
      </div>
    </div>

    <section
      v-if="data.periodS > 0"
      class="card"
    >
      <h3>{{ t('info.sts.did', { period }) }}</h3>
      <StateStrip
        :parts="strip"
        :now-s="data.nowS"
        :period-s="data.periodS"
      />
      <StateBar
        :states="yardStates(crane.split, crane.end)"
        legend="shares"
        hide-bar
      />
      <template v-if="average">
        <p class="note compare">
          {{ t(`info.asc.averageBar.${end}`, { n: average.count }) }}
        </p>
        <StateBar
          :states="yardStates(average.split, crane.end)"
          slim
        />
      </template>
    </section>

    <div
      class="columns"
      :class="other ? 'three' : 'split'"
    >
      <section class="card">
        <h3>
          {{ waitingTitle[0] }}<InfoLink :to="{ page: 'block', id: block.id }">
            {{ t('info.block', { id: block.id }) }}
          </InfoLink>{{ waitingTitle[1] }}
        </h3>
        <ul
          v-if="block.waiting.length > 0"
          class="list"
          data-testid="tt-info-waiting"
        >
          <li
            v-for="j in block.waiting.slice(0, SHOWN_JOBS)"
            :key="j.boxId"
            class="job"
          >
            <b>{{ j.boxId }}</b><span>{{ minutes(data.nowS - j.sinceS) }}</span><span class="note">{{ waitingJobText(j) }}</span>
          </li>
        </ul>
        <p
          v-else
          class="note"
        >
          {{ t('info.none') }}
        </p>
        <p
          v-if="block.waiting.length > SHOWN_JOBS"
          class="note"
        >
          {{ t('info.asc.more', { n: block.waiting.length - SHOWN_JOBS }) }}
        </p>
        <p
          v-if="block.waiting.length > 0"
          class="note"
        >
          {{ t('info.asc.waitingSince') }}
        </p>
      </section>
      <section class="card">
        <h3>{{ t('info.asc.lifts') }}</h3>
        <HourBars
          :values="crane.hourlyDigs"
          :label="t('info.asc.lifts')"
          state="dig"
        />
        <h3 class="second">
          {{ t('info.asc.jobsHourly') }}
        </h3>
        <HourBars
          :values="crane.hourly"
          :label="t('info.asc.jobsHourly')"
          state="jobs"
        />
        <p class="note below">
          {{ t('info.asc.jobsNote') }}
        </p>
      </section>
      <section
        v-if="other"
        class="card"
      >
        <h3>
          {{ t('info.asc.other', { block: block.id }) }}
        </h3>
        <p
          class="other"
          data-testid="tt-info-other-crane"
        >
          <InfoLink :to="{ page: 'machine', id: other.id }">
            {{ yardCraneName(other) }}
          </InfoLink>
          <span class="note">{{ yardCraneDoing(other, data.nowS) }}</span>
        </p>
        <StateBar
          :states="yardStates(other.split, other.end)"
          legend="shares"
          slim
        />
      </section>
    </div>
  </div>
</template>

<style scoped src="./infoPage.css"></style>
<style scoped>
.study {
  margin-top: 0.6rem;
  padding: 0.35rem 0.8rem;
  font: inherit;
  font-size: var(--tt-text-sm);
  color: var(--tt-text);
  background: var(--tt-control);
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-sm);
}

.study:hover {
  background: var(--tt-control-hover);
}

.job {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 0 0.75rem;
}

.second {
  margin-top: 1.25rem;
}

.other {
  display: grid;
  gap: 0.15rem;
  margin-bottom: 0.5rem;
  justify-items: start;
}
</style>
