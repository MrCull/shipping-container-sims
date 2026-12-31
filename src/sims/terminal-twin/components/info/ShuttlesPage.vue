<script setup lang="ts">
/** All shuttles: how many have a job, how each spent the last 2 hours, and how the work is shared between them. */
import { computed, ref } from 'vue'
import CraneBoxesList from './CraneBoxesList.vue'
import InfoLink from './InfoLink.vue'
import HourBars from './HourBars.vue'
import SortHeader from './SortHeader.vue'
import StateBar from './StateBar.vue'
import { minutes, minutesSeconds, periodText } from '../../modules/infoText'
import { atWork, averageSplit, emptyShare, jobTime, sortShuttles, totalCranes, totalHourly, totalSplit, workRate, type ShuttleColumn, type ShuttlesData } from '../../modules/shuttles'
import { shuttleStates, stateNow } from '../../modules/shuttleText'
import type { TableSort } from '../../modules/tableSort'
import { useInfoStore } from '../../store/infoStore'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const props = defineProps<{ data: ShuttlesData }>()
const store = useTwinStore()
const info = useInfoStore()

const sort = ref<TableSort<ShuttleColumn>>({ column: 'boxes', down: true })

const shuttles = computed(() => props.data.shuttles)
const period = computed(() => periodText(props.data.periodS))
const rows = computed(() => sortShuttles(atWork(props.data), sort.value.column, sort.value.down))
/** Those without any job in the period share one line: a row each would only repeat an empty bar. */
const without = computed(() => shuttles.value.filter((s) => !rows.value.includes(s)))
const average = computed(() => averageSplit(props.data))
const total = computed(() => totalSplit(shuttles.value))
const count = (n: number): string => store.fmt.number(n, 0)
const orDash = (n: number | null, text: (n: number) => string): string => (n === null ? '–' : text(n))
const rateOf = (s: ShuttlesData['shuttles'][number]): string => orDash(workRate([s]), count)

const carrying = computed(() => shuttles.value.filter((s) => s.now.activity === 'carry').length)
const idle = computed(() => shuttles.value.filter((s) => s.now.activity === 'idle').length)
const unused = computed(() => shuttles.value.filter((s) => s.totalBoxes === 0).length)
const each = computed(() => shuttles.value.reduce((n, s) => n + s.periodBoxes, 0) / shuttles.value.length)

/** An average number of boxes: with a decimal while it is small. */
const few = (n: number): string => store.fmt.number(n, n < 10 ? 1 : 0)
const lead = computed(() =>
  [
    t('info.shc.carryingNow', { n: carrying.value, of: shuttles.value.length }),
    idle.value === 0 ? '' : idle.value === 1 ? t('info.shc.idleNowOne') : t('info.shc.idleNow', { n: idle.value }),
    unused.value === 0 ? '' : unused.value === 1 ? t('info.shc.unusedOne') : t('info.shc.unused', { n: unused.value }),
  ]
    .filter(Boolean)
    .join(' '),
)

/** Shuttles that only serve trucks (#577) do no ship work, so they are left out here: the gatehouse shows them. */
const forTrucks = computed(() => store.config?.landside?.handover?.carriers ?? 0)

const facts = computed(() => [
  { id: 'rate', label: t('info.shc.label.rate'), value: orDash(workRate(shuttles.value), count), note: t('info.shc.fact.rate', { period: period.value }) },
  { id: 'each', label: t('info.shc.label.each'), value: few(each.value), note: t('info.shc.fact.each', { period: period.value, n: shuttles.value.length }) },
  { id: 'job-time', label: t('info.shc.label.jobTime'), value: orDash(jobTime(shuttles.value), minutesSeconds), note: t('info.shc.fact.jobTime', { period: period.value }) },
  { id: 'empty', label: t('info.shc.label.empty'), value: orDash(emptyShare(shuttles.value), (n) => t('info.percent', { n: count(n) })), note: t('info.shc.fact.empty', { period: period.value }) },
  { id: 'idle', label: t('info.shc.label.idle'), value: minutes(total.value.idle / shuttles.value.length), note: t('info.shc.fact.idle', { period: period.value, n: shuttles.value.length }) },
  { id: 'most-busy', label: t('info.shc.label.mostBusy'), value: t('info.shc.of', { n: props.data.mostBusy, of: shuttles.value.length }), note: t('info.shc.fact.mostBusy', { period: period.value }) },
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
        <span>{{ lead }}</span>
      </p>
      <p
        v-if="forTrucks > 0"
        class="note"
        data-testid="tt-info-for-trucks"
      >
        {{ t(store.config?.rail ? 'info.shc.forTrucksTrains' : 'info.shc.forTrucks', { n: forTrucks }) }}
        <InfoLink :to="{ panel: 'gate', view: store.config?.rail ? 'land' : 'overview' }">
          {{ t('info.shc.forTrucksLink') }}
        </InfoLink>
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
        </div>
        <StateBar
          :states="shuttleStates(total)"
          legend="names"
          hide-bar
        />
        <div class="row head">
          <SortHeader
            v-model="sort"
            list
            column="number"
            :label="t('info.shc.col.shuttle')"
            :names-up="['number']"
          />
          <span class="spent">{{ t('info.col.spent') }}</span>
          <SortHeader
            v-model="sort"
            list
            column="boxes"
            :label="t('info.shc.col.boxes')"
          />
          <SortHeader
            v-model="sort"
            list
            column="rate"
            :label="t('info.shc.col.rate')"
          />
          <SortHeader
            v-model="sort"
            list
            column="idle"
            :label="t('info.shc.state.idle')"
          />
        </div>
        <div
          v-if="average"
          class="row average"
          :title="t('info.shc.averageRowHint', { n: rows.length })"
        >
          <span class="spent">{{ t('info.shc.averageRow') }}</span>
          <StateBar
            class="spent"
            :states="shuttleStates(average)"
            slim
          />
          <span>{{ few(rows.reduce((n, s) => n + s.periodBoxes, 0) / rows.length) }}</span>
          <span>{{ orDash(workRate(rows), count) }}</span>
          <span>{{ minutes(average.idle) }}</span>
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
        <p
          v-if="without.length > 0"
          class="without"
          data-testid="tt-info-without"
        >
          <span>{{ t('info.shc.without', { period }) }}</span>
          <InfoLink
            v-for="s in without"
            :key="s.id"
            :to="{ page: 'machine', id: s.id }"
          >
            {{ s.id }}
          </InfoLink>
        </p>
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

.row > span:last-child {
  white-space: nowrap;
}

.without {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem 0.75rem;
  padding: 0.75rem 0.5rem;
  border-top: 1px solid var(--tt-border);
  font-size: var(--tt-text-md);
}

@container info (max-width: 34rem) {
  .row {
    grid-template-columns: 4.5rem minmax(0, 1fr) 2.5rem 2.2rem 4.4rem;
  }
}
</style>
