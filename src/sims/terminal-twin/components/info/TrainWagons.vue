<script setup lang="ts">
/** A train wagon by wagon, with what it brought or what it takes away. The wagons wrap on a narrow screen. */
import { computed } from 'vue'
import { WAGONS } from '../../engine'
import { colourName, colourOfOut, OUT_COLOURS } from '../../modules/trainText'
import { wagonsOf, type TrainBoxView, type TrainView } from '../../modules/trains'
import type { RailConfig } from '../../scenario/types'
import { useInfoStore } from '../../store/infoStore'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const props = defineProps<{ train: TrainView; way: 'in' | 'out'; rail: RailConfig }>()
const store = useTwinStore()
const info = useInfoStore()

/** A 20 ft length and a layer of the drawing. */
const SLOT = 20
const LAYER = 17
const spec = computed(() => WAGONS[props.rail.wagonType])
const layers = computed(() => props.rail.maxStack)
const width = computed(() => spec.value.deckSlots[0] * SLOT + 4)
const height = computed(() => layers.value * LAYER + 11)
/** Terminal tractors bring the boxes instead of shuttle carriers (#600). */
const onTrailers = computed(() => props.rail.carriers?.kind === 'tractors')
const wagons = computed(() => wagonsOf(props.train, props.way, props.rail.wagons))

const off = (b: TrainBoxView): boolean => b.way === 'in' && b.doneS !== null
const colour = (b: TrainBoxView): string => (off(b) ? 'none' : `at-${b.way === 'in' ? 'in' : colourOfOut(b)}`)
const text = (b: TrainBoxView): string => (off(b) ? '' : b.onTop > 0 ? t(b.slots > 1 ? 'info.train.onTopShort' : 'info.train.onTopShortest', { n: b.onTop }) : store.fmt.massNumber(b.grossT))
const says = (b: TrainBoxView): string =>
  t('info.train.boxSays', { id: b.id, size: b.size === '20' ? 20 : 40, mass: store.fmt.mass(b.grossT), where: off(b) ? t('info.train.off') : colourName(b.way === 'in' ? 'in' : colourOfOut(b), onTrailers.value) })
const wagonSays = (w: (typeof wagons.value)[number]): string => t('info.train.wagonSays', { n: w.number, boxes: w.boxes.length === 0 ? t('info.train.wagonEmpty') : w.boxes.map(says).join('. ') })
</script>

<template>
  <div :data-testid="`tt-info-wagons-${way}`">
    <div class="wagons">
      <div
        v-for="w in wagons"
        :key="w.number"
        class="wagon"
      >
        <svg
          :viewBox="`0 0 ${width} ${height}`"
          role="img"
          :aria-label="wagonSays(w)"
        >
          <template
            v-for="b in w.boxes"
            :key="b.id"
          >
            <g
              class="box"
              :class="colour(b)"
              @click="info.showIn3D(b.id)"
            >
              <title>{{ says(b) }}</title>
              <rect
                :x="2 + b.slot * SLOT + 0.6"
                :y="(layers - 1 - b.deck) * LAYER + 1"
                :width="b.slots * SLOT - 1.2"
                :height="LAYER - 1.4"
                rx="1.2"
              />
              <text
                :x="2 + (b.slot + b.slots / 2) * SLOT"
                :y="(layers - 1 - b.deck) * LAYER + 12"
              >{{ text(b) }}</text>
            </g>
          </template>
          <rect
            class="deck"
            x="0"
            :y="layers * LAYER"
            :width="width"
            height="2.4"
            rx="0.8"
          />
          <circle
            v-for="x in [9, 15, width - 15, width - 9]"
            :key="x"
            class="deck"
            :cx="x"
            :cy="layers * LAYER + 6"
            r="2.4"
          />
        </svg>
        <p>
          <b>{{ w.number }}</b>
          <span v-if="way === 'out' && w.grossT > 0">{{ store.fmt.mass(w.grossT, 0) }}</span>
        </p>
      </div>
    </div>
    <p class="note key">
      <template v-if="way === 'in'">
        <span><i class="swatch at-in" />{{ colourName('in') }}</span>
        <span><i class="swatch none" />{{ t('info.train.off') }}</span>
      </template>
      <span
        v-for="c in way === 'out' ? OUT_COLOURS : []"
        :key="c"
      ><i
        class="swatch"
        :class="`at-${c}`"
      />{{ colourName(c, onTrailers) }}</span>
    </p>
  </div>
</template>

<style scoped src="./infoPage.css"></style>
<style scoped>
.wagons {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(6.4rem, 1fr));
  gap: 0.5rem 0.3rem;
}

@container info (min-width: 62rem) {
  .wagons {
    grid-template-columns: repeat(10, minmax(0, 1fr));
  }
}

svg {
  display: block;
  width: 100%;
}

.box {
  cursor: pointer;
}

.box rect {
  fill: var(--at);
}

.box.none rect {
  fill: none;
  stroke: var(--tt-border-strong);
  stroke-dasharray: 2 2;
  stroke-width: 0.7;
}

.box text {
  fill: var(--tt-box-text);
  font-size: 8.5px;
  font-weight: 600;
  text-anchor: middle;
}

.box:is(.at-beside, .at-moving, .at-yard) text {
  fill: var(--tt-text);
}

.box.at-train text {
  fill: var(--tt-on-train);
}

.deck {
  fill: var(--tt-text-muted);
}

.wagon p {
  display: flex;
  justify-content: space-between;
  color: var(--tt-text-muted);
  font-size: 0.75rem;
}

.key {
  display: flex;
  flex-wrap: wrap;
  gap: 0.2rem 0.9rem;
  margin-top: 0.6rem;
}

.swatch {
  background: var(--at);
}

.swatch.none {
  border: 1px dashed var(--tt-border-strong);
}
</style>
