<script setup lang="ts">
/** What a yard crane that stands still costs, and whether sending boxes elsewhere helps (#664). */
import { computed, ref } from 'vue'
import QueueChart from './QueueChart.vue'
import { useStudyText } from '../../composables/useStudyText'
import { yardCraneNameOf } from '../../modules/yardCraneText'
import type { ArmId, OutageMeasure, OutageStudy } from '../../study/outage'
import { t } from '../../i18n/messages'

const props = defineProps<{ study: OutageStudy }>()
const { clock, span, signed, num } = useStudyText()
const ARMS: readonly ArmId[] = ['A', 'B', 'C']
const TIMES: readonly OutageMeasure[] = ['partnerBlockedS', 'truckP95S']

const valid = computed(() => props.study.problems.length === 0)
/** One block, or all of them. */
const block = ref('')
const blocks = computed(() => Object.keys(props.study.arms.A.blockQueues))
const lines = computed(() => Object.fromEntries(ARMS.map((a) => [a, block.value ? props.study.arms[a].blockQueues[block.value] : props.study.arms[a].queue])) as unknown as Record<ArmId, OutageStudy['arms']['A']['queue']>)

const rows = computed(() => props.study.rows.map((r) => {
  const time = TIMES.includes(r.measure)
  const plain = (v: number | null): string => (v === null ? '–' : time ? span(v) : num(v))
  const change = (v: number | null): string => (v === null ? '–' : time ? signed(v) : `${v > 0 ? '+' : ''}${num(v)}`)
  return {
    measure: r.measure,
    values: ARMS.map((a) => plain(r.values[a])),
    effect: change(r.effect),
    diversion: change(r.diversion),
    good: r.diversion === null || Math.round(r.diversion) === 0 ? null : r.diversion > 0 === (r.better === 'higher'),
  }
}))

/** The queue decides: it is what diverting is for. The other lines may say otherwise and stand below. */
const finding = computed(() => {
  const queue = props.study.rows.find((r) => r.measure === 'excessJobMinutes')!
  const d = queue.diversion
  const worse = rows.value.filter((r) => r.good === false).map((r) => t(`study.outage.measure.${r.measure}`))
  const first = d === null || Math.round(d) === 0 ? t('study.outage.same') : t(d < 0 ? 'study.outage.helps' : 'study.outage.hurts', { n: num(Math.abs(d)) })
  return worse.length > 0 && d !== null && d < 0 ? `${first} ${t('study.outage.butWorse', { list: worse.join(', ') })}` : first
})
function recovery(arm: ArmId): string {
  const r = props.study.arms[arm].recovery!
  return r.status === 'recovered' ? t('study.outage.recovery.recovered', { time: span(r.afterS) }) : t(`study.outage.recovery.${r.status}`)
}
const facts = computed(() => {
  const { B, C } = props.study.arms
  return t('study.outage.facts', { asc: yardCraneNameOf(props.study.input.ascId, props.study.input.scenario), asked: clock(props.study.input.point.t), stopped: B.stoppedAtS === null ? '–' : clock(B.stoppedAtS), back: B.repairedAtS === null ? '–' : clock(B.repairedAtS), end: clock(props.study.cutoffS), sent: num(C.diversions), nowhere: num(C.fallbacks), returned: num(C.returns) })
})
const partner = computed(() => {
  const p = props.study.arms.B.partner
  if (!p) return ''
  const at = { partner: yardCraneNameOf(p.id, props.study.input.scenario), n: num(p.mostBlocked) }
  return p.bays ? t('study.outage.partner', { ...at, ...p.bays }) : t('study.outage.partnerNone', at)
})
const visits = computed(() => t('study.outage.visits', Object.fromEntries(ARMS.map((a) => [a.toLowerCase(), num(props.study.arms[a].trucks.finished)]))))
</script>

<template>
  <section
    class="result"
    data-testid="tt-study-outage"
  >
    <p
      v-if="valid"
      class="conclusion"
      role="status"
      data-testid="tt-study-finding"
    >
      {{ finding }}
    </p>
    <div
      v-else
      class="error"
      role="alert"
      data-testid="tt-study-problems"
    >
      <p
        v-for="p in study.problems"
        :key="p"
      >
        {{ t(`study.outage.problem.${p}`) }}
      </p>
    </div>
    <p class="muted">
      {{ facts }} <span data-testid="tt-study-partner">{{ partner }}</span>
    </p>
    <label class="pick">
      <span>{{ t('study.outage.queueOf') }}</span>
      <select
        v-model="block"
        data-testid="tt-study-block"
      >
        <option value="">
          {{ t('study.outage.allBlocks') }}
        </option>
        <option
          v-for="b in blocks"
          :key="b"
          :value="b"
        >
          {{ b }}
        </option>
      </select>
    </label>
    <QueueChart
      :study="study"
      :lines="lines"
    />
    <div class="scroll">
      <table>
        <thead>
          <tr>
            <th>{{ t('study.outage.col.measure') }}</th>
            <th
              v-for="a in ARMS"
              :key="a"
            >
              {{ t(`study.outage.arm.${a}`) }}
            </th>
            <th>{{ t('study.outage.col.effect') }}</th>
            <th>{{ t('study.outage.col.diversion') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="r in rows"
            :key="r.measure"
            :data-testid="`tt-study-row-${r.measure}`"
          >
            <th>{{ t(`study.outage.measure.${r.measure}`) }}</th>
            <td
              v-for="(v, i) in r.values"
              :key="i"
            >
              {{ v }}
            </td>
            <td>{{ r.effect }}</td>
            <td>{{ r.diversion }}{{ r.good === null || !valid ? '' : ` ${t(r.good ? 'study.better' : 'study.worse')}` }}</td>
          </tr>
          <tr data-testid="tt-study-recovery">
            <th>{{ t('study.outage.recovery') }}</th>
            <td>–</td>
            <td>{{ recovery('B') }}</td>
            <td>{{ recovery('C') }}</td>
            <td />
            <td />
          </tr>
        </tbody>
      </table>
    </div>
    <p class="muted">
      {{ t('study.outage.recoveryNote', { jobs: study.thresholds.jobs, minutes: study.thresholds.holdS / 60 }) }} {{ visits }}
    </p>
  </section>
</template>

<style scoped src="../modals/runsDialog.css"></style>
<style scoped>
.pick {
  flex-direction: row;
  align-items: center;
  gap: 0.6rem;
}

.error p {
  margin: 0;
}
</style>
