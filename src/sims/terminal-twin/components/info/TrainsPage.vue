<script setup lang="ts">
/** The trains: the one at the track with the row beside it, how its lifts go, where its boxes are, and the trains to come. */
import { computed } from 'vue'
import HourBars from './HourBars.vue'
import InfoLink from './InfoLink.vue'
import LiftsChart from './LiftsChart.vue'
import TrackDrawing from './TrackDrawing.vue'
import { paceSetter, trainClock, trainLead, trainName } from '../../modules/trainText'
import { boxesOfWay, buried, currentTrain, isHere, TRAIN_BOX_PLACES, type TrainsData, type TrainView } from '../../modules/trains'
import { useTwinStore } from '../../store/twinStore'
import { t, tCount } from '../../i18n/messages'

const props = defineProps<{ data: TrainsData }>()
const store = useTwinStore()
const config = computed(() => store.config!)
const rail = computed(() => config.value.rail!)
const name = (id: string): string => trainName(id, config.value)
const count = (n: number): string => store.fmt.number(n, 0)
const clock = (s: number): string => trainClock(store.fmt, store.choice.startDateTime, s, props.data.nowS)

const current = computed(() => currentTrain(props.data))
const here = computed(() => current.value !== undefined && isHere(current.value))
const others = computed(() => props.data.trains.filter((x) => x.id !== current.value?.id || !here.value))
const places = (train: TrainView, way: 'in' | 'out') => {
  const boxes = boxesOfWay(train, way)
  return TRAIN_BOX_PLACES.map((p) => ({ id: p, n: count(boxes.filter((b) => b.place === p).length) }))
}
const COLUMNS = ['train', 'arrives', 'inYard', 'closes', 'deadline', 'leaves', 'state'] as const
const cells = (x: TrainView): string[] => [
  name(x.id),
  clock(x.arrivedS ?? x.arriveS),
  x.status === 'departed' ? '–' : inYard(x),
  clock(x.listClosesS),
  clock(x.deadlineS),
  clock(x.departedS ?? x.departS),
  t(`info.train.status.${x.status}`),
]
const inYard = (x: TrainView): string => {
  const out = boxesOfWay(x, 'out')
  return t('info.train.of', { n: count(out.filter((b) => b.place === 'yard').length), of: count(out.length) })
}
const landRows = computed(() => (['train', 'truck'] as const).map((k) => ({ id: k, label: t(`info.train.by.${k}`), ...props.data.land[k] })))
const share = computed((): string => {
  const { train, truck } = props.data.land
  const all = train.in + train.out + truck.in + truck.out
  return all === 0 ? '–' : t('info.percent', { n: count((100 * (train.in + train.out)) / all) })
})
</script>

<template>
  <div
    class="stack"
    data-testid="tt-info-trains"
  >
    <div class="card status">
      <p
        class="lead"
        data-testid="tt-info-lead"
      >
        {{ current ? trainLead(current, name(current.id), clock) : t('info.train.noMore') }}
      </p>
    </div>

    <template v-if="current">
      <section class="card">
        <div class="title">
          <h3>
            {{ t(here ? 'info.train.onTrack' : 'info.train.trackEmpty') }}
            <InfoLink
              :to="{ page: 'train', id: current.id }"
              data-testid="tt-info-train-link"
            >
              {{ name(current.id) }}
            </InfoLink>
          </h3>
          <span class="note">{{ t(`info.train.rowNote.${data.waitsOn}`, { n: data.row.filter((p) => p.containerId !== null).length, of: data.row.length }) }}</span>
        </div>
        <TrackDrawing
          :train="current"
          :row="data.row"
          :rail="rail"
          :waits-on="data.waitsOn"
        />
      </section>
    </template>

    <div class="rest">
      <div
        v-if="current"
        class="columns half"
      >
        <section class="card">
          <h3>{{ t('info.train.liftsOf', { n: count(current.boxes.length) }) }}</h3>
          <LiftsChart
            :train="current"
            :rail="rail"
            :now-s="data.nowS"
          />
        </section>
        <section
          class="card"
          data-testid="tt-info-train-places"
        >
          <h3>{{ t('info.train.where') }}</h3>
          <div
            v-for="way in (['in', 'out'] as const)"
            :key="way"
            class="places"
          >
            <span>{{ t(`info.train.way.${way}`, { n: count(boxesOfWay(current, way).length) }) }}</span>
            <div
              v-for="p in places(current, way)"
              :key="p.id"
              class="place"
            >
              <strong>{{ p.n }}</strong>{{ t(p.id === 'beside' ? `info.train.place.beside.${data.waitsOn}` : `info.train.place.${p.id}`) }}
            </div>
          </div>
          <table>
            <tbody>
              <tr>
                <td>{{ t('info.train.buried') }}</td>
                <td>{{ buried(current).boxes === 0 ? t('info.train.nothing') : t('info.train.buriedOf', { n: tCount('info.train.boxes', buried(current).boxes, { n: buried(current).boxes }), over: buried(current).onTop }) }}</td>
              </tr>
              <tr>
                <td>{{ t('info.train.paceNow') }}</td><td>{{ paceSetter(current, data) }}</td>
              </tr>
              <tr>
                <td>{{ t('info.train.missed') }}</td><td>{{ count(current.missed) }}</td>
              </tr>
            </tbody>
          </table>
        </section>
      </div>

      <section class="card coming">
        <h3>{{ t('info.train.others') }}</h3>
        <div class="scroll">
          <table
            class="others"
            data-testid="tt-info-train-table"
          >
            <thead>
              <tr>
                <th
                  v-for="c in COLUMNS"
                  :key="c"
                  scope="col"
                >
                  {{ t(`info.train.col.${c}`) }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="x in others"
                :key="x.id"
                :data-id="x.id"
              >
                <td
                  v-for="(cell, i) in cells(x)"
                  :key="COLUMNS[i]"
                  :data-label="t(`info.train.col.${COLUMNS[i]}`)"
                >
                  <InfoLink
                    v-if="i === 0"
                    :to="{ page: 'train', id: x.id }"
                  >
                    {{ cell }}
                  </InfoLink>
                  <template v-else>
                    {{ cell }}
                  </template>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <div class="columns three">
        <section
          class="card"
          data-testid="tt-info-stackers"
        >
          <h3>{{ t(data.waitsOn === 'cassettes' ? 'info.train.gantries' : 'info.train.stackers') }}</h3>
          <table>
            <thead>
              <tr>
                <th scope="col">
                  {{ t(data.waitsOn === 'cassettes' ? 'info.train.col.gantry' : 'info.train.col.stacker') }}
                </th>
                <th scope="col">
                  {{ t('info.train.col.hour') }}
                </th>
                <th scope="col">
                  {{ t('info.train.col.start') }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="s in data.stackers"
                :key="s.id"
              >
                <td>{{ s.id }}</td><td>{{ count(s.liftsHour) }}</td><td>{{ count(s.lifts) }}</td>
              </tr>
            </tbody>
          </table>
          <p class="note below">
            {{ t(`info.train.carried.${data.waitsOn}`, { n: count(data.carriedHour) }) }}
            <InfoLink
              v-if="data.waitsOn === 'ground'"
              :to="{ panel: 'gate', view: 'overview' }"
            >
              {{ t('info.shc.forTrucksLink') }}
            </InfoLink>
          </p>
        </section>
        <section class="card">
          <h3>{{ t('info.train.hourly') }}</h3>
          <HourBars
            :values="data.hourly"
            :label="t('info.train.hourly')"
            state="train"
          />
        </section>
        <section
          class="card"
          data-testid="tt-info-by-land"
        >
          <h3>{{ t('info.train.byLand') }}</h3>
          <table>
            <thead>
              <tr>
                <th /><th scope="col">
                  {{ t('info.train.col.in') }}
                </th><th scope="col">
                  {{ t('info.train.col.out') }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="r in landRows"
                :key="r.id"
              >
                <td>{{ r.label }}</td><td>{{ count(r.in) }}</td><td>{{ count(r.out) }}</td>
              </tr>
              <tr>
                <td>{{ t('info.train.share') }}</td><td /><td>{{ share }}</td>
              </tr>
            </tbody>
          </table>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped src="./infoPage.css"></style>
<style scoped>
.scroll {
  overflow-x: auto;
}

.scroll :is(th, td) {
  white-space: nowrap;
}

.places {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.5rem;
  margin-bottom: 0.6rem;
  font-size: var(--tt-text-md);
}

.places > span {
  grid-column: 1 / -1;
  font-weight: 600;
}

.place {
  padding: 0.4rem 0.6rem;
  border-radius: var(--tt-radius-sm);
  background: var(--tt-surface-sunken);
  color: var(--tt-text-muted);
  font-size: var(--tt-text-sm);
}

.place strong {
  display: block;
  color: var(--tt-text);
  font-size: 1.15rem;
}

/* on a phone every train is a small card: its name, then a line for each fact */
@container info (max-width: 40rem) {
  .others thead {
    display: none;
  }

  .others :is(tbody, tr) {
    display: block;
  }

  .others tr + tr {
    margin-top: 0.7rem;
    padding-top: 0.5rem;
    border-top: 1px solid var(--tt-border);
  }

  .others td {
    display: flex;
    justify-content: space-between;
    padding: 0.15rem 0;
    border: 0;
  }

  .others td:first-child {
    font-weight: 600;
  }

  .others td:not(:first-child)::before {
    content: attr(data-label);
    color: var(--tt-text-muted);
  }
}

.rest {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.75rem;
}

/* on a wide page the list of trains stands beside the figures, not stretched below them */
@container info (min-width: 100rem) {
  .rest {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-template-rows: auto 1fr;
    align-items: start;
  }

  .coming {
    grid-column: 2;
    grid-row: 1 / span 2;
  }

  .rest > .columns {
    grid-column: 1;
  }
}

@container info (min-width: 56rem) {
  .half {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: stretch;
  }
}
</style>
