<script setup lang="ts">
/** Yard crane jobs that wait, over time, in the three runs of an outage study (#664). The stop is the shaded band. */
import { computed, ref } from 'vue'
import type { ArmId, OutageStudy } from '../../study/outage'
import type { QueueStep } from '../../study/queue'
import { useStudyText } from '../../composables/useStudyText'
import { t } from '../../i18n/messages'

const props = defineProps<{ study: OutageStudy; lines: Record<ArmId, readonly QueueStep[]> }>()
const { clock, num } = useStudyText()
const W = 720
const H = 210
const [L, R, TOP, B] = [34, 12, 12, 24]
const ARMS: readonly ArmId[] = ['A', 'B', 'C']

const from = computed(() => props.study.input.point.t)
const to = computed(() => props.study.cutoffS)
const inView = (line: readonly QueueStep[]): QueueStep[] => line.filter((s) => s.t <= to.value)
/** Even, so that the line halfway is a whole number of jobs. */
const max = computed(() => 2 * Math.ceil(Math.max(4, ...ARMS.flatMap((a) => inView(props.lines[a]).map((s) => s.n))) / 2))
const x = (s: number): number => L + ((s - from.value) / (to.value - from.value)) * (W - L - R)
const y = (n: number): number => H - B - (n / max.value) * (H - B - TOP)

/** A value holds until the next one: steps, not slopes. */
function path(line: readonly QueueStep[]): string {
  const steps = inView(line)
  if (steps.length === 0) return ''
  return `M${x(steps[0].t).toFixed(1)},${y(steps[0].n).toFixed(1)}${steps.slice(1).map((s) => `H${x(s.t).toFixed(1)}V${y(s.n).toFixed(1)}`).join('')}H${x(to.value).toFixed(1)}`
}
const paths = computed(() => ARMS.map((arm) => ({ arm, d: path(props.lines[arm]) })))
const grid = computed(() => [0, max.value / 2, max.value])
const times = computed(() => Array.from({ length: 5 }, (_, i) => from.value + ((to.value - from.value) * i) / 4))
const band = computed(() => {
  const at = props.study.arms.B.stoppedAtS
  return at === null || at >= to.value ? null : { from: x(at), to: x(Math.min(to.value, props.study.arms.B.repairedAtS ?? to.value)) }
})

const hoverS = ref<number | null>(null)
function move(e: PointerEvent): void {
  const box = (e.currentTarget as SVGElement).getBoundingClientRect()
  const s = from.value + (((e.clientX - box.left) / box.width) * W - L) / (W - L - R) * (to.value - from.value)
  hoverS.value = Math.min(to.value, Math.max(from.value, s))
}
const valueAt = (line: readonly QueueStep[], s: number): number => {
  let n = 0
  for (const step of line) {
    if (step.t > s) break
    n = step.n
  }
  return n
}
const readout = computed(() => {
  const s = hoverS.value
  return s === null ? null : { time: clock(s), values: ARMS.map((arm) => ({ arm, n: valueAt(props.lines[arm], s) })) }
})
</script>

<template>
  <div data-testid="tt-study-queue-chart">
    <p class="key">
      <span
        v-for="arm in ARMS"
        :key="arm"
      ><i :class="`arm-${arm}`" />{{ t(`study.outage.arm.${arm}`) }}<b v-if="readout">{{ num(readout.values.find((v) => v.arm === arm)!.n) }}</b></span>
      <span v-if="band"><i class="band" />{{ t('study.outage.band') }}</span>
      <span v-if="readout">{{ readout.time }}</span>
    </p>
    <svg
      :viewBox="`0 0 ${W} ${H}`"
      role="img"
      :aria-label="t('study.outage.chart')"
      @pointermove="move"
      @pointerleave="hoverS = null"
    >
      <rect
        v-if="band"
        class="band"
        :x="band.from"
        :y="TOP"
        :width="Math.max(1, band.to - band.from)"
        :height="H - B - TOP"
      />
      <g
        v-for="n in grid"
        :key="n"
      >
        <line
          class="grid"
          :x1="L"
          :x2="W - R"
          :y1="y(n)"
          :y2="y(n)"
        />
        <text
          class="axis end"
          :x="L - 6"
          :y="y(n) + 4"
        >{{ num(n) }}</text>
      </g>
      <text
        v-for="(s, i) in times"
        :key="s"
        class="axis"
        :class="{ start: i === 0, end: i === times.length - 1 }"
        :x="x(s)"
        :y="H - 6"
      >{{ clock(s) }}</text>
      <path
        v-for="p in paths"
        :key="p.arm"
        :class="`arm-${p.arm}`"
        :d="p.d"
      />
      <line
        v-if="hoverS !== null"
        class="cross"
        :x1="x(hoverS)"
        :x2="x(hoverS)"
        :y1="TOP"
        :y2="H - B"
      />
    </svg>
  </div>
</template>

<style scoped>
svg {
  display: block;
  width: 100%;
  background: var(--tt-chart-surface);
  border-radius: var(--tt-radius-sm);
}

.key {
  display: flex;
  flex-wrap: wrap;
  gap: 0.2rem 1rem;
  margin: 0 0 0.4rem;
  font-size: var(--tt-text-sm);
  color: var(--tt-text-muted);
}

.key b {
  margin-left: 0.35rem;
  color: var(--tt-text);
  font-variant-numeric: tabular-nums;
}

.key i {
  display: inline-block;
  width: 1.2rem;
  margin-right: 0.35rem;
  border-top: 3px solid;
  vertical-align: middle;
}

.key i.arm-A {
  border-top-style: dashed;
  color: var(--tt-text-muted);
}

.key i.arm-B {
  color: var(--tt-data-1);
}

.key i.arm-C {
  color: var(--tt-data-0);
}

.key i.band {
  height: 0.7rem;
  border: none;
  background: var(--tt-control-hover);
}

rect.band {
  fill: var(--tt-control-hover);
}

.grid {
  stroke: var(--tt-hairline);
}

.cross {
  stroke: var(--tt-border-strong);
}

.axis {
  fill: var(--tt-text-muted);
  font-size: 11.5px;
  text-anchor: middle;
}

.axis.end {
  text-anchor: end;
}

.axis.start {
  text-anchor: start;
}

path {
  fill: none;
  stroke-width: 2;
}

path.arm-A {
  stroke: var(--tt-text-muted);
  stroke-dasharray: 5 4;
}

/* wider than C, which is drawn over it: both show where they are the same */
path.arm-B {
  stroke: var(--tt-data-1);
  stroke-width: 5;
}

path.arm-C {
  stroke: var(--tt-data-0);
}
</style>
