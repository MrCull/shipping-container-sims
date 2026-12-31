<script setup lang="ts">
/** The Dashboard's front page: the way of a box from ship to gate, one card a stage, then the ships and the last hours. */
import { computed, ref } from 'vue'
import HourBars from './HourBars.vue'
import OverviewShips from './OverviewShips.vue'
import OverviewStage from './OverviewStage.vue'
import WaitingCranes from './WaitingCranes.vue'
import type { InfoTarget, MachineKind } from '../../modules/infoPages'
import { workDone } from '../../modules/infoEquipment'
import { equipmentTypes, type EquipmentType } from '../../modules/infoEquipmentText'
import type { OverviewData } from '../../modules/infoOverview'
import { overviewLead } from '../../modules/infoOverviewText'
import { trainClock, trainName, trainShort } from '../../modules/trainText'
import { isHere, liftsDone } from '../../modules/trains'
import { runName } from '../../persistence/saves'
import { minutes, periodText } from '../../modules/infoText'
import { totalHourly, totalHourlyWait } from '../../modules/quayCranes'
import { busyYardCranes, totalYardHourly } from '../../modules/yardCranes'
import { useTwinStore } from '../../store/twinStore'
import { t, tCount } from '../../i18n/messages'

const props = defineProps<{ data: OverviewData }>()
const store = useTwinStore()
const count = (n: number): string => store.fmt.number(n, 0)

const equipment = computed(() => props.data.equipment)
const clock = (s: number): string => trainClock(store.fmt, store.choice.startDateTime, s, props.data.nowS)
const nameOf = (id: string): string => trainName(id, store.config!)
const lead = computed(() => {
  const { train } = props.data
  return [overviewLead(equipment.value, count), train && isHere(train.view) ? trainShort(train.view, nameOf(train.view.id)) : ''].filter(Boolean).join(' ')
})
const trainStage = computed((): Stage[] => {
  const { train } = props.data
  if (!train) return []
  const { view } = train
  const here = isHere(view)
  return [
    {
      id: 'trains',
      title: t('info.train.trains'),
      to: { page: 'trains' },
      main: here ? t('info.overview.onTrack') : t('info.overview.noneOnTrack'),
      note: here ? [t('info.overview.shipDone', { n: count(liftsDone(view)), of: count(view.boxes.length) }), t('info.overview.trainReady', { time: clock(view.expectedReadyS) })].join('. ') : t('info.overview.nextTrain', { time: clock(view.arriveS) }),
    },
  ]
})
/** Before the first hour has passed, "the last hour" is the time since the start. */
const lastHour = computed(() => t(props.data.nowS < 3600 ? 'info.sinceStart' : 'info.overview.lastHour'))

interface Stage {
  id: string
  title: string
  /** What it opens; without one it is plain. */
  to?: InfoTarget
  /** Leads to its list on this page instead. */
  jump?: boolean
  main: string
  note: string
  states?: EquipmentType['states']
}

const shipNote = computed(() => {
  const { ships, shipsToCome, shipsGone } = props.data
  const anchor = ships.filter((s) => s.at === 'anchor').length
  return [
    anchor > 0 ? t('info.overview.atAnchor', { n: count(anchor) }) : '',
    shipsToCome > 0 ? t('info.overview.toCome', { n: count(shipsToCome) }) : '',
    shipsGone > 0 ? t('info.overview.gone', { n: count(shipsGone) }) : '',
  ].filter(Boolean).join(', ')
})

/** What the ships' shuttles carried, and how many more only serve the trucks (#577). */
function shuttleNote(boxes: number): string {
  const carried = tCount('info.overview.carried', boxes, { n: count(boxes), when: lastHour.value })
  const forTrucks = store.config?.landside?.handover?.carriers ?? 0
  return forTrucks > 0 ? `${carried}. ${t(props.data.train ? 'info.overview.forTrucksTrains' : 'info.overview.forTrucks', { n: count(forTrucks) })}` : carried
}

const stages = computed((): Stage[] => {
  const { quay, shuttles, yard } = equipment.value
  const types = equipmentTypes(equipment.value)
  const done = workDone(equipment.value)
  const machines = (kind: MachineKind, main: string, note: string): Stage => ({ id: kind, title: t(`info.${kind}.name`), to: { page: 'type', kind }, main, note, states: types.find((x) => x.kind === kind)!.states })
  const total = (kind: MachineKind): number => done.find((w) => w.kind === kind)!.total
  const dug = yard ? (totalYardHourly(yard.cranes, 'hourlyDigs').slice(-1)[0] ?? 0) : 0
  const { gate, yard: blocks } = props.data
  return [
    { id: 'ships', title: t('info.overview.ships'), jump: props.data.ships.length > 0, main: t('info.overview.atQuay', { n: count(props.data.ships.filter((s) => s.at === 'quay').length) }), note: shipNote.value },
    ...(quay ? [machines('sts', t('info.overview.waiting', { n: count(quay.cranes.filter((c) => c.now?.activity === 'box').length), of: count(quay.cranes.length) }), tCount('info.overview.moved', total('sts'), { n: count(total('sts')), when: lastHour.value }))] : []),
    ...(shuttles ? [machines('shc', t('info.overview.busy', { n: count(shuttles.shuttles.filter((s) => s.now.activity !== 'idle').length), of: count(shuttles.shuttles.length) }), shuttleNote(total('shc')))] : []),
    ...(yard ? [machines('asc', t('info.overview.busy', { n: count(busyYardCranes(yard.cranes).length), of: count(yard.cranes.length) }), tCount('info.overview.dug', dug, { n: count(dug), when: lastHour.value }))] : []),
    ...(blocks ? [{ id: 'yard', title: t('info.overview.blocks'), to: { page: 'yard' }, main: t('info.overview.full', { n: count(100 * blocks.fill) }), note: t('info.overview.inWay', { n: count(blocks.toDig), of: count(blocks.wanted) }) } satisfies Stage] : []),
    ...(gate
      ? [{ id: 'gate', title: t('info.overview.gate'), to: { panel: 'gate', view: 'overview' }, main: t('info.overview.inside', { n: count(gate.inside) }), note: [t('info.overview.queue', { n: count(gate.queue) }), gate.visitS === null ? '' : t('info.overview.visit', { time: minutes(gate.visitS) })].filter(Boolean).join(' ') } satisfies Stage]
      : []),
    ...trainStage.value,
  ]
})

/** From the stage to the ships themselves, each a link to its bays. */
const shipsEl = ref<HTMLElement | null>(null)
function toShips(): void {
  shipsEl.value?.scrollIntoView({ block: 'center' })
  shipsEl.value?.querySelector('button')?.focus({ preventScroll: true })
}

const toMinutes = (s: number | null): number | null => (s === null ? null : Math.round(s / 60))
const hours = computed(() => {
  const { quay } = equipment.value
  return [
    ...(quay
      ? [
          { id: 'moved', title: t('info.overview.movedHourly'), values: totalHourly(quay.cranes), state: 'move', note: '' },
          { id: 'waited', title: t('info.overview.waitedHourly'), values: totalHourlyWait(quay.cranes).map(toMinutes), state: 'box', note: t('info.overview.waitedNote') },
        ]
      : []),
    ...(props.data.gate ? [{ id: 'trucks', title: t('info.overview.trucksHourly'), values: props.data.gate.hourlyOut, state: 'truck', note: '' }] : []),
  ]
})
</script>

<template>
  <div
    class="stack"
    data-testid="tt-info-overview"
  >
    <div class="card">
      <p data-testid="tt-info-scenario">
        {{ runName(store.choice.name, store.choice.edited) }}
      </p>
      <p
        class="lead"
        data-testid="tt-info-lead"
      >
        {{ lead }}
      </p>
    </div>
    <div
      class="chain"
      :style="{ '--stages': stages.length }"
    >
      <OverviewStage
        v-for="s in stages"
        :key="s.id"
        :data-testid="`tt-info-stage-${s.id}`"
        :title="s.title"
        :to="s.to"
        :jump="s.jump"
        :main="s.main"
        :note="s.note"
        :states="s.states"
        :period="periodText(data.periodS)"
        @jump="toShips"
      />
    </div>
    <div
      class="columns"
      :class="{ split: equipment.quay }"
    >
      <section
        ref="shipsEl"
        class="card"
      >
        <h3>{{ t(data.train ? 'info.overview.shipsTrainsHere' : 'info.overview.shipsHere') }}</h3>
        <OverviewShips
          :ships="data.ships"
          :train="data.train && isHere(data.train.view) ? data.train : null"
        />
      </section>
      <section
        v-if="equipment.quay"
        class="card"
      >
        <h3>{{ t('info.waiting.title') }}</h3>
        <WaitingCranes
          :quay="equipment.quay"
          :yard="equipment.yard"
        />
      </section>
    </div>
    <div class="columns three">
      <section
        v-for="h in hours"
        :key="h.id"
        class="card"
        :data-testid="`tt-info-hourly-${h.id}`"
      >
        <h3>{{ h.title }}</h3>
        <HourBars
          :values="h.values"
          :label="h.title"
          :state="h.state"
        />
        <p
          v-if="h.note"
          class="note below"
        >
          {{ h.note }}
        </p>
      </section>
    </div>
  </div>
</template>

<style scoped src="./infoPage.css"></style>
<style scoped>
.chain {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr));
  gap: 0.75rem;
}

@container info (min-width: 62rem) {
  .chain {
    grid-template-columns: repeat(var(--stages), minmax(0, 1fr));
    gap: 1.1rem;
  }

  .split {
    align-items: stretch;
  }
}
</style>
