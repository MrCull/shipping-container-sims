<script setup lang="ts">
/** The whole yard: which blocks keep quay cranes waiting, every stack from above, and how the yard cranes keep up. */
import { computed } from 'vue'
import BlockMap from './BlockMap.vue'
import BlockStrip from './BlockStrip.vue'
import BlockTable from './BlockTable.vue'
import FillStrategy from './FillStrategy.vue'
import HourBars from './HourBars.vue'
import InfoLink from './InfoLink.vue'
import StateBar from './StateBar.vue'
import { CARRIER_KINDS } from '../../modules/carrierKind'
import { trainName } from '../../modules/trainText'
import { inPeriod, minutes, periodText } from '../../modules/infoText'
import { BOX_KINDS, ownKind, sortBlocks, totalDigs, yardFill, type YardBlock, type YardData } from '../../modules/yardBlocks'
import { daysInYard } from '../../modules/yardBoxColours'
import { yardStates } from '../../modules/yardCraneText'
import { averageYardCrane, busyYardCranes, totalYardHourly } from '../../modules/yardCranes'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const LONG_DAYS = 7

const props = defineProps<{ data: YardData }>()
const store = useTwinStore()

const count = (n: number): string => store.fmt.number(n, 0)
const percent = (share: number): string => t('info.yard.percent', { n: count(100 * share) })
const period = computed(() => periodText(props.data.periodS))
const total = (of: (b: YardBlock) => number): number => props.data.blocks.reduce((n, b) => n + of(b), 0)

/** What the next train still takes from the stacks. */
const trainNeeds = computed((): string => {
  const id = props.data.nextTrainId
  const n = total((b) => b.forTrain)
  return id === null || n === 0 ? '' : t('info.yard.lead.train', { train: trainName(id, store.config!), n: count(n), dig: count(total((b) => b.trainToDig)) })
})
const lead = computed((): string => {
  const [a, b] = sortBlocks(props.data.blocks, 'waited').filter((x) => x.waitS >= 60)
  const when = inPeriod(props.data.periodS)
  const now = total((x) => x.waitingSts.length)
  return [
    a === undefined ? t('info.yard.lead.none', { period: when }) : b === undefined ? t('info.yard.lead.one', { a: a.id, period: when }) : t('info.yard.lead.two', { a: a.id, b: b.id, period: when }),
    trainNeeds.value,
    t(now === 0 ? 'info.yard.lead.nowNone' : now === 1 ? 'info.yard.lead.nowOne' : 'info.yard.lead.now', { n: now }),
  ].filter(Boolean).join(' ')
})

const working = computed(() => busyYardCranes(props.data.cranes.cranes).length)
const digs = computed(() => totalDigs(props.data.blocks))
/** Trucks are served beside the gate (#577): what counts at a block is how fast it gets their boxes out. */
const beside = computed(() => props.data.blocks.some((b) => b.landPads.length > 0))
const facts = computed(() => {
  const trucks = total((b) => b.trucks)
  return [
    { id: 'boxes', label: t('info.yard.label.boxes'), value: count(total((b) => b.boxes.length)), note: t('info.yard.fact.yardFull', { value: percent(yardFill(props.data.blocks)) }) },
    { id: 'flow', label: t('info.yard.label.flow'), value: t('info.yard.inOut', { in: count(total((b) => b.inHour)), out: count(total((b) => b.outHour)) }), note: t('info.yard.fact.flow') },
    { id: 'come', label: t('info.yard.label.toCome'), value: count(props.data.toCome), note: t('info.yard.fact.toCome') },
    { id: 'dig', label: t('info.yard.label.dig'), value: t('info.yard.ofWanted', { n: count(digs.value.toDig), of: count(digs.value.wanted) }), note: t('info.yard.fact.lifts', { n: count(total((b) => b.lifts)) }) },
    ...(props.data.nextTrainId === null ? [] : [{ id: 'train', label: t('info.yard.label.train'), value: t('info.yard.ofWanted', { n: count(total((b) => b.trainToDig)), of: count(total((b) => b.forTrain)) }), note: trainName(props.data.nextTrainId, store.config!) }]),
    { id: 'waited', label: t('info.yard.label.waited'), value: minutes(total((b) => b.waitS)), note: t('info.yard.fact.waitedAll', { period: period.value }) },
    { id: 'cranes', label: t('info.yard.label.cranes'), value: t('info.yard.ofWanted', { n: count(working.value), of: count(props.data.cranes.cranes.length) }), note: t('info.yard.fact.cranes') },
    { id: 'truck', label: t(beside.value ? 'info.yard.label.boxReady' : 'info.yard.label.truckShort'), value: trucks > 0 ? minutes(total((b) => b.truckS) / trucks) : '–', note: trucks > 0 ? t(beside.value ? 'info.yard.fact.boxReadyAll' : 'info.yard.fact.truckAll', { n: count(trucks), period: period.value }) : t(beside.value ? 'info.yard.fact.noBoxReady' : 'info.yard.fact.noTrucks', { period: period.value }) },
  ]
})

const averages = computed(() => (['wstp', 'lstp', null] as const).flatMap((end) => {
  const a = averageYardCrane(props.data.cranes, end)
  return a ? [{ end, title: t(`info.yard.averageOf.${end ?? 'only'}`, { n: a.count }), split: a.split }] : []
}))
const hourly = (of: (b: YardBlock) => readonly number[]): number[] => (props.data.blocks[0] ? of(props.data.blocks[0]).map((_, i) => total((b) => of(b)[i])) : [])
const waits = computed(() => hourly((b) => b.hourlyWaitS).map((s) => Math.round(s / 60)))

const all = computed(() => props.data.blocks.flatMap((b) => b.boxes))
const mix = computed(() => BOX_KINDS.map((k) => ({ id: k, label: t(`info.yard.kind.${k}`), n: all.value.filter((b) => b.kind === k).length })))
const leaves = computed(() => CARRIER_KINDS.filter((k) => k !== 'train' || props.data.nextTrainId !== null).map((k) => ({ id: k, label: t(`carrierKind.${k}`), n: all.value.filter((b) => b.leavesBy === k).length })))
const long = computed(() => all.value.filter((b) => daysInYard(b, props.data.nowS) > LONG_DAYS).length)

const kinds = computed(() => {
  const own = ownKind(props.data.blocks)
  const each = props.data.blocks.flatMap((b) => (ownKind([b]) === null ? [] : [{ id: b.id, own: ownKind([b])! }])).sort((a, b) => b.own - a.own)
  if (own === null || each.length < 2) return own === null ? null : t('info.yard.ownKindYard', { n: count(100 * own) })
  const [best, worst] = [each[0], each[each.length - 1]]
  return `${t('info.yard.ownKindYard', { n: count(100 * own) })} ${t('info.yard.ownKindBest', { best: best.id, n: count(100 * best.own), worst: worst.id, of: count(100 * worst.own) })}`
})
</script>

<template>
  <div
    class="stack"
    data-testid="tt-info-yard"
  >
    <div class="card">
      <p
        class="lead"
        data-testid="tt-info-lead"
      >
        {{ lead }}
      </p>
    </div>
    <div
      class="facts"
      :class="{ even: facts.length === 8 }"
    >
      <div
        v-for="f in facts"
        :key="f.id"
        class="card"
        :data-testid="`tt-info-fact-${f.id}`"
      >
        <span class="label">{{ f.label }}</span>
        <strong>{{ f.value }}</strong>
        <p class="note">
          {{ f.note }}
        </p>
      </div>
    </div>

    <BlockStrip
      :blocks="data.blocks"
      :current="null"
      :next-train-id="data.nextTrainId"
    />
    <BlockMap
      :blocks="data.blocks"
      :now-s="data.nowS"
      :next-train-id="data.nextTrainId"
    />

    <section class="card">
      <h3>{{ t('info.yard.worst') }}</h3>
      <BlockTable :data="data" />
      <p class="note below">
        {{ t('info.yard.rankNote', { period }) }}
      </p>
    </section>

    <div class="pairs">
      <section class="card">
        <div class="title">
          <h3>{{ t('info.yard.craneTime', { period }) }}</h3>
          <InfoLink :to="{ page: 'type', kind: 'asc' }">
            {{ t('info.asc.all') }}
          </InfoLink>
        </div>
        <template
          v-for="a in averages"
          :key="a.title"
        >
          <p class="note compare">
            {{ a.title }}
          </p>
          <StateBar
            :states="yardStates(a.split, a.end)"
            legend="shares"
          />
        </template>
      </section>
      <section class="card">
        <h3>{{ t('info.yard.waitHourly') }}</h3>
        <HourBars
          :values="waits"
          :label="t('info.yard.waitHourly')"
          state="box"
        />
        <p class="note below">
          {{ t('info.yard.waitHelp') }}
        </p>
      </section>
      <section class="card">
        <h3>{{ t('info.asc.liftsAll') }}</h3>
        <HourBars
          :values="totalYardHourly(data.cranes.cranes, 'hourlyDigs')"
          :label="t('info.asc.liftsAll')"
          state="dig"
        />
      </section>
      <section
        class="card"
        data-testid="tt-info-mix"
      >
        <h3>{{ t('info.yard.mix') }}</h3>
        <div class="mix">
          <i
            v-for="m in mix"
            :key="m.id"
            :class="`box-${m.id}`"
            :style="{ flexGrow: m.n }"
          />
        </div>
        <p class="note key">
          <span
            v-for="m in mix"
            :key="m.id"
          ><i
            class="swatch"
            :class="`box-${m.id}`"
          />{{ t('info.yard.mixPart', { kind: m.label, n: count(m.n) }) }}</span>
        </p>
        <p class="note compare">
          {{ t('info.yard.leaves') }}
        </p>
        <div class="mix">
          <i
            v-for="m in leaves"
            :key="m.id"
            :class="`box-by-${m.id}`"
            :style="{ flexGrow: m.n }"
          />
        </div>
        <p
          class="note key"
          data-testid="tt-info-leaves"
        >
          <span
            v-for="m in leaves"
            :key="m.id"
          ><i
            class="swatch"
            :class="`box-by-${m.id}`"
          />{{ t('info.yard.mixPart', { kind: m.label, n: count(m.n) }) }}</span>
        </p>
        <p class="note below">
          {{ t('info.yard.long', { n: count(long), days: LONG_DAYS }) }}
        </p>
      </section>
    </div>
    <FillStrategy
      :kinds="kinds"
      :digs="data.digs"
    />
  </div>
</template>

<style scoped src="./infoPage.css"></style>
<style scoped>
.key {
  display: flex;
  flex-wrap: wrap;
  gap: 0.2rem 0.9rem;
  margin: 0.4rem 0 0.75rem;
}

.pairs {
  display: grid;
  gap: 0.75rem;
}

@container info (min-width: 56rem) {
  .even {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }

  .pairs {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.mix {
  display: flex;
  gap: 1px;
  height: 1rem;
  margin-bottom: 0.5rem;
  overflow: hidden;
  border-radius: 5px;
}

.mix i {
  flex-basis: 0;
  background: var(--box);
}
</style>
