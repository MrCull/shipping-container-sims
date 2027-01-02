<script setup lang="ts">
/** What other crane splits would have done for one ship, and for the others (#663). */
import { computed, ref } from 'vue'
import CraneLanes from './CraneLanes.vue'
import { vesselClass } from '../../scenario/vesselClasses'
import { vesselBayNumber } from '../../modules/locationNotation'
import { useStudyText } from '../../composables/useStudyText'
import type { CraneArm, CraneStudy, CraneVerdict, LaneSpan } from '../../study/cranes'
import { t, tCount } from '../../i18n/messages'
import type { ScenarioConfig } from '../../scenario/types'

const props = defineProps<{ study: CraneStudy; scenario: ScenarioConfig }>()
const { clock, span, signed, num, metres } = useStudyText()

const shipName = (id: string): string => props.scenario.vessels.find((v) => v.id === id)?.name ?? id
const bays = computed(() => vesselClass(props.scenario.vessels.find((v) => v.id === props.study.vesselId)!.sizeClass).bays)
const bayName = (bay: number): string => String(vesselBayNumber(bay, bays.value, null)).padStart(2, '0')

const atBay = (bay: number | null): string => (bay === null ? t('study.cranes.betweenBays') : t('study.cranes.atBay', { bay: bayName(bay) }))
const laneText = (crane: string, s: LaneSpan): string => t(`study.cranes.lane.${s.kind}`, { crane, bay: atBay(s.bay), from: clock(s.fromS), to: clock(s.toS), time: span(s.toS - s.fromS) })

function name(change: CraneArm['change']): string {
  if (change === 'control') return t('study.cranes.control')
  if (change.kind === 'fewer-cranes') return tCount('study.cranes.fewer', change.cranes, { n: change.cranes })
  const move = change.kind === 'transfer' ? change.transfer : change
  const at = { bay: bayName(move.bay), from: move.fromStsId, to: move.toStsId }
  return change.kind === 'transfer' ? t('study.cranes.during', { ...at, time: clock(change.atS) }) : t('study.cranes.shift', at)
}

const arms = computed(() => [{ arm: props.study.control, verdict: null, gainS: null, later: '' }, ...props.study.arms.map((arm) => ({
  arm,
  verdict: arm.comparison.verdict,
  gainS: arm.comparison.gainS,
  later: arm.comparison.departures.map((d) => t(d.laterS > 0 ? 'study.cranes.leavesLater' : 'study.cranes.leavesEarlier', { ship: shipName(d.vesselId), time: span(d.laterS) })).join(', '),
}))])

/** The best there is: an improvement, and of those the largest. */
const best = computed(() => props.study.arms.filter((a) => a.comparison.verdict === 'improvement').sort((a, b) => b.comparison.gainS! - a.comparison.gainS!)[0] ?? null)
/** With none better: the one that ends first. */
const judged = computed(() => props.study.arms.filter((a) => !['invalid', 'incomplete'].includes(a.comparison.verdict)))
const closest = computed(() => [...judged.value].sort((a, b) => b.comparison.gainS! - a.comparison.gainS!)[0] ?? null)
const finding = computed(() => {
  if (best.value) return t('study.cranes.better', { change: name(best.value.change), time: span(best.value.comparison.gainS!) })
  if (props.study.arms.length === 0) return t('study.cranes.nothing')
  if (judged.value.length === 0) return t('study.cranes.notJudged')
  if (judged.value.some((a) => a.comparison.gainS! > 0)) return t('study.cranes.tradeOff')
  const next = closest.value
  return next && next.comparison.gainS! < 0 ? t('study.cranes.planBest', { change: name(next.change), time: span(next.comparison.gainS!) }) : t('study.cranes.noneBetter')
})

// ── the pictures ──
const startS = computed(() => props.study.point.t)
const endS = computed(() => Math.max(startS.value + 1, ...arms.value.flatMap(({ arm }) => [arm.finishS ?? 0, ...arm.cranes.flatMap((c) => c.spans.map((s) => s.toS))])))
const share = (s: number): string => `${((s - startS.value) / (endS.value - startS.value)) * 100}%`
/** Only a verdict colours a bar: a gain that costs another ship, or proves nothing, is no win. */
const signOf = (verdict: CraneVerdict | null, gainS: number | null): number => (verdict === 'improvement' ? 1 : verdict === 'no-gain' || (verdict === 'trade-off' && gainS! < 0) ? -1 : 0)
const outcome = (verdict: CraneVerdict, gainS: number | null): string => (verdict === 'invalid' || verdict === 'incomplete' ? t(`study.verdict.${verdict}`) : gainText(gainS))
const gainText = (gainS: number | null): string => (gainS === null ? t('study.cranes.noTime') : gainS === 0 ? t('study.cranes.sameTime') : t(gainS > 0 ? 'study.cranes.earlier' : 'study.cranes.later', { time: span(gainS) }))
/** The plan shown beside the run as it is: the one that was clicked, else the best or the closest. */
const pickedId = ref<string | null>(null)
const picked = computed(() => props.study.arms.find((a) => a.id === pickedId.value) ?? best.value ?? closest.value ?? props.study.arms[0] ?? null)
const movedBays = computed(() => {
  const change = picked.value?.change
  if (!change || change === 'control' || change.kind === 'fewer-cranes') return []
  return [change.kind === 'transfer' ? change.transfer.bay : change.bay]
})
const ships = computed(() => {
  const left = new Map(picked.value?.calls.map((c) => [c.vesselId, c.departedAtS]))
  const all = props.study.control.calls.map((c) => {
    const other = left.get(c.vesselId) ?? null
    return { id: c.vesselId, name: shipName(c.vesselId), laterS: c.departedAtS === null || other === null ? null : other - c.departedAtS }
  })
  const most = Math.max(600, ...all.map((s) => Math.abs(s.laterS ?? 0)))
  return all.map(({ laterS, ...s }) => {
    const width = `${(Math.abs(laterS ?? 0) / most) * 50}%`
    return { ...s, width, left: (laterS ?? 0) < 0 ? `calc(50% - ${width})` : '50%', gainS: laterS === null ? null : -laterS }
  })
})
/** The lanes in words: a picture's own notes reach neither touch nor a screen reader. */
const perCrane = computed(() => (picked.value ? [props.study.control, picked.value] : [props.study.control]).flatMap((arm) => arm.cranes.flatMap((c) => [...c.spans].sort((a, b) => a.fromS - b.fromS).map((s, i) => ({ id: `${arm.id} ${c.stsId} ${i}`, text: `${name(arm.change)}: ${laneText(c.stsId, s)}` })))))
const trucks = computed(() => picked.value?.trucks ?? null)

const count = (status: string): number => props.study.screened.filter((s) => s.status === status).length
const screened = computed(() => t('study.cranes.screened', { all: props.study.screened.length, run: count('replayed'), left: count('not-replayed'), rejected: count('rejected'), other: count('duplicate') + count('no-estimate') }))
const waits = computed(() => arms.value.flatMap(({ arm }) => {
  const w = arm.worstWait
  if (!w) return []
  return [{ id: arm.id, text: t('study.cranes.wait', { change: name(arm.change), waiting: w.waiting, at: atBay(w.bayWaiting), blockedBy: w.blockedBy, other: atBay(w.bayBlocking), time: span(w.toS - w.fromS), from: clock(w.fromS) }) }]
}))
</script>

<template>
  <section
    class="result"
    data-testid="tt-study-cranes"
  >
    <p
      class="conclusion"
      role="status"
      data-testid="tt-study-finding"
    >
      {{ finding }}
    </p>
    <div>
      <h3>{{ t('study.cranes.chart.finish') }}</h3>
      <div
        class="bars"
        role="group"
        :aria-label="t('study.cranes.chart.finish')"
      >
        <component
          :is="verdict ? 'button' : 'div'"
          v-for="{ arm, verdict, gainS } in arms"
          :key="arm.id"
          class="bar"
          :type="verdict ? 'button' : undefined"
          :aria-pressed="verdict ? picked?.id === arm.id : undefined"
          :data-sign="signOf(verdict, gainS)"
          data-testid="tt-study-bar"
          @click="verdict && (pickedId = arm.id)"
        >
          <span class="name">{{ name(arm.change) }}</span>
          <span class="track">
            <i
              :class="{ open: arm.finishS === null }"
              :style="{ width: share(arm.finishS ?? endS) }"
            />
            <span
              v-if="study.control.finishS !== null"
              class="line"
              :style="{ left: share(study.control.finishS) }"
            />
          </span>
          <span class="when">{{ arm.finishS === null ? t('study.cranes.unfinished', { n: num(arm.outstanding) }) : clock(arm.finishS) }}<b v-if="verdict">{{ outcome(verdict, gainS) }}</b></span>
        </component>
      </div>
      <p class="muted">
        {{ t(study.arms.length > 1 ? 'study.cranes.chart.pick' : 'study.cranes.chart.line') }}
      </p>
    </div>
    <div class="lanes">
      <h3>{{ t('study.cranes.chart.lanes') }}</h3>
      <p class="muted key">
        <span><i class="work" />{{ t('study.cranes.key.work') }}</span>
        <span><i class="wait" />{{ t('study.cranes.key.wait') }}</span>
        <span v-if="movedBays.length"><i class="moved" />{{ t('study.cranes.key.moved') }}</span>
        <span><i class="line" />{{ t('study.cranes.key.line') }}</span>
      </p>
      <CraneLanes
        v-for="arm in picked ? [study.control, picked] : [study.control]"
        :key="arm.id"
        :arm="arm"
        :title="name(arm.change)"
        :from-s="startS"
        :to-s="endS"
        :mark-s="study.control.finishS"
        :moved-bays="movedBays"
        :bay-name="bayName"
        :lane-text="laneText"
      />
    </div>
    <div
      v-if="picked"
      data-testid="tt-study-ships"
    >
      <h3>{{ t('study.cranes.chart.ships', { change: name(picked.change) }) }}</h3>
      <div
        v-for="s in ships"
        :key="s.id"
        class="bar ship"
        :data-sign="Math.sign(s.gainS ?? 0)"
      >
        <span class="name">{{ s.name }}</span>
        <span class="track"><i :style="{ width: s.width, left: s.left }" /><span
          class="line"
          style="left: 50%"
        /></span>
        <span class="when">{{ gainText(s.gainS) }}</span>
      </div>
    </div>
    <p class="muted">
      {{ t('study.cranes.oneRun') }}
      <template v-if="trucks && trucks.came > 0">
        {{ t('study.cranes.trucks', { n: num(trucks.came), other: num(trucks.otherBox + trucks.otherErrand) }) }}
      </template>
    </p>
    <details>
      <summary>{{ t('study.cranes.figures') }}</summary>
      <div class="scroll">
        <table>
          <thead>
            <tr>
              <th>{{ t('study.cranes.col.plan') }}</th>
              <th>{{ t('study.cranes.col.estimate') }}</th>
              <th>{{ t('study.cranes.col.finish') }}</th>
              <th>{{ t('study.cranes.col.gain') }}</th>
              <th>{{ t('study.cranes.col.wait') }}</th>
              <th>{{ t('study.cranes.col.gantry') }}</th>
              <th>{{ t('study.cranes.col.moved') }}</th>
              <th>{{ t('study.cranes.col.last') }}</th>
              <th class="note">
                {{ t('study.cranes.col.verdict') }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="{ arm, verdict, gainS, later } in arms"
              :key="arm.id"
              :data-verdict="verdict"
              data-testid="tt-study-arm"
            >
              <th>{{ name(arm.change) }}</th>
              <td>{{ arm.estimate ? clock(arm.estimate.finishS) : '–' }}</td>
              <td>{{ arm.finishS === null ? t('study.cranes.unfinished', { n: num(arm.outstanding) }) : clock(arm.finishS) }}</td>
              <td>{{ gainS === null ? '–' : signed(gainS) }}</td>
              <td>{{ span(arm.railWaitS) }}</td>
              <td>{{ metres(arm.gantryM) }}</td>
              <td>{{ verdict ? t('study.cranes.moved', { bays: arm.baysMoved, packages: arm.packagesMoved }) : '–' }}</td>
              <td>{{ arm.lastDepartureS === null ? '–' : clock(arm.lastDepartureS) }}</td>
              <td class="note">
                <template v-if="verdict">
                  <b>{{ t(`study.verdict.${verdict}`) }}</b> {{ later }}
                </template>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="muted">
        {{ t('study.cranes.gainNote') }} {{ t(`study.cranes.basis.${study.basis}`) }}
      </p>
      <ul
        v-if="waits.length"
        class="muted"
      >
        <li
          v-for="w in waits"
          :key="w.id"
        >
          {{ w.text }}
        </li>
      </ul>
      <p class="muted">
        {{ screened }}
      </p>
      <ul
        v-if="count('rejected')"
        class="muted"
      >
        <li
          v-for="s in study.screened.filter((x) => x.status === 'rejected')"
          :key="s.id"
        >
          {{ name(s.change) }}: <span lang="en">{{ s.reason }}</span>
        </li>
      </ul>
      <p
        v-if="study.transfer && study.transfer.status !== 'transferred'"
        class="muted"
        data-testid="tt-study-transfer"
      >
        {{ tCount('study.cranes.noTransfer', study.transfer.moments, { n: num(study.transfer.moments) }) }}
      </p>
    </details>
    <details>
      <summary>{{ t('study.cranes.perCrane') }}</summary>
      <ul
        class="muted"
        data-testid="tt-study-per-crane"
      >
        <li
          v-for="l in perCrane"
          :key="l.id"
        >
          {{ l.text }}
        </li>
      </ul>
    </details>
  </section>
</template>

<style scoped src="../modals/runsDialog.css"></style>
<style scoped src="./study.css"></style>
<style scoped>
details[open] > * + * {
  margin-top: 0.6rem;
}

.bar {
  display: grid;
  grid-template-columns: 13rem minmax(0, 1fr) 15rem;
  gap: 0.8rem;
  align-items: center;
  width: 100%;
  padding: 0.3rem 0.5rem;
  font-size: var(--tt-text-sm);
  color: var(--tt-text);
  text-align: left;
  background: none;
  border: 1px solid transparent;
  border-radius: var(--tt-radius-sm);
}

button.bar:hover {
  background: var(--tt-control-hover);
}

button.bar[aria-pressed='true'] {
  background: var(--tt-surface-sunken);
  border-color: var(--tt-accent);
}

.track {
  position: relative;
  height: 0.9rem;
}

.track i {
  position: absolute;
  inset: 0 auto 0 0;
  background: var(--tt-data-done);
  border-radius: 0 4px 4px 0;
}

.bar[data-sign='1'] .track i {
  background: var(--tt-data-active);
}

.bar[data-sign='-1'] .track i {
  background: var(--tt-data-discharge);
}

.track i.open {
  background: repeating-linear-gradient(90deg, var(--tt-data-done) 0 4px, transparent 4px 8px);
}

.ship .track i {
  border-radius: 4px;
}

.track .line {
  position: absolute;
  inset: -0.35rem auto -0.35rem 0;
  border-left: 2px dashed var(--tt-text);
}

.ship .track .line {
  border-left: 1px solid var(--tt-border-strong);
}

.when {
  font-variant-numeric: tabular-nums;
}

.when b {
  margin-left: 0.5rem;
  font-weight: 650;
}

.lanes {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.lanes > :deep(figure) {
  overflow-x: auto;
}

.lanes h3 {
  margin: 0;
}

.key {
  display: flex;
  flex-wrap: wrap;
  gap: 0.2rem 1rem;
}

.key i {
  display: inline-block;
  width: 1.3rem;
  height: 0.75rem;
  margin-right: 0.35rem;
  vertical-align: -1px;
}

.key .work {
  background: linear-gradient(90deg, var(--tt-data-0) 50%, var(--tt-data-1) 50%);
  opacity: 0.6;
}

.key .wait {
  background: repeating-linear-gradient(45deg, var(--tt-danger) 0 2px, var(--tt-surface) 2px 5px);
  border: 1px solid var(--tt-danger);
}

.key .moved {
  border: 2px solid var(--tt-text);
}

.key .line {
  width: 2px;
  background: repeating-linear-gradient(var(--tt-text) 0 3px, transparent 3px 5px);
}

@media (max-width: 640px) {
  .bar {
    grid-template-columns: minmax(0, 1fr) auto;
  }

  .track {
    grid-row: 2;
    grid-column: 1 / -1;
  }
}
</style>
