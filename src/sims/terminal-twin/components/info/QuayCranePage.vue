<script setup lang="ts">
/** One quay crane: what it is doing now, how it compares with the others, and why it stood still. */
import { computed } from 'vue'
import BoxPlace from './BoxPlace.vue'
import HourBars from './HourBars.vue'
import InfoLink from './InfoLink.vue'
import MachineChips from './MachineChips.vue'
import StateBar from './StateBar.vue'
import StateStrip from './StateStrip.vue'
import WaitBlocks from './WaitBlocks.vue'
import { aroundLink, minutes, periodText } from '../../modules/infoText'
import { vesselBayNumber } from '../../modules/locationNotation'
import type { BayViewMode } from '../../modules/bayView'
import { averageCrane, workRate, type QuayCranesData } from '../../modules/quayCranes'
import { activityLabel, craneStates, doingKey, stateNow } from '../../modules/quayCraneText'
import { VESSEL_CLASSES } from '../../scenario/vesselClasses'
import { useInfoStore } from '../../store/infoStore'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const props = defineProps<{ data: QuayCranesData; id: string }>()
const store = useTwinStore()
const info = useInfoStore()

const crane = computed(() => props.data.cranes.find((c) => c.id === props.id)!)
const vessel = computed(() => store.config?.vessels.find((v) => v.id === crane.value.vesselId) ?? null)
const period = computed(() => periodText(props.data.periodS))
const average = computed(() => averageCrane(props.data))
const rate = computed(() => workRate([crane.value]))
const count = (n: number): string => store.fmt.number(n, 0)
const now = computed(() => stateNow(crane.value))
/** Under a figure: the period, and the average crane's figure to compare with. */
const note = (value: string | null): string => (value === null ? period.value : t('info.sts.fact.average', { period: period.value, value }))
const chips = computed(() => props.data.cranes.map((c) => ({ id: c.id, state: stateNow(c).id, stateLabel: stateNow(c).label })))

const sinceNow = computed(() => minutes(props.data.nowS - (crane.value.now?.sinceS ?? props.data.nowS)))
const doing = computed(() => t(doingKey(crane.value), { ship: vessel.value?.name ?? t('info.sts.aShip'), time: sinceNow.value }))
/** While it waits for a box: the words around where that box is. */
const waitingFor = computed(() => (crane.value.now?.activity === 'box' && crane.value.next[0] ? aroundLink('info.sts.doing.box', { time: sinceNow.value }) : null))
/** The shuttles on a job for it, less the one that sentence names already. */
const otherShuttles = computed(() => crane.value.shuttles.filter((s) => !waitingFor.value || crane.value.next[0]?.holderId !== s))

const bay = computed(() => {
  const w = crane.value.work
  return w && vessel.value ? String(vesselBayNumber(w.bay, VESSEL_CLASSES[vessel.value.sizeClass].bays, null)).padStart(2, '0') : null
})
function showBay(mode: BayViewMode): void {
  const { vesselId, work } = crane.value
  if (vesselId && work) void info.showBay(vesselId, work.bay, mode, work.kind === 'hatch' ? null : work.kind)
}

const strip = computed(() => crane.value.strip.map((s) => ({ state: s.activity, label: activityLabel(s.activity), fromS: s.fromS, toS: s.toS, waits: s.activity === 'box' || s.activity === 'other' })))
</script>

<template>
  <div
    class="stack"
    data-testid="tt-info-quay-crane"
    :data-id="id"
  >
    <MachineChips
      :machines="chips"
      :current="id"
      :label="t('info.sts.chips')"
    />
    <div class="card status">
      <p
        class="lead"
        data-testid="tt-info-lead"
      >
        <i
          class="dot"
          :class="`state-${now.id}`"
        />
        <span v-if="waitingFor">{{ waitingFor[0] }}<BoxPlace :box="crane.next[0]!" />{{ waitingFor[1] }}</span>
        <span v-else>{{ doing }}</span>
      </p>
      <div
        v-if="crane.work && bay"
        class="where"
      >
        <span><b>{{ t('info.sts.bay', { n: bay }) }}</b>, {{ t(`info.sts.work.${crane.work.kind}`, { where: t(`info.sts.section.${crane.work.section}`) }) }}</span>
        <button
          type="button"
          class="link"
          data-testid="tt-info-bay-view"
          @click="showBay('bays')"
        >
          {{ t('info.sts.bayView') }}
        </button>
        <button
          type="button"
          class="link"
          data-testid="tt-info-crane-plan"
          @click="showBay('crane-plan')"
        >
          {{ t('info.sts.cranePlan') }}
        </button>
      </div>
      <div
        v-if="otherShuttles.length > 0"
        class="where"
        data-testid="tt-info-shuttles-for"
      >
        <span>{{ t('info.sts.shuttles') }}</span>
        <InfoLink
          v-for="s in otherShuttles"
          :key="s"
          :to="{ page: 'machine', id: s }"
        >
          {{ s }}
        </InfoLink>
      </div>
    </div>

    <div class="facts">
      <div
        class="card"
        data-testid="tt-info-rate"
      >
        <span class="label">{{ t('info.sts.label.rate') }}</span>
        <strong>{{ rate === null ? '–' : count(rate) }}</strong>
        <p class="note">
          {{ note(average && count(average.perHour)) }}
        </p>
      </div>
      <div
        class="card"
        data-testid="tt-info-waited"
      >
        <span class="label">{{ t('info.sts.label.wait') }}</span>
        <strong :class="{ bad: average && crane.split.box > average.split.box }">{{ minutes(crane.split.box) }}</strong>
        <p class="note">
          {{ note(average && minutes(average.split.box)) }}
        </p>
      </div>
      <div
        class="card"
        data-testid="tt-info-idle"
      >
        <span class="label">{{ t('info.sts.label.idle') }}</span>
        <strong>{{ minutes(crane.split.idle) }}</strong>
        <p class="note">
          {{ note(average && minutes(average.split.idle)) }}
        </p>
      </div>
      <div
        v-if="vessel"
        class="card"
      >
        <span class="label">{{ t('info.sts.label.left') }}</span>
        <strong>{{ count(crane.left) }}</strong>
        <p class="note">
          {{ t('info.sts.fact.left', { ship: vessel.name }) }}
        </p>
      </div>
      <div class="card">
        <span class="label">{{ t('info.sts.label.total') }}</span>
        <strong>{{ count(crane.totalBoxes) }}</strong>
        <p class="note">
          {{ t('info.sts.fact.total', { n: count(crane.twinLifts) }) }}
        </p>
      </div>
    </div>

    <section
      v-if="data.periodS > 0"
      class="card"
    >
      <h3>{{ t('info.sts.did', { period }) }}</h3>
      <StateStrip
        :parts="strip"
        :now-s="data.nowS"
        :period-s="data.periodS"
      />
      <StateBar
        :states="craneStates(crane.split)"
        legend="shares"
        hide-bar
      />
      <template v-if="average">
        <p class="note compare">
          {{ t('info.sts.averageBar', { n: average.count }) }}
        </p>
        <StateBar
          :states="craneStates(average.split)"
          slim
        />
      </template>
    </section>

    <div class="columns three">
      <section class="card">
        <h3>{{ t('info.sts.next') }}</h3>
        <ul
          v-if="crane.next.length > 0"
          class="list next"
          data-testid="tt-info-next"
        >
          <li
            v-for="b in crane.next"
            :key="b.id"
          >
            <span class="box">{{ b.id }}</span><BoxPlace
              class="note"
              :box="b"
            />
          </li>
        </ul>
        <p
          v-else
          class="note"
        >
          {{ t('info.none') }}
        </p>
      </section>
      <section class="card">
        <h3>{{ t('info.sts.waitBlocks', { period }) }}</h3>
        <WaitBlocks :blocks="crane.waitBlocks" />
      </section>
      <section class="card">
        <h3>{{ t('info.eachHour') }}</h3>
        <HourBars
          :values="crane.hourly"
          :label="t('info.eachHour')"
        />
      </section>
    </div>
  </div>
</template>

<style scoped src="./infoPage.css"></style>
<style scoped>
.where {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem 1rem;
  font-size: var(--tt-text-md);
}

.next li {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 0.75rem;
}

.box {
  font-weight: 600;
}
</style>
