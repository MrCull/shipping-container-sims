<script setup lang="ts">
/** One shuttle: what it is doing now, how it compares with the others, its last jobs and the quay cranes it worked for. */
import { computed } from 'vue'
import CraneBoxesList from './CraneBoxesList.vue'
import HourBars from './HourBars.vue'
import JobText from './JobText.vue'
import MachineChips from './MachineChips.vue'
import StateBar from './StateBar.vue'
import StateStrip from './StateStrip.vue'
import { minutes, minutesSeconds, periodText } from '../../modules/infoText'
import { atWork, averageSplit, emptyShare, jobTime, workRate, type ShuttlesData } from '../../modules/shuttles'
import { activityLabel, boxNames, doingKey, shuttleStates, stateNow } from '../../modules/shuttleText'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const props = defineProps<{ data: ShuttlesData; id: string }>()
const store = useTwinStore()

const shuttle = computed(() => props.data.shuttles.find((s) => s.id === props.id)!)
const period = computed(() => periodText(props.data.periodS))
const busy = computed(() => atWork(props.data))
const average = computed(() => averageSplit(props.data))
const count = (n: number): string => store.fmt.number(n, 0)
const now = computed(() => stateNow(shuttle.value))
const chips = computed(() => props.data.shuttles.map((s) => ({ id: s.id, state: stateNow(s).id, stateLabel: stateNow(s).label })))
const sinceNow = computed(() => minutes(props.data.nowS - shuttle.value.now.sinceS))

const orDash = (n: number | null, text: (n: number) => string): string => (n === null ? '–' : text(n))
const percent = (n: number): string => t('info.percent', { n: count(n) })
/** Each figure of this shuttle, with the average shuttle's to compare with. */
const facts = computed(() => {
  const s = shuttle.value
  const avg = average.value
  const all = busy.value
  const rows: { id: string; label: string; value: string; average: string | null }[] = [
    { id: 'rate', label: t('info.shc.label.rate'), value: orDash(workRate([s]), count), average: avg && orDash(workRate(all), count) },
    { id: 'job-time', label: t('info.shc.label.jobTime'), value: orDash(jobTime([s]), minutesSeconds), average: jobTime(all) === null ? null : minutesSeconds(jobTime(all)!) },
    { id: 'waited', label: t('info.shc.label.wait'), value: minutes(s.split.wait), average: avg && minutes(avg.wait) },
    { id: 'idle', label: t('info.shc.label.idle'), value: minutes(s.split.idle), average: avg && minutes(avg.idle) },
    { id: 'empty', label: t('info.shc.label.empty'), value: orDash(emptyShare([s]), percent), average: emptyShare(all) === null ? null : percent(emptyShare(all)!) },
  ]
  return rows.map((r) => ({ ...r, note: r.average === null ? period.value : t('info.sts.fact.average', { period: period.value, value: r.average }) }))
})
const strip = computed(() => shuttle.value.strip.map((s) => ({ state: s.activity, label: activityLabel(s.activity), fromS: s.fromS, toS: s.toS, waits: s.activity === 'wait' })))
</script>

<template>
  <div
    class="stack"
    data-testid="tt-info-shuttle"
    :data-id="id"
  >
    <MachineChips
      :machines="chips"
      :current="id"
      :label="t('info.shc.chips')"
    />
    <div class="card status">
      <p
        class="lead"
        data-testid="tt-info-lead"
      >
        <i
          class="dot"
          :class="`state-${now.id}`"
        />
        <JobText
          v-if="shuttle.job"
          :text="doingKey(shuttle, data.nowS)"
          :job="shuttle.job"
          :params="{ time: sinceNow }"
        />
        <span v-else>{{ t(doingKey(shuttle, data.nowS), { time: sinceNow }) }}</span>
      </p>
    </div>

    <div class="facts">
      <div
        v-for="f in facts"
        :key="f.id"
        class="card"
        :data-testid="`tt-info-${f.id}`"
      >
        <span class="label">{{ f.label }}</span>
        <strong>{{ f.value }}</strong>
        <p class="note">
          {{ f.note }}
        </p>
      </div>
      <div
        class="card"
        data-testid="tt-info-carried"
      >
        <span class="label">{{ t('info.shc.label.carried') }}</span>
        <strong>{{ count(shuttle.totalBoxes) }}</strong>
        <p class="note">
          {{ data.periodS < 7200 ? period : t('info.shc.fact.carried', { period, n: count(shuttle.periodBoxes) }) }}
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
        :states="shuttleStates(shuttle.split)"
        legend="shares"
        hide-bar
      />
      <template v-if="average">
        <p class="note compare">
          {{ t('info.shc.averageBar', { n: busy.length }) }}
        </p>
        <StateBar
          :states="shuttleStates(average)"
          slim
        />
      </template>
    </section>

    <div class="columns three">
      <section class="card">
        <h3>{{ t('info.shc.last') }}</h3>
        <ul
          v-if="shuttle.last.length > 0"
          class="list"
          data-testid="tt-info-last"
        >
          <li
            v-for="j in shuttle.last"
            :key="j.startS"
          >
            <span class="box">{{ boxNames(j) }}</span>
            <p class="note">
              <JobText
                text="info.shc.job"
                :job="j"
                :params="{ time: minutesSeconds(j.endS! - j.startS) }"
              />
            </p>
          </li>
        </ul>
        <p
          v-else
          class="note"
        >
          {{ t('info.none') }}
        </p>
      </section>
      <section class="card">
        <h3>{{ t('info.shc.served', { period }) }}</h3>
        <CraneBoxesList :cranes="shuttle.cranes" />
        <p
          v-if="shuttle.cranes.length > 0"
          class="note below"
        >
          {{ t('info.shc.servedNote') }}
        </p>
      </section>
      <section class="card">
        <h3>{{ t('info.eachHour') }}</h3>
        <HourBars
          :values="shuttle.hourly"
          :label="t('info.eachHour')"
        />
      </section>
    </div>
  </div>
</template>

<style scoped src="./infoPage.css"></style>
<style scoped>
.box {
  font-weight: 600;
}
</style>
