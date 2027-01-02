<script setup lang="ts">
/** A container from the side for `TrackDrawing.vue`, in metres from its lower left corner, y down: pressed side, and its length in feet. */
import { computed } from 'vue'
import type { ContainerSize } from '../../scenario/types'
import { CONTAINER_HEIGHT_M } from '../../scenario/vesselClasses'

const props = defineProps<{
  size: ContainerSize
  look: 'at-in' | 'at-train' | 'at-beside'
  lengthM: number
  /** Height of the text (m); 0 where it would not fit. */
  textM: number
  /** How much of the foot is hidden: the text stands in the middle of the rest (m). */
  hiddenM?: number
}>()

const heightM = computed(() => CONTAINER_HEIGHT_M[props.size])
const ribs = computed(() => {
  const inner = props.lengthM - 0.6
  const n = Math.round(inner / 0.55)
  return Array.from({ length: n + 1 }, (_, i) => `M${(0.3 + (i * inner) / n).toFixed(2)} ${0.2 - heightM.value}V-.2`).join('')
})
</script>

<template>
  <g
    class="box"
    :class="look"
  >
    <rect
      :y="-heightM"
      :width="lengthM"
      :height="heightM"
      rx="0.12"
    />
    <path :d="ribs" />
    <text
      v-if="textM > 0"
      :x="lengthM / 2"
      :y="-(heightM + (hiddenM ?? 0)) / 2 + textM * 0.36"
      :font-size="textM"
    >
      {{ size === '20' ? '20' : '40' }}
    </text>
  </g>
</template>

<style scoped>
rect {
  fill: var(--at);
  stroke: color-mix(in srgb, var(--at) 70%, var(--tt-text));
  stroke-width: 0.12;
}

path {
  fill: none;
  stroke: color-mix(in srgb, var(--at) 84%, var(--tt-text));
  stroke-width: 0.12;
}

text {
  fill: var(--tt-box-text);
  font-weight: 600;
  text-anchor: middle;
}

.at-train text {
  fill: var(--tt-on-train);
}

.at-beside text {
  fill: var(--tt-text);
}
</style>
