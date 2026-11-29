<script setup lang="ts">
/**
 * Rewards during play (LL7): the award lines float up from the box, a Perfect adds a ring, and coins fly to the
 * counter. Pointer events pass through, so nothing blocks input; each item removes itself when its animation ends.
 */
import { ref, watch } from 'vue'
import type { HudView } from '../../modules/presentation'

const props = defineProps<{
  float: HudView['awardFloat']
  /** Where the box is and where the coin counter is (CSS pixels in the root), read when a new award arrives. */
  origin: () => { x: number; y: number } | null
  target: () => { x: number; y: number } | null
}>()

interface Item {
  id: number
  x: number
  y: number
  lines: string[]
  negative: boolean
  perfect: boolean
  coins: { dx: number; dy: number; mx: number; my: number; delay: number }[]
}
const items = ref<Item[]>([])
let nextId = 0

watch(
  () => props.float?.key,
  (key) => {
    const f = props.float
    if (key === undefined || !f) return
    const o = props.origin() ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 }
    const t = props.target()
    const n = f.coins <= 0 || !t ? 0 : Math.min(10, Math.max(3, Math.round(f.coins / 12)))
    const coins = Array.from({ length: n }, (_, i) => ({
      dx: t!.x - o.x,
      dy: t!.y - o.y,
      mx: (Math.random() - 0.5) * 120,
      my: -40 - Math.random() * 70,
      delay: i * 45,
    }))
    items.value = [...items.value.slice(-4), { id: nextId++, x: o.x, y: o.y, lines: f.lines, negative: f.negative, perfect: f.perfect, coins }]
  },
)

function done(id: number): void {
  items.value = items.value.filter((i) => i.id !== id)
}
</script>

<template>
  <div
    class="fx"
    aria-hidden="true"
  >
    <div
      v-for="item in items"
      :key="item.id"
      class="at"
      :style="{ left: `${item.x}px`, top: `${item.y}px` }"
    >
      <div
        v-if="item.perfect"
        class="ring"
      />
      <div
        class="float"
        :class="{ neg: item.negative, perfect: item.perfect }"
        data-testid="ll-float"
        @animationend="done(item.id)"
      >
        <div
          v-for="(line, i) in item.lines"
          :key="i"
          :class="{ big: item.perfect && i === 0 }"
        >
          {{ line }}
        </div>
      </div>
      <i
        v-for="(c, i) in item.coins"
        :key="`c${i}`"
        class="coin"
        :style="{
          '--dx': `${c.dx}px`,
          '--dy': `${c.dy}px`,
          '--mx': `${c.mx}px`,
          '--my': `${c.my}px`,
          animationDuration: `${650 + c.delay}ms`,
        }"
      />
    </div>
  </div>
</template>

<style scoped>
.fx {
  position: absolute;
  inset: 0;
  pointer-events: none;
  overflow: hidden;
}
.at {
  position: absolute;
  width: 0;
  height: 0;
}
.float {
  position: absolute;
  transform: translate(-50%, -50%);
  white-space: nowrap;
  text-align: center;
  font-weight: 800;
  font-size: 20px;
  color: var(--ll-white);
  -webkit-text-stroke: 4px var(--ll-good);
  paint-order: stroke fill;
  animation: rise 1.1s ease-out forwards;
}
.float.neg {
  -webkit-text-stroke-color: var(--ll-bad);
}
.float .big {
  font-size: 30px;
  letter-spacing: 0.03em;
}
.float.perfect {
  animation-duration: 1.5s;
}
@keyframes rise {
  0% {
    transform: translate(-50%, -50%) scale(0.8);
    opacity: 1;
  }
  25% {
    transform: translate(-50%, -60%) scale(1.05);
    opacity: 1;
  }
  100% {
    transform: translate(-50%, -200%) scale(1);
    opacity: 0;
  }
}
.ring {
  position: absolute;
  width: 6em;
  height: 6em;
  border-radius: 50%;
  border: 0.35em solid var(--ll-white);
  box-shadow: 0 0 1em var(--ll-white);
  transform: translate(-50%, -50%) scale(2.2);
  opacity: 0;
  animation: ring 0.65s ease-out;
}
@keyframes ring {
  from {
    transform: translate(-50%, -50%) scale(0.2);
    opacity: 1;
  }
}
.coin {
  position: absolute;
  width: 14px;
  height: 14px;
  margin: -7px 0 0 -7px;
  border-radius: 50%;
  background: var(--ll-coin);
  border: 2px solid var(--ll-coin-edge);
  opacity: 0;
  animation: fly 0.7s cubic-bezier(0.3, 0.6, 0.4, 1);
}
@keyframes fly {
  0% {
    transform: translate(0, 0) scale(0.6);
    opacity: 1;
  }
  35% {
    transform: translate(var(--mx), var(--my)) scale(1.1);
    opacity: 1;
  }
  100% {
    transform: translate(var(--dx), var(--dy)) scale(0.8);
    opacity: 1;
  }
}
@media (prefers-reduced-motion: reduce) {
  .float,
  .ring,
  .coin {
    animation-duration: 1ms;
  }
}
</style>
