<script setup lang="ts">
/** All quay cranes: who is waiting, how each spent the last 2 hours, and which blocks the late boxes came from. */
import { computed, ref } from 'vue'
import HourBars from './HourBars.vue'
import SortHeader from './SortHeader.vue'
import StateBar from './StateBar.vue'
import WaitBlocks from './WaitBlocks.vue'
import { inPeriod, minutes, periodText } from '../../modules/infoText'
import { averageCrane, sortCranes, totalHourly, totalSplit, totalWaitBlocks, workRate, workTime, type CraneColumn, type QuayCranesData } from '../../modules/quayCranes'
import { craneStates, stateNow } from '../../modules/quayCraneText'
import type { TableSort } from '../../modules/tableSort'
import { useInfoStore } from '../../store/infoStore'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const TOP_BLOCKS = 6

const props = defineProps<{ data: QuayCranesData }>()
const store = useTwinStore()
const info = useInfoStore()

const sort = ref<TableSort<CraneColumn>>({ column: 'waiting', down: true })

const period = computed(() => periodText(props.data.periodS))
const rows = computed(() => sortCranes(props.data.cranes, sort.value.column, sort.value.down))
const total = computed(() => totalSplit(props.data.cranes))
const average = computed(() => averageCrane(props.data))
const count = (n: number): string => store.fmt.number(n, 0)
const sum = (of: (c: QuayCranesData['cranes'][number]) => number): string => count(props.data.cranes.reduce((n, c) => n + of(c), 0))

const rateOf = (c: QuayCranesData['cranes'][number]): string => {
  const rate = workRate([c])
  return rate === null ? '–' : count(rate)
}

const idle = computed(() => props.data.cranes.filter((c) => stateNow(c).id === 'idle').length)
const waiting = computed(() => props.data.cranes.filter((c) => c.now?.activity === 'box').length)
/** Waiting for boxes took a tenth or more of the time the cranes had work. */
const muchWaiting = computed(() => total.value.box > 0 && total.value.box >= 0.1 * workTime(total.value))
const longest = computed(() => {
  const [worst] = sortCranes(props.data.cranes, 'waiting')
  return worst && worst.split.box > 0 ? worst : null
})
</script>

<template>
  <div
    class="stack"
    data-testid="tt-info-quay-cranes"
  >
    <div class="card status">
      <p
        class="lead"
        data-testid="tt-info-lead"
      >
        <span>{{ waiting === 0 ? t('info.sts.noneWaiting') : t('info.sts.someWaiting', { n: waiting, of: data.cranes.length }) }}
          <template v-if="idle > 0">{{ idle === 1 ? t('info.sts.idleNowOne') : t('info.sts.idleNow', { n: idle }) }}</template>
          <template v-if="longest">{{ t('info.sts.longest', { id: longest.id, period: inPeriod(data.periodS), time: minutes(longest.split.box) }) }}</template></span>
      </p>
    </div>
    <div class="facts">
      <div class="card">
        <span class="label">{{ t('info.sts.label.rate') }}</span>
        <strong>{{ average ? count(average.perHour) : '–' }}</strong>
        <p class="note">
          {{ t('info.sts.fact.rateEach', { period }) }}
        </p>
      </div>
      <div class="card">
        <span class="label">{{ t('info.sts.label.wait') }}</span>
        <strong :class="{ bad: muchWaiting }">{{ minutes(total.box) }}</strong>
        <p class="note">
          {{ t('info.sts.fact.waitAll', { period, n: data.cranes.length }) }}
        </p>
      </div>
      <div class="card">
        <span class="label">{{ t('info.sts.label.other') }}</span>
        <strong>{{ minutes(total.other) }}</strong>
        <p class="note">
          {{ t('info.sts.fact.otherAll') }}
        </p>
      </div>
      <div class="card">
        <span class="label">{{ t('info.sts.label.idle') }}</span>
        <strong>{{ minutes(total.idle) }}</strong>
        <p class="note">
          {{ t('info.sts.fact.waitAll', { period, n: data.cranes.length }) }}
        </p>
      </div>
      <div class="card">
        <span class="label">{{ t('info.sts.label.left') }}</span>
        <strong>{{ sum((c) => c.left) }}</strong>
        <p class="note">
          {{ t('info.sts.fact.leftAll') }}
        </p>
      </div>
      <div class="card">
        <span class="label">{{ t('info.sts.label.twin') }}</span>
        <strong>{{ sum((c) => c.twinLifts) }}</strong>
        <p class="note">
          {{ t('info.sts.fact.twinAll') }}
        </p>
      </div>
    </div>

    <div class="columns split">
      <section class="card">
        <div class="title">
          <h3>{{ t('info.sts.every', { period }) }}</h3>
        </div>
        <StateBar
          :states="craneStates(total)"
          legend="names"
          hide-bar
        />
        <div class="row head">
          <SortHeader
            v-model="sort"
            list
            column="number"
            :label="t('info.sts.col.crane')"
            :names-up="['number']"
          />
          <span class="spent">{{ t('info.col.spent') }}</span>
          <SortHeader
            v-model="sort"
            list
            column="rate"
            :label="t('info.sts.col.rate')"
          />
          <SortHeader
            v-model="sort"
            list
            column="waiting"
            :label="t('info.sts.col.waited')"
          />
        </div>
        <button
          v-for="c in rows"
          :key="c.id"
          type="button"
          class="row"
          data-testid="tt-info-crane-row"
          :data-id="c.id"
          @click="info.open({ page: 'machine', id: c.id })"
        >
          <span
            class="name"
            :title="stateNow(c).label"
          ><i
            class="dot"
            :class="`state-${stateNow(c).id}`"
          />{{ c.id }}</span>
          <StateBar
            class="spent"
            :states="craneStates(c.split)"
            slim
          />
          <span :aria-label="t('info.sts.rate', { n: rateOf(c) })">{{ rateOf(c) }}</span>
          <span :aria-label="t('info.sts.waited', { time: minutes(c.split.box) })">{{ minutes(c.split.box) }}</span>
        </button>
        <p class="note below">
          {{ t('info.squareNote') }} {{ t('info.sts.idleNote') }}
        </p>
      </section>

      <div class="side">
        <section class="card">
          <h3>{{ t('info.sts.allPeriod', { period }) }}</h3>
          <StateBar
            :states="craneStates(total)"
            legend="shares"
          />
        </section>
        <section class="card">
          <h3>{{ t('info.eachHourAll') }}</h3>
          <HourBars
            :values="totalHourly(data.cranes)"
            :label="t('info.eachHourAll')"
          />
        </section>
        <section class="card">
          <h3>{{ t('info.sts.lateFrom') }}</h3>
          <WaitBlocks :blocks="totalWaitBlocks(data.cranes).slice(0, TOP_BLOCKS)" />
          <p class="note below">
            {{ t('info.sts.lateNote', { period }) }}
          </p>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped src="./infoPage.css"></style>
<style scoped>
@container info (min-width: 34.01rem) {
  .row {
    grid-template-columns: 6rem minmax(0, 1fr) 7rem 5.5rem;
  }
}
</style>
