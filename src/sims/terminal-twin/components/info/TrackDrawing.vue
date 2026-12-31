<script setup lang="ts">
/** The track from the side and the row beside it (ground places, or the trailers of the tractors), as they stand now. The train is empty of the boxes that are not on it. */
import { computed } from 'vue'
import { WAGONS } from '../../engine'
import { isHere, type RowPlaceView, type TrainView } from '../../modules/trains'
import type { RailConfig } from '../../scenario/types'
import { t } from '../../i18n/messages'

const props = defineProps<{ train: TrainView; row: readonly RowPlaceView[]; rail: RailConfig; onTrailers: boolean }>()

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
/** The whole drawing in one, and for a phone the same in three parts under each other, the end of the track first. */
const views = computed(() => {
  const step = Math.ceil(props.rail.wagons / 3) * pitch.value
  const parts = [0, step, 2 * step].map((from, i) => ({ from, w: i < 2 ? step : width.value - 2 * step }))
  const longest = Math.max(...parts.map((p) => p.w))
  return [{ kind: 'whole', from: 0, w: width.value, share: 100 }, ...parts.map((p) => ({ kind: 'part', ...p, share: (100 * p.w) / longest }))]
})
/** The locomotive from the side: a cab at both ends behind flat wagons, a hood and one cab behind wells. */
const loco = computed(() =>
  props.rail.maxStack === 1 || spec.value.deckSlots.length === 1
    ? { body: 'M0 2.4v-4.6l1.9-4.6h18.6l1.9 4.6v4.6z', panes: 'M1.2-2.8l1.2-2.9h.6v2.9zM3.8-5.7h1.4v2.6h-1.4zM17.2-5.7h1.4v2.6h-1.4zM21.2-2.8l-1.2-2.9h-.6v2.9zM7-5.4h2.2v2h-2.2zM10.1-5.4h2.2v2h-2.2zM13.2-5.4h2.2v2h-2.2z' }
    : { body: 'M0 2.4v-1.4h.8v-6.2h1v-1.3h4v1.3h7.6v-1.6h4.6v3.4h2.4l1.2 1.6v2.8h.8v1.4z', panes: 'M14.4-5.9h1.5v1.9h-1.5zM16.6-5.9h.9v1.9h-.9zM2.2-6h3.2v1.2h-3.2z' },
)
const label = computed(() => t(props.onTrailers ? 'info.train.trackSaysTrailers' : 'info.train.trackSays', { on: aboard.value.length, row: props.row.filter((p) => p.containerId !== null).length, of: props.row.length }))
</script>

<template>
  <div
    class="track"
    role="img"
    :aria-label="label"
    data-testid="tt-info-track"
  >
    <svg
      v-for="v in views"
      :key="`${v.kind}${v.from}`"
      :class="v.kind"
      :style="{ width: `${v.share}%` }"
      :viewBox="`${v.from} 0 ${v.w} ${rowY + 8}`"
      aria-hidden="true"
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
            v-for="x in [2.8, 5.5, pitch - 5.5, pitch - 2.8]"
            :key="x"
            class="deck"
            :cx="x"
            cy="4"
            r="1.3"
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
        <g :transform="`translate(${width - LOCO + 0.6} ${top})`">
          <path
            class="deck"
            :d="loco.body"
          />
          <path
            class="pane"
            :d="loco.panes"
          />
          <circle
            v-for="x in [3.6, 6.3, 9, 13.4, 16.1, 18.8]"
            :key="x"
            class="deck"
            :cx="x"
            cy="4"
            r="1.4"
          />
        </g>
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
    <span><i class="swatch at-beside" />{{ t(onTrailers ? 'info.train.key.waitsTrailer' : 'info.train.key.waits') }}</span>
    <span><i class="swatch free" />{{ t(onTrailers ? 'info.train.key.freeTrailer' : 'info.train.key.free') }}</span>
  </p>
</template>

<style scoped src="./infoPage.css"></style>
<style scoped>
svg {
  display: block;
}

svg.part {
  display: none;
}

@container info (max-width: 40rem) {
  svg.whole {
    display: none;
  }

  svg.part {
    display: block;
  }

  svg.part + svg.part {
    margin-top: 0.7rem;
  }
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

.pane {
  fill: var(--tt-surface);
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
