<script setup lang="ts">
/** One train: when it will be ready, what it brought, what it takes away and which boxes could hold it up. */
import { computed } from 'vue'
import InfoLink from './InfoLink.vue'
import TrainWagons from './TrainWagons.vue'
import { WAGONS } from '../../engine'
import { trainClock, trainLead, trainName } from '../../modules/trainText'
import { boxesOfWay, wagonsOf, type TrainsData } from '../../modules/trains'
import { useInfoStore } from '../../store/infoStore'
import { useTwinStore } from '../../store/twinStore'
import { t, tCount } from '../../i18n/messages'

const MOST_ROWS = 8

const props = defineProps<{ data: TrainsData; id: string }>()
const store = useTwinStore()
const info = useInfoStore()
const config = computed(() => store.config!)
const rail = computed(() => config.value.rail!)
const train = computed(() => props.data.trains.find((x) => x.id === props.id)!)
const count = (n: number): string => store.fmt.number(n, 0)
const clock = (s: number): string => trainClock(store.fmt, store.choice.startDateTime, s, props.data.nowS)
const time = (s: number): string => store.fmt.shortClock(store.choice.startDateTime, s).time
const ofAll = (way: 'in' | 'out'): string => {
  const boxes = boxesOfWay(train.value, way)
  return t('info.train.of', { n: count(boxes.filter((b) => b.doneS !== null).length), of: count(boxes.length) })
}

const facts = computed(() => {
  const spec = WAGONS[rail.value.wagonType]
  const placed = boxesOfWay(train.value, 'out').filter((b) => b.wagon !== null)
  const room = rail.value.wagons * spec.deckSlots.slice(0, rail.value.maxStack).reduce((n, s) => n + s, 0)
  const heaviest = Math.max(0, ...wagonsOf(train.value, 'out', rail.value.wagons).map((w) => w.grossT))
  return [
    { id: 'off', label: t('info.train.label.off'), value: ofAll('in') },
    { id: 'on', label: t('info.train.label.on'), value: ofAll('out') },
    { id: 'deadline', label: t('info.train.label.deadline'), value: time(train.value.deadlineS) },
    { id: 'space', label: t('info.train.label.space'), value: placed.length > 0 ? t('info.train.ofTeu', { n: count(placed.reduce((n, b) => n + b.slots, 0)), of: count(room) }) : '–' },
    { id: 'heaviest', label: t('info.train.label.heaviest'), value: placed.length > 0 ? t('info.train.ofMass', { n: store.fmt.massNumber(heaviest), of: store.fmt.mass(spec.maxKg / 1000, 0) }) : '–' },
  ]
})
/** Boxes that need others moved first, most first. */
const risks = computed(() => boxesOfWay(train.value, 'out').filter((b) => b.onTop > 0).sort((a, b) => b.onTop - a.onTop))
const planned = computed(() => boxesOfWay(train.value, 'out').some((b) => b.wagon !== null))
</script>

<template>
  <div
    class="stack"
    data-testid="tt-info-train"
    :data-id="id"
  >
    <div class="card status">
      <p
        class="lead"
        data-testid="tt-info-lead"
      >
        {{ trainLead(train, trainName(id, config), clock) }}
      </p>
    </div>
    <div class="facts">
      <div
        v-for="f in facts"
        :key="f.id"
        class="card"
        :data-testid="`tt-info-fact-${f.id}`"
      >
        <span class="label">{{ f.label }}</span>
        <strong>{{ f.value }}</strong>
      </div>
    </div>
    <section class="card">
      <div class="title">
        <h3>{{ t('info.train.brought') }}</h3>
        <span class="note">{{ t('info.train.wagonOne') }}</span>
      </div>
      <TrainWagons
        :train="train"
        way="in"
        :rail="rail"
      />
    </section>
    <section class="card">
      <div class="title">
        <h3>{{ t('info.train.takes') }}</h3>
        <span class="note">{{ t('info.train.weightNote', { most: store.fmt.mass(WAGONS[rail.wagonType].maxKg / 1000, 0) }) }}</span>
      </div>
      <TrainWagons
        v-if="planned"
        :train="train"
        way="out"
        :rail="rail"
      />
      <p
        v-else
        class="note"
      >
        {{ t('info.train.notPlanned', { n: count(boxesOfWay(train, 'out').length), time: clock(train.listClosesS) }) }}
      </p>
    </section>
    <div class="columns split">
      <section
        class="card"
        data-testid="tt-info-train-risks"
      >
        <h3>{{ t('info.train.risks') }}</h3>
        <table v-if="risks.length > 0">
          <thead>
            <tr>
              <th scope="col">
                {{ t('info.train.col.box') }}
              </th>
              <th scope="col">
                {{ t('info.train.col.wagon') }}
              </th>
              <th scope="col">
                {{ t('info.train.col.where') }}
              </th>
              <th scope="col">
                {{ t('info.train.col.onTop') }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="b in risks.slice(0, MOST_ROWS)"
              :key="b.id"
            >
              <td>
                <button
                  type="button"
                  class="link"
                  @click="info.showIn3D(b.id)"
                >
                  {{ b.id }}
                </button>
              </td>
              <td>{{ b.wagon === null ? '–' : b.wagon + 1 }}</td>
              <td>
                <InfoLink :to="{ page: 'block', id: b.blockId! }">
                  {{ b.blockId }}
                </InfoLink>
              </td>
              <td>{{ tCount('info.train.boxes', b.onTop, { n: b.onTop }) }}</td>
            </tr>
          </tbody>
        </table>
        <p
          v-else
          class="note"
        >
          {{ t('info.train.noRisks') }}
        </p>
        <p
          v-if="risks.length > MOST_ROWS"
          class="note below"
        >
          {{ t('info.train.moreRisks', { n: risks.length - MOST_ROWS }) }}
        </p>
      </section>
      <section class="card">
        <h3>{{ t('info.train.times') }}</h3>
        <table>
          <tbody>
            <tr>
              <td>{{ t('info.train.col.closes') }}</td><td>{{ clock(train.listClosesS) }}</td>
            </tr>
            <tr>
              <td>{{ t('info.train.col.arrives') }}</td><td>{{ clock(train.arrivedS ?? train.arriveS) }}</td>
            </tr>
            <tr>
              <td>{{ t('info.train.col.deadline') }}</td><td>{{ clock(train.deadlineS) }}</td>
            </tr>
            <tr>
              <td>{{ t('info.train.col.leaves') }}</td><td>{{ clock(train.departedS ?? train.departS) }}</td>
            </tr>
            <tr>
              <td>{{ t('info.train.missed') }}</td><td>{{ count(train.missed) }}</td>
            </tr>
          </tbody>
        </table>
      </section>
    </div>
  </div>
</template>

<style scoped src="./infoPage.css"></style>
