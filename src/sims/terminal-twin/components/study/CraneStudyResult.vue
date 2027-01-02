<script setup lang="ts">
/** What other crane splits would have done for one ship, and for the others (#663). */
import { computed } from 'vue'
import { vesselClass } from '../../scenario/vesselClasses'
import { vesselBayNumber } from '../../modules/locationNotation'
import { useStudyText } from '../../composables/useStudyText'
import type { CraneArm, CraneStudy, CraneVerdict } from '../../study/cranes'
import { t, tCount } from '../../i18n/messages'
import type { ScenarioConfig } from '../../scenario/types'

const props = defineProps<{ study: CraneStudy; scenario: ScenarioConfig }>()
const { clock, span, signed, num, metres } = useStudyText()

const shipName = (id: string): string => props.scenario.vessels.find((v) => v.id === id)?.name ?? id
const bays = computed(() => vesselClass(props.scenario.vessels.find((v) => v.id === props.study.vesselId)!.sizeClass).bays)
const bayName = (bay: number): string => String(vesselBayNumber(bay, bays.value, null)).padStart(2, '0')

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
const finding = computed(() => {
  if (best.value) return t('study.cranes.better', { change: name(best.value.change), time: span(best.value.comparison.gainS!) })
  if (props.study.arms.length === 0) return t('study.cranes.nothing')
  const has = (verdict: CraneVerdict): boolean => props.study.arms.some((a) => a.comparison.verdict === verdict)
  return t(has('trade-off') ? 'study.cranes.tradeOff' : has('other-trucks') ? 'study.cranes.otherTrucks' : 'study.cranes.noneBetter')
})

const count = (status: string): number => props.study.screened.filter((s) => s.status === status).length
const screened = computed(() => t('study.cranes.screened', { all: props.study.screened.length, run: count('replayed'), left: count('not-replayed'), rejected: count('rejected'), other: count('duplicate') + count('no-estimate') }))
const waits = computed(() => arms.value.flatMap(({ arm }) => {
  const w = arm.worstWait
  if (!w) return []
  const bay = (b: number | null): string => (b === null ? t('study.cranes.betweenBays') : t('study.cranes.atBay', { bay: bayName(b) }))
  return [{ id: arm.id, text: t('study.cranes.wait', { change: name(arm.change), waiting: w.waiting, at: bay(w.bayWaiting), blockedBy: w.blockedBy, other: bay(w.bayBlocking), time: span(w.toS - w.fromS), from: clock(w.fromS) }) }]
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
  </section>
</template>

<style scoped src="../modals/runsDialog.css"></style>
<style scoped src="./study.css"></style>
