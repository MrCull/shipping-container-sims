<script setup lang="ts">
/** One yard block: its two cranes on either side of its boxes, what has to be dug out next, and how long quay cranes waited for it. */
import { computed } from 'vue'
import BlockBoxes from './BlockBoxes.vue'
import BlockCrane from './BlockCrane.vue'
import BlockStrip from './BlockStrip.vue'
import FillStrategy from './FillStrategy.vue'
import HourBars from './HourBars.vue'
import InfoLink from './InfoLink.vue'
import { aroundLink, inPeriod, minutes, periodText } from '../../modules/infoText'
import { averageBlock, ownKind, type DigBox, type YardData } from '../../modules/yardBlocks'
import { waitingJobText, yardCraneName } from '../../modules/yardCraneText'
import { blockReason } from '../../modules/yardText'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const SHOWN_JOBS = 6

const props = defineProps<{ data: YardData; id: string }>()
const store = useTwinStore()

const block = computed(() => props.data.blocks.find((b) => b.id === props.id)!)
const cranes = computed(() => props.data.cranes.cranes.filter((c) => c.blockId === props.id))
const waitingJobs = computed(() => props.data.cranes.blocks.find((b) => b.id === props.id)?.waiting ?? [])
const working = computed(() => cranes.value.filter((c) => c.now.task !== null && c.now.task !== 'clear'))
const period = computed(() => periodText(props.data.periodS))
const count = (n: number): string => store.fmt.number(n, 0)
const percent = (share: number): string => t('info.yard.percent', { n: count(100 * share) })

const reason = computed(() => blockReason(block.value, cranes.value))

const average = computed(() => ({
  fill: averageBlock(props.data, (b) => b.fill),
  toDig: averageBlock(props.data, (b) => b.toDig),
  waitS: averageBlock(props.data, (b) => b.waitS),
}))
const allTrucks = computed(() => {
  const n = props.data.blocks.reduce((sum, b) => sum + b.trucks, 0)
  return n > 0 ? props.data.blocks.reduce((sum, b) => sum + b.truckS, 0) / n : 0
})

const shipName = (id: string): string => store.config?.vessels.find((v) => v.id === id)?.name ?? id
function digFor(d: DigBox): string {
  const text = d.stsId ? t('info.yard.nextForCrane', { ship: shipName(d.vesselId), crane: d.stsId }) : t('info.yard.nextFor', { ship: shipName(d.vesselId) })
  return d.called ? t('info.yard.nextCalled', { text }) : text
}

const waitMinutes = computed(() => block.value.hourlyWaitS.map((s) => Math.round(s / 60)))
const waitTitle = aroundLink('info.asc.waiting')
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
      :current="id"
    />
    <div class="card status">
      <p
        class="lead"
        data-testid="tt-info-lead"
      >
        {{ reason }} {{ t('info.yard.waited', { time: minutes(block.waitS), period: inPeriod(data.periodS) }) }}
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
        v-if="block.truckBays.length > 0"
        class="card"
      >
        <span class="label">{{ t('info.yard.label.truck') }}</span>
        <strong>{{ block.trucks > 0 ? minutes(block.truckS / block.trucks) : '–' }}</strong>
        <p class="note">
          {{ block.trucks > 0 ? t('info.yard.fact.truck', { n: count(block.trucks), period, value: minutes(allTrucks) }) : t('info.yard.fact.noTrucks', { period }) }}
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
        <template v-if="c.end !== 'wstp' && block.truckBays.length > 0">
          <h3 class="second">
            {{ t('info.yard.truckBays') }}
          </h3>
          <ul
            class="places"
            data-testid="tt-info-truck-bays"
          >
            <li
              v-for="(s, i) in block.truckBays"
              :key="i"
              :class="{ taken: s && s.atS !== null }"
              :title="s ? (s.atS === null ? t('info.yard.truckComing', { id: s.truckId }) : t('info.yard.truckAt', { id: s.truckId, time: minutes(data.nowS - s.atS) })) : undefined"
            >
              {{ s === null ? t('info.yard.free') : s.atS === null ? t('info.yard.truckDue') : minutes(data.nowS - s.atS) }}
            </li>
          </ul>
        </template>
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
            <b>{{ d.id }}</b> {{ t('info.yard.inWay', { n: d.inWay }) }}
            <p class="note">
              {{ digFor(d) }}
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
        <h3>{{ t('info.yard.jobs') }}</h3>
        <ul
          v-if="working.length > 0"
          class="list"
          data-testid="tt-info-jobs"
        >
          <li
            v-for="c in working"
            :key="c.id"
          >
            <b>{{ c.now.boxId }}</b>
            <p class="note">
              <InfoLink :to="{ page: 'machine', id: c.id }">
                {{ yardCraneName(c) }}
              </InfoLink>: {{ t(`info.yard.jobNow.${c.now.task as Exclude<typeof c.now.task, null | 'clear'>}`, { truck: c.now.truckId ?? '' }) }}
            </p>
          </li>
        </ul>
        <p v-else>
          {{ t('info.none') }}
        </p>
        <h3 class="second">
          {{ waitTitle[0] }}{{ t('info.block', { id }) }}{{ waitTitle[1] }}
        </h3>
        <ul
          v-if="waitingJobs.length > 0"
          class="list"
          data-testid="tt-info-waiting"
        >
          <li
            v-for="j in waitingJobs.slice(0, SHOWN_JOBS)"
            :key="j.boxId"
            class="job"
          >
            <b>{{ j.boxId }}</b><span>{{ minutes(data.nowS - j.sinceS) }}</span><span class="note">{{ waitingJobText(j) }}</span>
          </li>
        </ul>
        <p v-else>
          {{ t('info.none') }}
        </p>
        <p
          v-if="waitingJobs.length > SHOWN_JOBS"
          class="note"
        >
          {{ t('info.asc.more', { n: waitingJobs.length - SHOWN_JOBS }) }}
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
        <h3 class="second">
          {{ t('info.asc.lifts') }}
        </h3>
        <HourBars
          :values="block.hourlyDigs"
          :label="t('info.asc.lifts')"
          state="dig"
        />
      </section>
    </div>

    <FillStrategy :kinds="kinds" />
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
  grid-template-columns: repeat(5, minmax(0, 1fr));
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
