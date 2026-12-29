<script setup lang="ts">
/** One quay crane: what it is doing now, how it compares with the others, and why it stood still. */
import { computed } from 'vue'
import BoxPlace from './BoxPlace.vue'
import HourBars from './HourBars.vue'
import MachineChips from './MachineChips.vue'
import StateBar from './StateBar.vue'
import WaitBlocks from './WaitBlocks.vue'
import { aroundLink, minutes, periodText } from '../../modules/infoText'
import { vesselBayNumber } from '../../modules/locationNotation'
import type { BayViewMode } from '../../modules/bayView'
import { averageCrane, perHour, type QuayCranesData } from '../../modules/quayCranes'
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
const count = (n: number): string => store.fmt.number(n, 0)
const chips = computed(() => props.data.cranes.map((c) => ({ id: c.id, state: stateNow(c).id, stateLabel: stateNow(c).label })))

const sinceNow = computed(() => minutes(props.data.nowS - (crane.value.now?.sinceS ?? props.data.nowS)))
const doing = computed(() => t(doingKey(crane.value), { ship: vessel.value?.name ?? t('info.sts.aShip'), time: sinceNow.value }))
/** While it waits for a box: the words around where that box is. */
const waitingFor = computed(() => (crane.value.now?.activity === 'box' && crane.value.next[0] ? aroundLink('info.sts.doing.box', { time: sinceNow.value }) : null))

const bay = computed(() => {
  const w = crane.value.work
  return w && vessel.value ? String(vesselBayNumber(w.bay, VESSEL_CLASSES[vessel.value.sizeClass].bays, null)).padStart(2, '0') : null
})
function showBay(mode: BayViewMode): void {
  const { vesselId, work } = crane.value
  if (vesselId && work) void info.showBay(vesselId, work.bay, mode, work.kind === 'hatch' ? null : work.kind)
}

const place = (s: number): string => `${(100 * (s - (props.data.nowS - props.data.periodS))) / props.data.periodS}%`
const strip = computed(() =>
  crane.value.strip.map((s) => ({ ...s, left: place(s.fromS), width: `${(100 * (s.toS - s.fromS)) / props.data.periodS}%`, title: t('info.stripPart', { state: activityLabel(s.activity), time: minutes(s.toS - s.fromS) }) })),
)
const fullPeriod = computed(() => props.data.periodS >= 7200)
</script>

<template>
  <div
    data-testid="tt-info-quay-crane"
    :data-id="id"
  >
    <MachineChips
      :machines="chips"
      :current="id"
      :label="t('info.sts.chips')"
    />
    <p
      class="lead"
      data-testid="tt-info-lead"
    >
      <template v-if="waitingFor">
        {{ waitingFor[0] }}<BoxPlace :box="crane.next[0]!" />{{ waitingFor[1] }}
      </template>
      <template v-else>
        {{ doing }}
      </template>
    </p>

    <div class="facts">
      <div data-testid="tt-info-rate">
        <strong>{{ t('info.sts.rate', { n: count(perHour(crane.periodBoxes, data.periodS)) }) }}</strong>
        <span>{{ t('info.sts.fact.rate', { period }) }} <template v-if="average">{{ t('info.average', { value: count(average.perHour) }) }}</template></span>
      </div>
      <div data-testid="tt-info-waited">
        <strong :class="{ bad: average && crane.split.box > average.split.box }">{{ minutes(crane.split.box) }}</strong>
        <span>{{ t('info.sts.fact.wait', { period }) }} <template v-if="average">{{ t('info.average', { value: minutes(average.split.box) }) }}</template></span>
      </div>
      <div v-if="vessel">
        <strong>{{ count(crane.left) }}</strong>
        <span>{{ t('info.sts.fact.left', { ship: vessel.name }) }}</span>
      </div>
      <div v-if="crane.work && bay">
        <strong>{{ t('info.sts.bay', { n: bay }) }}</strong>
        <p>
          {{ t(`info.sts.work.${crane.work.kind}`, { where: t(`info.sts.section.${crane.work.section}`) }) }}
          <span class="links">
            <button
              type="button"
              class="link"
              data-testid="tt-info-bay-view"
              @click="showBay('bays')"
            >{{ t('info.sts.bayView') }}</button>
            <button
              type="button"
              class="link"
              data-testid="tt-info-crane-plan"
              @click="showBay('crane-plan')"
            >{{ t('info.sts.cranePlan') }}</button>
          </span>
        </p>
      </div>
      <div>
        <strong>{{ count(crane.totalBoxes) }}</strong>
        <span>{{ t('info.sts.fact.total', { n: count(crane.twinLifts) }) }}</span>
      </div>
    </div>

    <section v-if="data.periodS > 0">
      <h3>{{ t('info.sts.did', { period }) }}</h3>
      <div
        class="strip"
        role="img"
        :aria-label="t('info.sts.stripLabel')"
        data-testid="tt-info-strip"
      >
        <i
          v-for="s in strip"
          :key="s.fromS"
          :class="`state-${s.activity}`"
          :style="{ left: s.left, width: s.width }"
          :title="s.title"
        />
      </div>
      <p class="axis note">
        <span>{{ fullPeriod ? t('info.hoursAgo', { n: 2 }) : t('info.start') }}</span>
        <span v-if="fullPeriod">{{ t('info.hoursAgo', { n: 1 }) }}</span>
        <span>{{ t('info.now') }}</span>
      </p>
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
      <section>
        <h3>{{ t('info.sts.next') }}</h3>
        <ul
          v-if="crane.next.length > 0"
          class="list"
          data-testid="tt-info-next"
        >
          <li
            v-for="b in crane.next"
            :key="b.id"
          >
            <b>{{ b.id }}</b><br><BoxPlace
              class="note"
              :box="b"
            />
          </li>
        </ul>
        <p v-else>
          {{ t('info.none') }}
        </p>
      </section>
      <section>
        <h3>{{ t('info.sts.waitBlocks', { period }) }}</h3>
        <WaitBlocks :blocks="crane.waitBlocks" />
      </section>
      <section>
        <h3>{{ t('info.sts.hourly') }}</h3>
        <HourBars
          :values="crane.hourly"
          :label="t('info.sts.hourly')"
        />
      </section>
    </div>
  </div>
</template>

<style scoped src="./infoPage.css"></style>
<style scoped>
.links {
  display: inline-flex;
  gap: 0.75rem;
}

.strip {
  position: relative;
  height: 2.75rem;
  overflow: hidden;
  border-radius: 5px;
  background: var(--tt-surface-sunken);
}

.strip i {
  position: absolute;
  top: 0;
  height: 100%;
  background: var(--state);
}

.axis {
  display: flex;
  justify-content: space-between;
  margin-top: 0.2rem;
}

.compare {
  margin: 0.9rem 0 0.25rem;
}

.three {
  margin-top: 1.4rem;
  padding-top: 1.1rem;
  border-top: 1px solid var(--tt-border);
}

@container info (min-width: 56rem) {
  .three {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
</style>
