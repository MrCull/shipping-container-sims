<script setup lang="ts">
/** What each crane of one plan does when (#663): work in its own colour with the bay on it, waits for a neighbour hatched. */
import { computed } from 'vue'
import { craneColour } from '../../modules/cranePlanView'
import { useStudyText } from '../../composables/useStudyText'
import type { CraneArm } from '../../study/cranes'
import { t } from '../../i18n/messages'

const props = defineProps<{ arm: CraneArm; title: string; fromS: number; toS: number; markS: number | null; movedBays: readonly number[]; bayName: (bay: number) => string }>()
const { clock, span } = useStudyText()
const W = 720
const [LEFT, RIGHT, ROW, BAR, BOTTOM] = [52, 8, 21, 15, 18]

const height = computed(() => props.arm.cranes.length * ROW + BOTTOM)
const x = (s: number): number => LEFT + ((s - props.fromS) / (props.toS - props.fromS)) * (W - LEFT - RIGHT)
const lanes = computed(() => props.arm.cranes.map((c, i) => ({
  stsId: c.stsId,
  colour: craneColour(c.stsId),
  y: i * ROW + 2,
  spans: c.spans.map((s) => {
    const width = Math.max(1, x(s.toS) - x(s.fromS))
    const bay = s.bay === null ? t('study.cranes.betweenBays') : t('study.cranes.atBay', { bay: props.bayName(s.bay) })
    return { ...s, x: x(s.fromS), width, label: s.kind === 'work' && s.bay !== null && width > 18 ? props.bayName(s.bay) : '', moved: s.kind === 'work' && s.bay !== null && props.movedBays.includes(s.bay), tip: t(`study.cranes.lane.${s.kind}`, { crane: c.stsId, bay, from: clock(s.fromS), to: clock(s.toS), time: span(s.toS - s.fromS) }) }
    // waits lie over the work they interrupt, and the outline of the moved bay over its neighbours
  }).sort((a, b) => Number(a.moved) - Number(b.moved) || Number(a.kind === 'wait') - Number(b.kind === 'wait')),
})))
const times = computed(() => Array.from({ length: 5 }, (_, i) => props.fromS + ((props.toS - props.fromS) * i) / 4))
const waitId = computed(() => `tt-lane-wait-${props.arm.id.replace(/\W+/g, '-')}`)
</script>

<template>
  <figure data-testid="tt-study-lanes">
    <figcaption>{{ title }}</figcaption>
    <svg
      :viewBox="`0 0 ${W} ${height}`"
      role="img"
      :aria-label="t('study.cranes.lanes', { change: title })"
    >
      <defs>
        <pattern
          :id="waitId"
          width="5"
          height="5"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect
            class="wait-ground-fill"
            width="5"
            height="5"
          />
          <rect
            class="wait-line"
            width="2"
            height="5"
          />
        </pattern>
      </defs>
      <template
        v-for="(s, i) in times"
        :key="s"
      >
        <line
          class="grid"
          :x1="x(s)"
          :x2="x(s)"
          y1="0"
          :y2="height - BOTTOM"
        />
        <text
          class="axis"
          :class="{ start: i === 0, end: i === times.length - 1 }"
          :x="x(s)"
          :y="height - 4"
        >{{ clock(s) }}</text>
      </template>
      <g
        v-for="lane in lanes"
        :key="lane.stsId"
        :class="`tt-crane-${lane.colour}`"
      >
        <text
          class="crane"
          x="0"
          :y="lane.y + BAR - 3"
        >{{ lane.stsId }}</text>
        <g
          v-for="(s, i) in lane.spans"
          :key="i"
        >
          <rect
            :class="[s.kind, { moved: s.moved }]"
            :x="s.x"
            :y="lane.y"
            :width="s.width"
            :height="BAR"
            :fill="s.kind === 'wait' ? `url(#${waitId})` : undefined"
          >
            <title>{{ s.tip }}</title>
          </rect>
          <text
            v-if="s.label"
            class="bay"
            :x="s.x + s.width / 2"
            :y="lane.y + BAR - 4"
          >{{ s.label }}</text>
        </g>
      </g>
      <line
        v-if="markS !== null"
        class="mark"
        :x1="x(markS)"
        :x2="x(markS)"
        y1="0"
        :y2="height - BOTTOM"
      />
    </svg>
  </figure>
</template>

<style scoped>
figure {
  margin: 0;
}

figcaption {
  margin-bottom: 0.25rem;
  font-size: var(--tt-text-sm);
  font-weight: 600;
}

svg {
  display: block;
  width: 100%;
}

.grid {
  stroke: var(--tt-hairline);
}

.mark {
  stroke: var(--tt-text);
  stroke-dasharray: 4 3;
}

rect.work {
  fill: color-mix(in srgb, var(--tt-crane) 55%, var(--tt-surface));
  stroke: var(--tt-surface);
}

rect.work.moved {
  stroke: var(--tt-text);
  stroke-width: 2;
}

.wait-ground-fill {
  fill: var(--tt-surface);
}

.wait-line {
  fill: var(--tt-danger);
}

rect.wait {
  stroke: var(--tt-danger);
}

text {
  font-size: 11px;
  fill: var(--tt-text);
  pointer-events: none;
}

.axis {
  fill: var(--tt-text-muted);
  text-anchor: middle;
}

.axis.start {
  text-anchor: start;
}

.axis.end {
  text-anchor: end;
}

.bay {
  text-anchor: middle;
}
</style>
