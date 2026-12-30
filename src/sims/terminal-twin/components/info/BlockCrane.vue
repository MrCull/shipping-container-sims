<script setup lang="ts">
/** A yard crane beside the boxes of its block: what it does now, and its last 2 hours next to the average crane at its end. The slot holds what stands at that end. */
import { computed } from 'vue'
import InfoLink from './InfoLink.vue'
import StateBar from './StateBar.vue'
import { minutes, minutesSeconds, periodText } from '../../modules/infoText'
import { averageYardCrane, yardJobRate, yardJobTime, type YardCrane, type YardCranesData } from '../../modules/yardCranes'
import { yardCraneDoing, yardStates } from '../../modules/yardCraneText'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const props = defineProps<{ crane: YardCrane; data: YardCranesData }>()
const store = useTwinStore()

const end = computed(() => props.crane.end ?? 'only')
const average = computed(() => averageYardCrane(props.data, props.crane.end))
const rows = computed(() => {
  const mean = average.value ? yardStates(average.value.split, props.crane.end) : []
  return yardStates(props.crane.split, props.crane.end).map((s) => ({
    ...s,
    average: mean.find((m) => m.id === s.id)?.value ?? null,
    bad: s.id === 'dig' && average.value !== null && s.value > 1.25 * average.value.split.dig,
  }))
})
const figures = computed(() => {
  const rate = yardJobRate([props.crane])
  const time = yardJobTime([props.crane])
  const number = (n: number | null | undefined): string => (n == null ? '–' : store.fmt.number(n, 0))
  const length = (s: number | null | undefined): string => (s == null ? '–' : minutesSeconds(s))
  return [
    { label: t('info.asc.label.rate'), own: number(rate), average: number(average.value?.perHour) },
    { label: t('info.asc.label.jobTime'), own: length(time), average: length(average.value?.jobS) },
  ]
})
</script>

<template>
  <section
    class="card"
    :data-testid="`tt-info-crane-${end}`"
  >
    <div class="title">
      <h3>{{ t(`info.yard.crane.${end}`) }}</h3>
      <InfoLink :to="{ page: 'machine', id: crane.id }">
        {{ t('info.yard.cranePage') }}
      </InfoLink>
    </div>
    <p class="now">
      <i
        class="dot"
        :class="`state-${crane.now.activity}`"
      />
      <span>{{ yardCraneDoing(crane, data.nowS) }}</span>
    </p>
    <template v-if="data.periodS > 0">
      <p class="note compare">
        {{ t('info.sts.did', { period: periodText(data.periodS) }) }}
      </p>
      <StateBar :states="rows" />
      <template v-if="average">
        <p class="note compare">
          {{ t(`info.yard.averageOf.${end}`, { n: average.count }) }}
        </p>
        <StateBar
          :states="yardStates(average.split, crane.end)"
          slim
        />
      </template>
      <table>
        <thead>
          <tr class="note">
            <td />
            <th scope="col">
              {{ crane.blockId }}
            </th>
            <th scope="col">
              {{ t('info.yard.col.average') }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="r in rows"
            :key="r.id"
          >
            <th scope="row">
              <span><i
                class="dot"
                :class="`state-${r.id}`"
              />{{ r.label }}</span>
            </th>
            <td :class="{ bad: r.bad }">
              {{ minutes(r.value) }}
            </td>
            <td class="note">
              {{ r.average === null ? '–' : minutes(r.average) }}
            </td>
          </tr>
          <tr
            v-for="f in figures"
            :key="f.label"
          >
            <th scope="row">
              {{ f.label }}
            </th>
            <td>{{ f.own }}</td>
            <td class="note">
              {{ f.average }}
            </td>
          </tr>
        </tbody>
      </table>
    </template>
    <slot />
  </section>
</template>

<style scoped src="./infoPage.css"></style>
<style scoped>
.title {
  font-size: var(--tt-text-sm);
}

.now {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
  min-height: 2.8em;
  font-size: var(--tt-text-md);
  line-height: 1.4;
  overflow-wrap: anywhere;
}

table {
  width: 100%;
  margin-top: 0.75rem;
  border-collapse: collapse;
  font-size: var(--tt-text-sm);
}

tbody tr {
  border-top: 1px solid var(--tt-border);
}

th,
td {
  padding: 0.35rem 0;
  font-weight: 400;
  text-align: right;
  white-space: nowrap;
}

th[scope='row'] {
  white-space: normal;
  text-align: left;
}

th span {
  display: flex;
  align-items: baseline;
  gap: 0.4rem;
}

td + td,
th + th,
th + td {
  padding-left: 0.5rem;
}

tbody td:nth-child(2) {
  font-weight: 650;
}

.bad {
  color: var(--tt-danger);
}
</style>
