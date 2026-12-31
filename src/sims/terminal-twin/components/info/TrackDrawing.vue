<script setup lang="ts">
/** The track from the side and the row of ground places beside it, as they stand now. The train is empty of the boxes that are not on it. */
import { computed } from 'vue'
import { WAGONS } from '../../engine'
import { isHere, type RowPlaceView, type TrainView } from '../../modules/trains'
import type { RailConfig } from '../../scenario/types'
import { t } from '../../i18n/messages'

const props = defineProps<{ train: TrainView; row: readonly RowPlaceView[]; rail: RailConfig }>()

const SLOT = 6
const LAYER = 6
const LOCO = 24
const spec = computed(() => WAGONS[props.rail.wagonType])
const pitch = computed(() => spec.value.deckSlots[0] * SLOT + 2)
const width = computed(() => props.rail.wagons * pitch.value + LOCO)
const top = computed(() => props.rail.maxStack * LAYER + 1)
const aboard = computed(() => (isHere(props.train) ? props.train.boxes.filter((b) => b.place === 'train' && b.wagon !== null) : []))
const place = computed(() => (width.value - LOCO) / props.row.length)
const rowY = computed(() => top.value + 15)
const label = computed(() => t('info.train.trackSays', { on: aboard.value.length, row: props.row.filter((p) => p.containerId !== null).length, of: props.row.length }))
</script>

<template>
  <div class="scroll">
    <svg
      :viewBox="`0 0 ${width} ${rowY + 8}`"
      role="img"
      :aria-label="label"
      data-testid="tt-info-track"
    >
      <rect
        class="rail"
        x="0"
        :y="top + 6"
        :width="width"
        height="0.7"
      />
      <template v-if="isHere(train)">
        <g
          v-for="n in rail.wagons"
          :key="n"
          :transform="`translate(${(n - 1) * pitch} ${top})`"
        >
          <rect
            class="deck"
            x="0.4"
            y="0"
            :width="pitch - 0.8"
            height="1.4"
          />
          <circle
            v-for="x in [3.4, 5.8, pitch - 5.8, pitch - 3.4]"
            :key="x"
            class="deck"
            :cx="x"
            cy="4"
            r="1.4"
          />
          <text
            :x="pitch / 2"
            y="5.6"
          >{{ n }}</text>
        </g>
        <rect
          v-for="b in aboard"
          :key="b.id"
          :class="`at-${b.way === 'in' ? 'in' : 'train'}`"
          class="box"
          :x="b.wagon! * pitch + 1 + b.slot * SLOT + 0.25"
          :y="top - (b.deck + 1) * LAYER"
          :width="b.slots * SLOT - 0.5"
          :height="LAYER - 0.4"
          rx="0.5"
        />
        <path
          class="deck"
          :d="`M${width - LOCO + 1} ${top + 4.5}v-9.5h18l3 4v5.5z`"
        />
      </template>
      <rect
        v-for="(p, i) in row"
        :key="p.id"
        class="box"
        :class="p.way === null ? 'free' : p.way === 'in' ? 'at-in' : 'at-beside'"
        :x="i * place + 0.6"
        :y="rowY"
        :width="place - 1.2"
        :height="LAYER"
        rx="0.6"
      />
    </svg>
  </div>
  <p class="note key">
    <span><i class="swatch at-in" />{{ t('info.train.key.in') }}</span>
    <span><i class="swatch at-train" />{{ t('info.train.key.on') }}</span>
    <span><i class="swatch at-beside" />{{ t('info.train.key.waits') }}</span>
    <span><i class="swatch free" />{{ t('info.train.key.free') }}</span>
  </p>
</template>

<style scoped src="./infoPage.css"></style>
<style scoped>
.scroll {
  overflow-x: auto;
}

svg {
  display: block;
  width: 100%;
  min-width: 44rem;
}

.box {
  fill: var(--at);
}

.box.free {
  fill: none;
  stroke: var(--tt-border-strong);
  stroke-dasharray: 1 0.8;
  stroke-width: 0.3;
}

.deck {
  fill: var(--tt-text-muted);
}

.rail {
  fill: var(--tt-border-strong);
}

text {
  fill: var(--tt-text-muted);
  font-size: 3.6px;
  text-anchor: middle;
}

.key {
  display: flex;
  flex-wrap: wrap;
  gap: 0.2rem 0.9rem;
  margin-top: 0.5rem;
}

.swatch {
  background: var(--at);
}

.swatch.free {
  border: 1px dashed var(--tt-border-strong);
  background: none;
}
</style>
