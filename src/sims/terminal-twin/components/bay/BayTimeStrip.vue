<script setup lang="ts">
/**
 * This bay against its first plan (#512): how late it runs and where that time went, over two time lanes, the first plan
 * and what really happens, each job joined to where it slid to. Figures: `modules/bayTimes.ts`.
 */
import { computed } from 'vue'
import { SMALL_LOSS_S, type BayTimes, type JobBlock, type JobKind } from '../../modules/bayTimes'
import { hoursMinutes, slipText } from '../../modules/cranePlanText'
import { isLate, ON_TIME_S } from '../../modules/cranePlanView'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const props = defineProps<{ times: BayTimes; at: (s: number) => { day: string; time: string }; clock: (s: number) => string }>()
const store = useTwinStore()

const x = (s: number): number => (100 * (s - props.times.t0)) / (props.times.t1 - props.times.t0)
const span = ({ fromS, toS }: { fromS: number; toS: number }): Record<string, string> => ({ left: `${x(fromS)}%`, width: `${x(toS) - x(fromS)}%` })
/** How much of a block has happened, the rest being expected. */
const doneShare = (b: JobBlock): string => `${b.real.toS > b.real.fromS ? (100 * (b.doneToS - b.real.fromS)) / (b.real.toS - b.real.fromS) : 100}%`
/** The band that joins a job's first place (top) to its real one. */
const band = (b: JobBlock): string => `${x(b.plan.fromS)},0 ${x(b.plan.toS)},0 ${x(b.real.toS)},10 ${x(b.real.fromS)},10`

function jobName(b: { kind: JobKind; section: 'deck' | 'hold' | null }): string {
  return b.section === null ? t('bayViewer.times.hatch') : t(`bayViewer.times.${b.kind as 'discharge' | 'load'}.${b.section}`)
}
/** `s` after `beforeS` was named: the weekday only when it is another day. */
const clockAfter = (beforeS: number, s: number): string => (props.at(beforeS).day === props.at(s).day ? props.at(s).time : props.clock(s))
const range = (r: { fromS: number; toS: number }): string => t('cranePlan.range', { from: props.clock(r.fromS), to: clockAfter(r.fromS, r.toS) })
const blockTitle = (b: JobBlock): string => t('bayViewer.times.blockTip', { job: jobName(b), plan: range(b.plan), real: range(b.real) })

const late = computed(() => isLate(props.times.slipS))
const overrun = computed(() => props.times.slipS >= ON_TIME_S)

const due = computed(() => {
  const { done, dueS, endS } = props.times
  return t(done ? 'bayViewer.times.ended' : 'bayViewer.times.due', { due: props.clock(dueS), end: clockAfter(dueS, endS) })
})

const ticks = computed(() => props.times.ticks.map((s, i, all) => ({ s, text: i === 0 ? props.clock(s) : clockAfter(all[i - 1], s) })))

/** Where the time went: before the crane got here, then in the bay. Time won reads as gained, never as a negative. */
const reasons = computed(() => {
  const { stsId: sts, started, beforeS, inBayS, mostly } = props.times
  const before = Math.abs(beforeS) < SMALL_LOSS_S
    ? t(started ? 'bayViewer.times.before.onTime' : 'bayViewer.times.coming.onTime', { sts })
    : t(`bayViewer.times.${started ? 'before' : 'coming'}.${beforeS > 0 ? 'late' : 'early'}`, { sts, time: hoursMinutes(beforeS) })
  const time = hoursMinutes(inBayS)
  if (Math.abs(inBayS) < SMALL_LOSS_S) return started ? [before, t('bayViewer.times.inBay.none')] : [before]
  if (inBayS < 0) return [before, t('bayViewer.times.inBay.gained', { time })]
  return [before, mostly ? t('bayViewer.times.inBay.mostly', { time, job: t(`bayViewer.times.mostly.${mostly.kind}.${mostly.section ?? 'any'}` as 'bayViewer.times.mostly.hatch.any') }) : t('bayViewer.times.inBay.lost', { time })]
})

/** Waiting as shares of the crane's time in the bay; under half a percent is left out. */
const waits = computed(() => props.times.waits.filter((w) => w.share >= 0.005).map((w) => ({ ...w, pct: `${store.fmt.number(100 * w.share, 0)}%`, label: t(`cranePlan.waitShort.${w.kind}`) })))
</script>

<template>
  <section
    class="times"
    data-testid="tt-bay-times"
    :aria-label="t('bayViewer.times.title')"
  >
    <div class="head">
      <strong
        :class="{ late }"
        data-testid="tt-bay-times-slip"
      >{{ slipText(times.slipS, 'card') }}</strong>
      <span data-testid="tt-bay-times-due">{{ due }}</span>
    </div>

    <div class="lanes">
      <span class="lane-name">{{ t('bayViewer.times.plan') }}</span>
      <div class="lane">
        <span
          v-for="b in times.blocks"
          :key="b.id"
          class="block planned"
          :class="`kind-${b.kind}`"
          :style="span(b.plan)"
          :title="blockTitle(b)"
        ><span class="name">{{ jobName(b) }}</span></span>
        <span
          v-if="overrun"
          class="overrun"
          :class="{ late, expected: !times.done }"
          :style="span({ fromS: times.dueS, toS: times.endS })"
          :title="due"
          data-testid="tt-bay-times-overrun"
        />
      </div>
      <svg
        class="joins"
        viewBox="0 0 100 10"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <polygon
          v-for="b in times.blocks"
          :key="b.id"
          :points="band(b)"
        />
      </svg>
      <span class="lane-name real">{{ t(times.done ? 'bayViewer.times.really' : 'bayViewer.times.expected') }}</span>
      <div class="lane real">
        <span
          v-for="b in times.blocks"
          :key="b.id"
          class="block"
          :class="`kind-${b.kind}`"
          :style="{ ...span(b.real), '--done': doneShare(b) }"
          :title="blockTitle(b)"
          data-testid="tt-bay-times-block"
        ><span class="name">{{ jobName(b) }}</span></span>
        <span
          v-if="times.nowS !== null"
          class="now"
          :style="{ left: `${x(times.nowS)}%` }"
          :title="t('bayViewer.times.now', { time: clock(times.nowS) })"
        />
      </div>
      <div class="axis">
        <span
          v-for="k in ticks"
          :key="k.s"
          :style="{ left: `${x(k.s)}%` }"
        >{{ k.text }}</span>
      </div>
    </div>

    <p class="why">
      <span
        v-for="r in reasons"
        :key="r"
      >{{ r }}</span>
      <span
        v-if="times.started"
        class="waits"
        :title="t('bayViewer.times.waitingTip', { sts: times.stsId })"
        data-testid="tt-bay-times-waits"
      >
        <template v-if="waits.length > 0">
          {{ t('bayViewer.times.waiting', { sts: times.stsId }) }}
          <span
            v-for="w in waits"
            :key="w.kind"
          >{{ w.pct }} {{ w.label }}</span>
        </template>
        <template v-else>{{ t('bayViewer.times.noWaiting', { sts: times.stsId }) }}</template>
      </span>
    </p>
  </section>
</template>

<style scoped>
.times {
  display: grid;
  grid-template-columns: 13.5rem minmax(0, 1fr);
  gap: 0.55rem 1.2rem;
  padding: 0.7rem 0.9rem;
  background: var(--tt-surface-raised);
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius);
}

.head {
  display: flex;
  flex-direction: column;
  color: var(--tt-text-muted);
  font-variant-numeric: tabular-nums;
}

.head strong {
  color: var(--tt-text);
  font-size: 1.35rem;
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.25;
}

.head strong.late {
  color: var(--tt-danger);
}

.lanes {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  column-gap: 0.7rem;
  align-items: center;
}

.lane-name {
  color: var(--tt-text-muted);
  font-size: var(--tt-text-xs);
}

.lane {
  position: relative;
  grid-column: 2;
  height: 1.35rem;
}

.block {
  --kind: var(--tt-data-discharge);
  --pale: color-mix(in srgb, var(--kind) 24%, var(--tt-surface));
  --solid: color-mix(in srgb, var(--kind) 65%, var(--tt-surface));
  position: absolute;
  top: 0;
  bottom: 0;
  box-sizing: border-box;
  overflow: hidden;
  padding: 0 0.3rem;
  background: linear-gradient(to right, var(--solid) var(--done), var(--pale) var(--done));
  border: 1px solid var(--solid);
  border-radius: 3px;
  container-type: inline-size;
}

.block.kind-load {
  --kind: var(--tt-data-load);
}

.block.kind-hatch {
  --kind: var(--tt-data-done);
}

.block.planned {
  background: none;
  border-style: dashed;
}

/* Too slim for its name: the tooltip has it. */
.name {
  display: none;
  overflow: hidden;
  font-size: var(--tt-text-xs);
  line-height: 1.25rem;
  text-align: center;
  white-space: nowrap;
}

@container (min-width: 5.2rem) {
  .name {
    display: block;
  }
}

.block.kind-hatch .name {
  display: none;
}

.joins {
  grid-column: 2;
  display: block;
  width: 100%;
  height: 0.7rem;
}

.joins polygon {
  fill: color-mix(in srgb, var(--tt-border) 60%, var(--tt-surface-raised));
  stroke: var(--tt-surface-raised);
  stroke-width: 2px;
  vector-effect: non-scaling-stroke;
}

/* From the first planned finish to the real one: striped while it is still expected; red only for a bay that is really late. */
.overrun {
  --over: var(--tt-text-faint);
  position: absolute;
  top: 0;
  bottom: 0;
  box-sizing: border-box;
  background: var(--over);
  border-left: 2px solid var(--over);
  border-radius: 0 3px 3px 0;
}

.overrun.late {
  --over: var(--tt-danger);
}

.overrun.expected {
  background: repeating-linear-gradient(135deg, var(--over) 0 3px, color-mix(in srgb, var(--over) 25%, var(--tt-surface)) 3px 8px);
}

.now {
  position: absolute;
  top: -4px;
  bottom: -4px;
  width: 2px;
  margin-left: -1px;
  background: var(--tt-accent);
}

.axis {
  position: relative;
  grid-column: 2;
  height: 1.1rem;
  color: var(--tt-text-muted);
  font-size: var(--tt-text-xs);
  font-variant-numeric: tabular-nums;
}

.axis span {
  position: absolute;
  top: 0.2rem;
  transform: translateX(-50%);
  white-space: nowrap;
}

.why {
  display: flex;
  flex-wrap: wrap;
  grid-column: 1 / -1;
  gap: 0.2rem 1.4rem;
  margin: 0;
}

.waits {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 0 0.7rem;
}

@container bay-content (max-width: 640px) {
  .times {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
