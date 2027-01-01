<script setup lang="ts">
/** One yard block: its two cranes on either side of its boxes, what has to be dug out next, and how long quay cranes waited for it. */
import { computed, ref } from 'vue'
import BlockBoxes from './BlockBoxes.vue'
import BlockCrane from './BlockCrane.vue'
import BlockStrip from './BlockStrip.vue'
import FillStrategy from './FillStrategy.vue'
import HourBars from './HourBars.vue'
import InfoLink from './InfoLink.vue'
import { isCassetteId, isRailTractorId } from '../../engine'
import { aroundLink, inPeriod, minutes, periodText } from '../../modules/infoText'
import { averageBlock, ownKind, type DigBox, type YardData } from '../../modules/yardBlocks'
import { waitingJobText } from '../../modules/yardCraneText'
import { worksJob, type WaitingJob, type YardCrane } from '../../modules/yardCranes'
import { blockReason, waitingReason } from '../../modules/yardText'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const SHOWN_JOBS = 6

const props = defineProps<{ data: YardData; id: string }>()
const store = useTwinStore()

const block = computed(() => props.data.blocks.find((b) => b.id === props.id)!)
const cranes = computed(() => props.data.cranes.cranes.filter((c) => c.blockId === props.id))
/** A crane plans its digging when it starts on the job; until then, what is in the way now says how much there will be. */
const waitingFor = (c: YardCrane): WaitingJob[] => (props.data.cranes.blocks.find((b) => b.id === props.id)?.waiting ?? []).filter((j) => worksJob(c.end, j)).map((j) => ({ ...j, toDig: j.toDig || (block.value.boxes.find((b) => b.id === j.boxId)?.inWay ?? 0) }))
const period = computed(() => periodText(props.data.periodS))
const count = (n: number): string => store.fmt.number(n, 0)
const percent = (share: number): string => t('info.yard.percent', { n: count(100 * share) })

const reason = computed(() => blockReason(block.value, cranes.value))
/** With quay cranes waiting for its boxes, the same sentence round their links. */
const waitingSts = computed(() => (block.value.waitingSts.length > 0 ? { ids: block.value.waitingSts, text: aroundLink(...waitingReason(block.value.waitingSts, '{link}')) } : null))

const average = computed(() => ({
  fill: averageBlock(props.data, (b) => b.fill),
  toDig: averageBlock(props.data, (b) => b.toDig),
  waitS: averageBlock(props.data, (b) => b.waitS),
}))
/** Trucks are served beside the gate (#577): this block hands their boxes over on ground places. */
const beside = computed(() => block.value.landPads.length > 0)
const allTrucks = computed(() => {
  const n = props.data.blocks.reduce((sum, b) => sum + b.trucks, 0)
  return n > 0 ? props.data.blocks.reduce((sum, b) => sum + b.truckS, 0) / n : 0
})

/** Who stands at a truck place, or is on the way to it: a truck, or a tractor (#600) or cassette (#602) of the rail terminal. */
function stallSays(s: { truckId: string; atS: number | null }): string {
  const own = isCassetteId(s.truckId) ? 'cassette' : isRailTractorId(s.truckId) ? 'tractor' : 'truck'
  if (s.atS === null) return t(`info.yard.coming.${own}`, { id: s.truckId })
  return t(`info.yard.at.${own}`, { id: s.truckId, time: minutes(props.data.nowS - s.atS) })
}

const shipName = (id: string): string => store.config?.vessels.find((v) => v.id === id)?.name ?? id
/** Which ship and quay crane a box is dug out for, in words round the link to that crane. */
function digFor(d: DigBox): [string, string] {
  const text = d.stsId ? t('info.yard.nextForCrane', { ship: shipName(d.vesselId), crane: '{link}' }) : t('info.yard.nextFor', { ship: shipName(d.vesselId) })
  const [before, after = ''] = (d.called ? t('info.yard.nextCalled', { text }) : text).split('{link}')
  return [before, after]
}

/** The box picked from "Next boxes to dig out": a new object for every click, so that a second click shows it again. */
const shown = ref<{ id: string } | null>(null)
function placeOf(id: string): string {
  const b = block.value.boxes.find((x) => x.id === id)
  return b ? t('info.yard.nextAt', { bay: b.bay, row: b.row }) : ''
}

const waitMinutes = computed(() => block.value.hourlyWaitS.map((s) => Math.round(s / 60)))
const kinds = computed(() => {
  const [own, all] = [ownKind([block.value]), ownKind(props.data.blocks)]
  return own !== null && all !== null ? t('info.yard.ownKind', { n: count(100 * own), of: count(100 * all) }) : null
})
</script>

<template>
  <div
    class="stack"
    data-testid="tt-info-block"
    :data-id="id"
  >
    <BlockStrip
      :blocks="data.blocks"
      :next-train-id="data.nextTrainId"
      :current="id"
    />
    <div class="card status">
      <p
        class="lead"
        data-testid="tt-info-lead"
      >
        <span>
          <template v-if="waitingSts">{{ waitingSts.text[0] }}<template
            v-for="(sts, i) in waitingSts.ids"
            :key="sts"
          >{{ i > 0 ? ', ' : '' }}<InfoLink :to="{ page: 'machine', id: sts }">{{ sts }}</InfoLink></template>{{ waitingSts.text[1] }}</template>
          <template v-else>{{ reason }}</template>
          {{ t('info.yard.waited', { time: minutes(block.waitS), period: inPeriod(data.periodS) }) }}
        </span>
      </p>
    </div>

    <div class="facts">
      <div
        class="card"
        data-testid="tt-info-full"
      >
        <span class="label">{{ t('info.yard.label.full') }}</span>
        <strong>{{ percent(block.fill) }}</strong>
        <p class="note">
          {{ t('info.yard.fact.full', { n: count(block.boxes.length), value: percent(average.fill) }) }}
        </p>
      </div>
      <div class="card">
        <span class="label">{{ t('info.yard.label.flow') }}</span>
        <strong>{{ t('info.yard.inOut', { in: count(block.inHour), out: count(block.outHour) }) }}</strong>
        <p class="note">
          {{ t('info.yard.fact.flow') }}
        </p>
      </div>
      <div
        class="card"
        data-testid="tt-info-to-dig"
      >
        <span class="label">{{ t('info.yard.label.dig') }}</span>
        <strong>{{ t('info.yard.ofWanted', { n: count(block.toDig), of: count(block.wanted) }) }}</strong>
        <p class="note">
          {{ t('info.yard.fact.dig', { value: count(average.toDig) }) }}
        </p>
      </div>
      <div
        class="card"
        data-testid="tt-info-block-wait"
      >
        <span class="label">{{ t('info.yard.label.waited') }}</span>
        <strong :class="{ bad: block.waitS >= 60 && block.waitS > 1.25 * average.waitS }">{{ minutes(block.waitS) }}</strong>
        <p class="note">
          {{ t('info.yard.fact.waited', { period, value: minutes(average.waitS) }) }}
        </p>
      </div>
      <div
        v-if="block.truckBays.length + block.landPads.length > 0"
        class="card"
        data-testid="tt-info-block-trucks"
      >
        <span class="label">{{ t(beside ? 'info.yard.label.boxReady' : 'info.yard.label.truck') }}</span>
        <strong>{{ block.trucks > 0 ? minutes(block.truckS / block.trucks) : '–' }}</strong>
        <p class="note">
          {{ block.trucks > 0 ? t(beside ? 'info.yard.fact.boxReady' : 'info.yard.fact.truck', { n: count(block.trucks), period, value: minutes(allTrucks) }) : t(beside ? 'info.yard.fact.noBoxReady' : 'info.yard.fact.noTrucks', { period }) }}
        </p>
      </div>
    </div>

    <div
      class="columns middle"
      :class="{ one: cranes.length === 1 }"
    >
      <BlockBoxes
        class="boxes"
        :block="block"
        :now-s="data.nowS"
        :next-train-id="data.nextTrainId"
        :show="shown"
      />
      <BlockCrane
        v-for="c in cranes"
        :key="c.id"
        :class="c.end === 'lstp' ? 'right' : 'left'"
        :crane="c"
        :data="data.cranes"
      >
        <template v-if="c.end !== 'lstp' && block.pads.length > 0">
          <h3 class="second">
            {{ t('info.yard.pads') }}
          </h3>
          <ul
            class="places"
            :style="{ '--per-row': block.padsPerRow }"
            data-testid="tt-info-pads"
          >
            <li
              v-for="(full, i) in block.pads"
              :key="i"
              :class="{ taken: full }"
            >
              {{ t(full ? 'info.yard.padBox' : 'info.yard.free') }}
            </li>
          </ul>
        </template>
        <template v-if="c.end !== 'wstp' && block.truckBays.length + block.landPads.length > 0">
          <h3 class="second">
            {{ t(beside ? 'info.yard.landPads' : 'info.yard.truckBays') }}
          </h3>
          <ul
            v-if="beside"
            class="places"
            data-testid="tt-info-land-pads"
          >
            <li
              v-for="(full, i) in block.landPads"
              :key="i"
              :class="{ taken: full }"
            >
              {{ t(full ? 'info.yard.padBox' : 'info.yard.free') }}
            </li>
          </ul>
          <ul
            v-else
            class="places"
            data-testid="tt-info-truck-bays"
          >
            <li
              v-for="(s, i) in block.truckBays"
              :key="i"
              :class="{ taken: s && s.atS !== null }"
              :title="s ? stallSays(s) : undefined"
            >
              {{ s === null ? t('info.yard.free') : s.atS === null ? t('info.yard.truckDue') : minutes(data.nowS - s.atS) }}
            </li>
          </ul>
          <p class="note below">
            <InfoLink
              :to="{ panel: 'gate', view: 'list', filter: { stage: 'all', group: { by: 'block', key: id }, text: '' } }"
              data-testid="tt-info-block-bookings"
            >
              {{ t('info.yard.bookings') }}
            </InfoLink>
          </p>
        </template>
        <h3 class="second">
          {{ t('info.yard.jobsWaiting') }}
        </h3>
        <ul
          v-if="waitingFor(c).length > 0"
          class="list"
          data-testid="tt-info-waiting"
        >
          <li
            v-for="j in waitingFor(c).slice(0, SHOWN_JOBS)"
            :key="j.boxId"
            class="job"
          >
            <b>{{ j.boxId }}</b><span>{{ minutes(data.nowS - j.sinceS) }}</span><span class="note">{{ waitingJobText(j) }}</span>
          </li>
        </ul>
        <p
          v-else
          class="note"
        >
          {{ t('info.none') }}
        </p>
        <p
          v-if="waitingFor(c).length > SHOWN_JOBS"
          class="note"
        >
          {{ t('info.asc.more', { n: waitingFor(c).length - SHOWN_JOBS }) }}
        </p>
      </BlockCrane>
    </div>

    <div class="columns three">
      <section class="card">
        <h3>{{ t('info.yard.next') }}</h3>
        <ul
          v-if="block.next.length > 0"
          class="list"
          data-testid="tt-info-next-digs"
        >
          <li
            v-for="d in block.next"
            :key="d.id"
          >
            <button
              type="button"
              class="link"
              data-testid="tt-info-next-dig"
              @click="shown = { id: d.id }"
            >
              {{ d.id }}
            </button> {{ t('info.yard.inWay', { n: d.inWay }) }}, {{ placeOf(d.id) }}
            <p class="note">
              {{ digFor(d)[0] }}<InfoLink
                v-if="d.stsId"
                :to="{ page: 'machine', id: d.stsId }"
              >
                {{ d.stsId }}
              </InfoLink>{{ digFor(d)[1] }}
            </p>
          </li>
        </ul>
        <p v-else>
          {{ t('info.none') }}
        </p>
        <p class="note below">
          {{ t('info.yard.nextNote') }}
        </p>
      </section>
      <section class="card">
        <h3>{{ t('info.yard.waitHourly') }}</h3>
        <HourBars
          :values="waitMinutes"
          :label="t('info.yard.waitHourly')"
          state="box"
        />
        <p class="note below">
          {{ t('info.yard.waitHelp') }}
        </p>
      </section>
      <section class="card">
        <h3>{{ t('info.asc.lifts') }}</h3>
        <HourBars
          :values="block.hourlyDigs"
          :label="t('info.asc.lifts')"
          state="dig"
        />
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
.job {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 0 0.75rem;
}

.second {
  margin-top: 1.25rem;
}

.places {
  display: grid;
  grid-template-columns: repeat(var(--per-row, 5), minmax(0, 1fr));
  gap: 0.3rem;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--tt-text-sm);
}

.places li {
  display: grid;
  min-height: 2.75rem;
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-sm);
  color: var(--tt-text-muted);
  text-align: center;
  place-items: center;
}

.places .taken {
  border-color: var(--tt-accent-line);
  background: var(--tt-accent-soft);
  color: var(--tt-text);
  font-weight: 600;
}

/* the block as it lies: the WSTP crane left, the LSTP crane right; the boxes come first when there is no room beside them */
@container info (min-width: 40rem) {
  .middle {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .middle .boxes {
    grid-column: 1 / -1;
  }
}

@container info (min-width: 68rem) {
  .middle {
    grid-template-columns: 17rem minmax(0, 1fr) 17rem;
    align-items: stretch;
  }

  .middle.one {
    grid-template-columns: 17rem minmax(0, 1fr);
  }

  .middle .boxes {
    grid-column: 2;
    grid-row: 1;
  }

  .middle .left {
    grid-column: 1;
    grid-row: 1;
  }

  .middle .right {
    grid-column: 3;
    grid-row: 1;
  }
}
</style>
