<script setup lang="ts">
/** All shuttles: how many have a job, how each spent the last 2 hours, and how the work is shared between them. */
import { computed, ref } from 'vue'
import CraneBoxesList from './CraneBoxesList.vue'
import HourBars from './HourBars.vue'
import StateBar from './StateBar.vue'
import TtTabs from '../ui/TtTabs.vue'
import { minutes, minutesSeconds, periodText } from '../../modules/infoText'
import { emptyShare, jobTime, SHUTTLE_SORTS, sortShuttles, totalCranes, totalHourly, totalSplit, workRate, type ShuttlesData, type ShuttleSort } from '../../modules/shuttles'
import { shuttleStates, stateNow } from '../../modules/shuttleText'
import { useInfoStore } from '../../store/infoStore'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const props = defineProps<{ data: ShuttlesData }>()
const store = useTwinStore()
const info = useInfoStore()

const sort = ref<ShuttleSort>('boxes')
const sorts = SHUTTLE_SORTS.map((id) => ({ id, label: t(`info.shc.sort.${id}`) }))

const shuttles = computed(() => props.data.shuttles)
const period = computed(() => periodText(props.data.periodS))
const rows = computed(() => sortShuttles(shuttles.value, sort.value))
const total = computed(() => totalSplit(shuttles.value))
const count = (n: number): string => store.fmt.number(n, 0)
const orDash = (n: number | null, text: (n: number) => string): string => (n === null ? '–' : text(n))
const rateOf = (s: ShuttlesData['shuttles'][number]): string => orDash(workRate([s]), count)

const carrying = computed(() => shuttles.value.filter((s) => s.now.activity === 'carry').length)
const idle = computed(() => shuttles.value.filter((s) => s.now.activity === 'idle').length)
const unused = computed(() => shuttles.value.filter((s) => s.totalBoxes === 0).length)
const each = computed(() => shuttles.value.reduce((n, s) => n + s.periodBoxes, 0) / shuttles.value.length)

const facts = computed(() => [
  { id: 'rate', label: t('info.shc.label.rate'), value: orDash(workRate(shuttles.value), count), note: t('info.shc.fact.rate', { period: period.value }) },
  { id: 'each', label: t('info.shc.label.each'), value: count(each.value), note: t('info.shc.fact.each', { period: period.value, n: shuttles.value.length }) },
  { id: 'job-time', label: t('info.shc.label.jobTime'), value: orDash(jobTime(shuttles.value), minutesSeconds), note: t('info.shc.fact.jobTime', { period: period.value }) },
  { id: 'empty', label: t('info.shc.label.empty'), value: orDash(emptyShare(shuttles.value), (n) => t('info.percent', { n: count(n) })), note: t('info.shc.fact.empty', { period: period.value }) },
  { id: 'idle', label: t('info.shc.label.idle'), value: minutes(total.value.idle), note: t('info.sts.fact.waitAll', { period: period.value, n: shuttles.value.length }) },
  { id: 'unused', label: t('info.shc.label.unused'), value: t('info.shc.of', { n: unused.value, of: shuttles.value.length }), note: t('info.shc.fact.unused') },
])
</script>

<template>
  <div
    class="stack"
    data-testid="tt-info-shuttles"
  >
    <div class="card status">
      <p
        class="lead"
        data-testid="tt-info-lead"
      >
        <span>{{ t('info.shc.carryingNow', { n: carrying, of: shuttles.length }) }}
          <template v-if="idle > 0">{{ idle === 1 ? t('info.shc.idleNowOne') : t('info.shc.idleNow', { n: idle }) }}</template></span>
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
    </div>

    <div class="columns split">
      <section class="card">
        <div class="title">
          <h3>{{ t('info.shc.every', { period }) }}</h3>
          <TtTabs
            v-model="sort"
            :options="sorts"
            :label="t('info.sort')"
            testid="tt-info-sort"
          />
        </div>
        <StateBar
          :states="shuttleStates(total)"
          legend="names"
          hide-bar
        />
        <div
          class="row head"
          aria-hidden="true"
        >
          <span />
          <span class="spent">{{ t('info.col.spent') }}</span>
          <span>{{ t('info.shc.col.boxes') }}</span>
          <span>{{ t('info.shc.col.rate') }}</span>
          <span>{{ t('info.shc.state.idle') }}</span>
        </div>
        <button
          v-for="s in rows"
          :key="s.id"
          type="button"
          class="row"
          data-testid="tt-info-shuttle-row"
          :data-id="s.id"
          @click="info.open({ page: 'machine', id: s.id })"
        >
          <span
            class="name"
            :title="stateNow(s).label"
          ><i
            class="dot"
            :class="`state-${stateNow(s).id}`"
          />{{ s.id }}</span>
          <StateBar
            class="spent"
            :states="shuttleStates(s.split)"
            slim
          />
          <span :aria-label="t('info.shc.boxes', { n: count(s.periodBoxes) })">{{ count(s.periodBoxes) }}</span>
          <span :aria-label="t('info.sts.rate', { n: rateOf(s) })">{{ rateOf(s) }}</span>
          <span :aria-label="t('info.shc.noJobFor', { time: minutes(s.split.idle) })">{{ minutes(s.split.idle) }}</span>
        </button>
        <p class="note below">
          {{ t('info.squareNote') }} {{ t('info.shc.idleNote') }}
        </p>
      </section>

      <div class="side">
        <section class="card">
          <h3>{{ t('info.shc.allPeriod', { period }) }}</h3>
          <StateBar
            :states="shuttleStates(total)"
            legend="shares"
          />
        </section>
        <section class="card">
          <h3>{{ t('info.eachHourAll') }}</h3>
          <HourBars
            :values="totalHourly(shuttles)"
            :label="t('info.eachHourAll')"
          />
        </section>
        <section class="card">
          <h3>{{ t('info.shc.servedAll', { period }) }}</h3>
          <CraneBoxesList :cranes="totalCranes(shuttles)" />
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped src="./infoPage.css"></style>
<style scoped>
.row {
  grid-template-columns: 6rem minmax(0, 1fr) 3.5rem 4.5rem 5.5rem;
}

@container info (max-width: 34rem) {
  .row {
    grid-template-columns: 4.6rem minmax(0, 1fr) 2.6rem 3rem 3.8rem;
  }
}
</style>
