<script setup lang="ts">
/** The bay plan (LL6): bay 14 on deck with real row labels, the target cell and the marker over the row the load is
 * above (green within ±25 cm). Draws exactly what `bayPlan` (modules/guidance.ts) returns. */
import { computed } from 'vue'
import type { BayPlanView } from '../../modules/guidance'

const props = defineProps<{ plan: BayPlanView }>()
const CW = 15
const CH = 9
const X0 = 6
const DECK = 60
const width = 6 * CW + 12
/** A 20 ft box or cell is drawn as half a cell: fore on the left, aft on the right (LL12). */
const HALF = (CW - 2) / 2
const halfX = (end: 'fore' | 'aft' | undefined) => (end === 'aft' ? HALF : 0)
const boxes = computed(() =>
  props.plan.rows.flatMap((r, i) =>
    Array.from({ length: r.height }, (_, t) => {
      const halves = r.twenties.filter((h) => h.tier === t)
      const y = DECK - (t + 1) * CH + 1
      if (!halves.length) return [{ key: `${i}.${t}`, x: X0 + i * CW + 1, y, w: CW - 2 }]
      return halves.map((h) => ({ key: `${i}.${t}.${h.end}`, x: X0 + i * CW + 1 + halfX(h.end), y, w: HALF - 0.5 }))
    }).flat(),
  ),
)
const target = computed(() => {
  const t = props.plan.target
  if (!t) return null
  return { x: X0 + t.row * CW + 1 + halfX(t.end), y: DECK - (t.tier + 1) * CH + 1, w: t.end ? HALF - 0.5 : CW - 2 }
})
const marker = computed(() => {
  const m = props.plan.marker
  return m && m !== 'left' ? { x: X0 + (m.col + 0.5) * CW, hit: m.hit } : null
})
</script>

<template>
  <div
    class="bayplan"
    data-testid="ll-bayplan"
  >
    <div class="bh">
      <span>{{ plan.title }}</span><b v-if="plan.head">{{ plan.head }}</b>
    </div>
    <svg :viewBox="`0 0 ${width} ${DECK + 11}`">
      <path
        class="hull"
        :d="`M2 ${DECK + 1}h${6 * CW + 8}l-4 9H6z`"
      />
      <rect
        v-for="b in boxes"
        :key="b.key"
        class="box"
        :x="b.x"
        :y="b.y"
        :width="b.w"
        :height="CH - 2"
        rx="1.5"
      />
      <text
        v-for="(r, i) in plan.rows"
        :key="r.label"
        class="row"
        :x="X0 + i * CW + CW / 2"
        :y="DECK + 7.4"
        text-anchor="middle"
      >{{ r.label }}</text>
      <rect
        v-if="target"
        class="target"
        :x="target.x"
        :y="target.y"
        :width="target.w"
        :height="CH - 2"
        rx="1.5"
      />
      <g
        v-if="marker"
        :class="['marker', { hit: marker.hit }]"
      >
        <path :d="`M${marker.x - 4} 2h8l-4 5z`" />
        <line
          :x1="marker.x"
          y1="7"
          :x2="marker.x"
          :y2="DECK"
        />
      </g>
      <path
        v-else-if="plan.marker === 'left'"
        class="marker"
        d="M1 6l5-4v8z"
      />
    </svg>
  </div>
</template>

<style scoped>
.bayplan {
  position: absolute;
  top: 96px;
  left: 16px;
  width: 140px;
  background: var(--ll-pill);
  color: var(--ll-ink);
  border-radius: 14px;
  padding: 5px 8px 4px;
  box-shadow: 0 2px 0 var(--ll-shadow);
  display: flex;
  flex-direction: column;
  gap: 2px;
  pointer-events: none;
  transform-origin: top left;
}
/* Phone portrait: below the timer column. */
@media (max-width: 520px) {
  .bayplan {
    top: 200px;
  }
}
/* Short landscape phones: smaller and higher, so it clears the joystick pad. */
@media (max-height: 460px) {
  .bayplan {
    top: 84px;
    transform: scale(0.78);
  }
}
.bh {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  font-weight: 600;
  color: var(--ll-ink-soft);
  white-space: nowrap;
}
.bh b {
  color: var(--ll-ink);
}
svg {
  width: 100%;
  height: auto;
  display: block;
}
.hull {
  fill: var(--ll-hull);
}
.box {
  fill: var(--ll-plan-box);
  stroke: var(--ll-plan-box-edge);
  stroke-width: 0.8;
}
.row {
  fill: var(--ll-white);
  font-size: 5.5px;
  font-weight: 600;
}
.target {
  fill: var(--ll-white);
  stroke: var(--ll-ink);
  stroke-width: 1.2;
  stroke-dasharray: 2.5 1.6;
}
.marker {
  fill: var(--ll-ink);
  stroke: var(--ll-ink);
}
.marker line {
  stroke-width: 0.7;
  stroke-dasharray: 1.5 1.5;
}
.marker.hit {
  fill: var(--ll-go);
  stroke: var(--ll-go);
}
</style>
