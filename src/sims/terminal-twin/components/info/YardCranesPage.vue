<script setup lang="ts">
/** All yard cranes: who digs, and how each spent the last 2 hours. The two ends of the blocks have their own lists, as they do different work. */
import { computed, ref } from 'vue'
import HourBars from './HourBars.vue'
import StateBar from './StateBar.vue'
import WaitBlocks from './WaitBlocks.vue'
import TtTabs from '../ui/TtTabs.vue'
import { inPeriod, minutes, minutesSeconds, periodText } from '../../modules/infoText'
import { averageYardCrane, sortYardCranes, totalYardHourly, totalYardSplit, YARD_CRANE_SORTS, yardJobRate, yardJobTime, type YardCranesData, type YardCraneSort } from '../../modules/yardCranes'
import { yardActivityLabel, yardCraneName, yardStates } from '../../modules/yardCraneText'
import { useInfoStore } from '../../store/infoStore'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const TOP_BLOCKS = 6

const props = defineProps<{ data: YardCranesData }>()
const store = useTwinStore()
const info = useInfoStore()

const sort = ref<YardCraneSort>('digging')
const sorts = YARD_CRANE_SORTS.map((id) => ({ id, label: t(`info.asc.sort.${id}`) }))

const period = computed(() => periodText(props.data.periodS))
const count = (n: number): string => store.fmt.number(n, 0)
const lists = computed(() =>
  (['wstp', 'lstp', null] as const).flatMap((end) => {
    const cranes = props.data.cranes.filter((c) => c.end === end)
    return cranes.length > 0 ? [{ end, key: end ?? ('only' as const), rows: sortYardCranes(cranes, sort.value), total: totalYardSplit(cranes), average: averageYardCrane(props.data, end) }] : []
  }),
)

const digging = computed(() => props.data.cranes.filter((c) => c.now.activity === 'dig').length)
const most = computed(() => {
  const [worst] = sortYardCranes(props.data.cranes, 'digging')
  return worst && worst.split.dig > 0 ? worst : null
})
const total = computed(() => totalYardSplit(props.data.cranes))
/** Per crane, over them all: a share of its time says more than hours added up. */
const each = (s: number): string => minutes(s / Math.max(1, props.data.cranes.length))
const rate = computed(() => yardJobRate(props.data.cranes))
const jobTime = computed(() => yardJobTime(props.data.cranes))
const lifts = computed(() => totalYardHourly(props.data.cranes, 'hourlyDigs'))
const waiting = computed(() => props.data.blocks.reduce((n, b) => n + b.waiting.length, 0))
const waitBlocks = computed(() =>
  props.data.blocks
    .filter((b) => b.waitS > 0)
    .sort((a, b) => b.waitS - a.waitS)
    .slice(0, TOP_BLOCKS)
    .map((b) => ({ blockId: b.id, s: b.waitS })),
)
</script>

<template>
  <div
    class="stack"
    data-testid="tt-info-yard-cranes"
  >
    <div class="card">
      <p
        class="lead"
        data-testid="tt-info-lead"
      >
        <span>{{ digging === 0 ? t('info.asc.noneDigging') : t('info.asc.digging', { n: digging, of: data.cranes.length }) }}
          <template v-if="most">{{ t('info.asc.mostDigging', { crane: yardCraneName(most), time: minutes(most.split.dig), period: inPeriod(data.periodS) }) }}</template></span>
      </p>
    </div>
    <div class="facts">
      <div class="card">
        <span class="label">{{ t('info.asc.label.dig') }}</span>
        <strong>{{ each(total.dig) }}</strong>
        <p class="note">
          {{ t('info.asc.fact.each', { period }) }}
        </p>
      </div>
      <div
        class="card"
        data-testid="tt-info-lifts"
      >
        <span class="label">{{ t('info.asc.label.lifts') }}</span>
        <strong>{{ count(lifts[lifts.length - 1] ?? 0) }}</strong>
        <p class="note">
          {{ data.nowS > 3600 ? t('info.asc.fact.lifts', { n: count(data.digLifts) }) : t('info.asc.fact.liftsStart') }}
        </p>
      </div>
      <div class="card">
        <span class="label">{{ t('info.asc.label.rate') }}</span>
        <strong>{{ rate === null ? '–' : count(rate) }}</strong>
        <p class="note">
          {{ t('info.asc.fact.each', { period }) }}
        </p>
      </div>
      <div class="card">
        <span class="label">{{ t('info.asc.label.jobTime') }}</span>
        <strong>{{ jobTime === null ? '–' : minutesSeconds(jobTime) }}</strong>
        <p class="note">
          {{ period }}
        </p>
      </div>
      <div class="card">
        <span class="label">{{ t('info.asc.label.idle') }}</span>
        <strong>{{ each(total.idle) }}</strong>
        <p class="note">
          {{ t('info.asc.fact.each', { period }) }}
        </p>
      </div>
      <div class="card">
        <span class="label">{{ t('info.asc.label.waiting') }}</span>
        <strong>{{ count(waiting) }}</strong>
        <p class="note">
          {{ t('info.asc.fact.waiting') }}
        </p>
      </div>
    </div>

    <div class="title lists">
      <h3>{{ t('info.asc.everyCrane', { period }) }}</h3>
      <TtTabs
        v-model="sort"
        :options="sorts"
        :label="t('info.sort')"
        testid="tt-info-sort"
      />
    </div>
    <div
      class="columns"
      :class="{ ends: lists.length > 1 }"
    >
      <section
        v-for="l in lists"
        :key="l.key"
        class="card"
        :data-testid="`tt-info-end-${l.key}`"
      >
        <h3>{{ t(`info.asc.every.${l.key}`) }}</h3>
        <p class="note about">
          {{ t(`info.asc.end.${l.key}`) }}
        </p>
        <StateBar
          :states="yardStates(l.total, l.end)"
          legend="names"
          hide-bar
        />
        <div
          class="row head"
          aria-hidden="true"
        >
          <span />
          <span class="spent">{{ t('info.col.spent') }}</span>
          <span>{{ t('info.asc.col.jobs') }}</span>
          <span>{{ t('info.asc.col.dig') }}</span>
        </div>
        <div
          v-if="l.average"
          class="row average"
        >
          <span class="spent">{{ t('info.asc.averageRow') }}</span>
          <StateBar
            class="spent"
            :states="yardStates(l.average.split, l.end)"
            slim
          />
          <span>{{ count(l.average.jobs) }}</span>
          <span>{{ minutes(l.average.split.dig) }}</span>
        </div>
        <button
          v-for="c in l.rows"
          :key="c.id"
          type="button"
          class="row"
          data-testid="tt-info-crane-row"
          :data-id="c.id"
          :aria-label="yardCraneName(c)"
          @click="info.open({ page: 'machine', id: c.id })"
        >
          <span
            class="name"
            :title="yardActivityLabel(c.now.activity)"
          ><i
            class="dot"
            :class="`state-${c.now.activity}`"
          />{{ c.blockId }}</span>
          <StateBar
            class="spent"
            :states="yardStates(c.split, l.end)"
            slim
          />
          <span :aria-label="t('info.asc.jobs', { n: count(c.jobs) })">{{ count(c.jobs) }}</span>
          <span :aria-label="t('info.asc.dug', { time: minutes(c.split.dig) })">{{ minutes(c.split.dig) }}</span>
        </button>
      </section>
    </div>
    <p class="note">
      {{ t('info.squareNote') }} {{ t('info.asc.idleNote') }}
    </p>

    <div class="columns three">
      <section class="card">
        <h3>{{ t('info.asc.keptWaiting') }}</h3>
        <WaitBlocks :blocks="waitBlocks" />
        <p class="note below">
          {{ t('info.sts.lateNote', { period }) }}
        </p>
      </section>
      <section class="card">
        <h3>{{ t('info.asc.liftsAll') }}</h3>
        <HourBars
          :values="lifts"
          :label="t('info.asc.liftsAll')"
          state="dig"
        />
      </section>
      <section class="card">
        <h3>{{ t('info.asc.jobsAll') }}</h3>
        <HourBars
          :values="totalYardHourly(data.cranes, 'hourly')"
          :label="t('info.asc.jobsAll')"
          state="jobs"
        />
        <p class="note below">
          {{ t('info.asc.jobsNote') }}
        </p>
      </section>
    </div>
  </div>
</template>

<style scoped src="./infoPage.css"></style>
<style scoped>
/* one choice for both lists, so it stands above them */
.lists {
  margin: 0.4rem 0 0;
}

.about {
  margin-bottom: 0.5rem;
}

.row {
  grid-template-columns: 4.5rem minmax(0, 1fr) 3rem 4.5rem;
  min-height: 2.3rem;
}

/* the one row that is no crane: what the others are compared with */
.row.average {
  border-radius: var(--tt-radius-sm);
  background: var(--tt-surface-sunken);
  color: var(--tt-text-muted);
}

@container info (min-width: 56rem) {
  .ends {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: stretch;
  }
}
</style>
