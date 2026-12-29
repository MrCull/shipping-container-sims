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
  crane.value.strip.map((s) => ({ ...s, left: place(s.fromS), width: `${(100 * (s.toS - s.fromS)) / props.data.periodS}%`, named: s.activity === 'idle' && s.toS - s.fromS > props.data.periodS / 10, title: t('info.stripPart', { state: activityLabel(s.activity), time: minutes(s.toS - s.fromS) }) })),
)
const fullPeriod = computed(() => props.data.periodS >= 7200)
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
        ><span v-if="s.named">{{ activityLabel('idle') }}</span></i>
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
.where {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem 1rem;
  font-size: var(--tt-text-md);
}

.strip {
  position: relative;
  height: 2.5rem;
  overflow: hidden;
  border-radius: 6px;
  background: var(--tt-surface-sunken);
}

.strip i {
  position: absolute;
  bottom: 0;
  display: grid;
  height: 100%;
  background: var(--state);
  box-shadow: inset -1px 0 var(--tt-surface-raised);
  place-items: center;
}

/* standing still is lower than working, so waits also show without their colour */
.strip .state-box,
.strip .state-other {
  height: 45%;
}

.strip span {
  padding: 0.1rem 0.5rem;
  border-radius: 99px;
  background: var(--tt-surface-raised);
  color: var(--tt-text-muted);
  font-size: var(--tt-text-sm);
  font-style: normal;
}

.axis {
  display: flex;
  justify-content: space-between;
  margin-top: 0.3rem;
}

.compare {
  margin: 1rem 0 0.35rem;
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

@container info (min-width: 56rem) {
  .three {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    align-items: stretch;
  }
}
</style>
