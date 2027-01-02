<script setup lang="ts">
/**
 * The track from the side and, below each wagon, the row beside it (ground places, the trailers of the tractors, or the cassettes), as they
 * stand now. To scale, in metres. A long train goes on in the next row (`modules/trackRows.ts`), so that it stays large enough to read.
 * The train is empty of the boxes that are not on it.
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import RailVehicle from './RailVehicle.vue'
import { WAGONS } from '../../engine'
import { trackRows } from '../../modules/trackRows'
import { isHere, type RowPlaceView, type TrainBoxView, type TrainView, type WaitsOn } from '../../modules/trains'
import type { ContainerSize, RailConfig } from '../../scenario/types'
import { CONTAINER_HEIGHT_M } from '../../scenario/vesselClasses'
import { t } from '../../i18n/messages'

const props = defineProps<{ train: TrainView; row: readonly RowPlaceView[]; rail: RailConfig; waitsOn: WaitsOn }>()

/** Before the page is measured (and where nothing can measure it). */
const FIRST_WIDTH_PX = 1180
/** A 20 ft place with its gap (m), as in `engine/railLayout.ts`. */
const SLOT_M = 6.1
/** Over buffers or couplers (m), as in `RailVehicle.vue`. */
const LOCO_M = { 'flat-60': 23.02, 'well-40': 22.63 }
const LOCO_TOP_M = 4.95
/** The side of a well hides the foot of the box in it (m). */
const WELL_SIDE_M = 1.4
/** The top of a cassette, a trailer or the ground, where the box stands (m). */
const DECK_M: Record<WaitsOn, number> = { cassettes: 1.3, trailers: 1.3, ground: 0 }
/** A 40 ft carrier: the longest thing in the row (m). */
const CARRIER_M = 12.35
/** Below the rail: its foot and the sleepers (m). */
const BED_M = 0.55
/** Text and gaps do not shrink with the train (px). */
const TEXT_PX = 12
const BOX_TEXT_PX = 11
const GAP_PX = 5

const root = ref<HTMLElement | null>(null)
const widthPx = ref(FIRST_WIDTH_PX)
let observer: ResizeObserver | null = null
onMounted(() => {
  const measure = (): void => {
    if (root.value && root.value.clientWidth > 0) widthPx.value = root.value.clientWidth
  }
  measure()
  if (typeof ResizeObserver === 'undefined' || !root.value) return
  observer = new ResizeObserver(measure)
  observer.observe(root.value)
})
onBeforeUnmount(() => observer?.disconnect())

const spec = computed(() => WAGONS[props.rail.wagonType])
const locoM = computed(() => LOCO_M[props.rail.wagonType])
const lay = computed(() => trackRows({ wagons: props.rail.wagons, pitchM: spec.value.pitchM, locoM: locoM.value, places: props.row.length, widthPx: widthPx.value }))
const m = (px: number): number => px / lay.value.pxPerM

/** From the top of a row down (m): the rail, the numbers, the ground the row beside stands on, the end. */
const railY = computed(() => (isHere(props.train) ? Math.max(LOCO_TOP_M, spec.value.floorM + spec.value.deckSlots.length * CONTAINER_HEIGHT_M['40HC']) : 0) + 0.1)
const numberY = computed(() => railY.value + BED_M + (isHere(props.train) ? m(TEXT_PX) : 0))
/** Carriers that stand closer than they are long are drawn a little smaller. */
const shrink = computed(() => Math.min(1, (lay.value.placeM * 0.95) / CARRIER_M))
const groundY = computed(() => numberY.value + m(GAP_PX) + (DECK_M[props.waitsOn] + CONTAINER_HEIGHT_M['40HC']) * shrink.value)
const heightM = computed(() => groundY.value + m(2))

const lengthOf = (size: ContainerSize): number => (size === '20' ? 6.06 : 12.19)
/** The ends and the pressed side of a box, from its lower left corner up (m). */
function ribs(size: ContainerSize): string {
  const [l, h] = [lengthOf(size), CONTAINER_HEIGHT_M[size]]
  const n = Math.round((l - 0.6) / 0.55)
  return Array.from({ length: n + 1 }, (_, i) => `M${(0.3 + (i * (l - 0.6)) / n).toFixed(2)} ${-h + 0.2}V-.2`).join('')
}
const RIBS: Record<ContainerSize, string> = { '20': ribs('20'), '40': ribs('40'), '40HC': ribs('40HC') }
const feet = (size: ContainerSize): string => (size === '20' ? '20' : '40')
/** A phone's boxes are lower than the text. */
const boxText = computed(() => CONTAINER_HEIGHT_M['20'] * shrink.value * lay.value.pxPerM >= BOX_TEXT_PX + 1)

const hidden = computed(() => (props.rail.wagonType === 'well-40' ? WELL_SIDE_M - spec.value.floorM : 0))
const aboard = computed(() => (isHere(props.train) ? props.train.boxes.filter((b) => b.place === 'train' && b.wagon !== null) : []))
/** `textY`: the middle of what shows of it, from its foot up (m). */
interface Drawn { id: string; size: ContainerSize; look: string; x: number; y: number; textY: number }
const boxesOf = (row: { first: number; wagons: number }): Drawn[] =>
  aboard.value
    .filter((b) => b.wagon! >= row.first && b.wagon! < row.first + row.wagons)
    .map((b) => {
      const middle = (b.wagon! - row.first + 0.5) * spec.value.pitchM + (b.slot + b.slots / 2 - spec.value.deckSlots[b.deck] / 2) * SLOT_M
      return { id: b.id, size: b.size, look: b.way === 'in' ? 'at-in' : 'at-train', x: middle - lengthOf(b.size) / 2, y: railY.value - spec.value.floorM - under(b), textY: (CONTAINER_HEIGHT_M[b.size] + (b.deck === 0 ? hidden.value : 0)) / 2 }
    })
/** Height of the boxes below one on the upper deck (m). */
const under = (b: TrainBoxView): number => (b.deck === 0 ? 0 : Math.max(CONTAINER_HEIGHT_M['20'], ...aboard.value.filter((o) => o.wagon === b.wagon && o.deck < b.deck).map((o) => CONTAINER_HEIGHT_M[o.size])))

const label = computed(() => t(`info.train.trackSays.${props.waitsOn}`, { on: aboard.value.length, row: props.row.filter((p) => p.containerId !== null).length, of: props.row.length }))
</script>

<template>
  <div
    ref="root"
    class="track"
    role="img"
    :aria-label="label"
    data-testid="tt-info-track"
  >
    <svg
      v-for="(r, i) in lay.rows"
      :key="r.first"
      :viewBox="`0 0 ${lay.widthM} ${heightM}`"
      :width="lay.widthM * lay.pxPerM"
      :height="heightM * lay.pxPerM"
      :data-wagons="r.wagons"
      aria-hidden="true"
    >
      <path
        class="sleepers"
        :d="`M0 ${railY + 0.32}H${lay.widthM}`"
      />
      <rect
        class="rail"
        x="0"
        :y="railY"
        :width="lay.widthM"
        height="0.17"
      />
      <template v-if="isHere(train)">
        <g
          v-if="i === lay.rows.length - 1"
          :transform="`translate(${r.wagons * spec.pitchM + locoM / 2} ${railY}) scale(1 -1)`"
        >
          <RailVehicle
            kind="loco"
            :set="rail.wagonType"
          />
        </g>
        <!-- a flat wagon is behind nothing; the side of a well hides the foot of its boxes -->
        <template
          v-for="layer in (rail.wagonType === 'flat-60' ? ['wagons', 'boxes'] : ['boxes', 'wagons'])"
          :key="layer"
        >
          <template v-if="layer === 'wagons'">
            <g
              v-for="n in r.wagons"
              :key="n"
              :transform="`translate(${(n - 0.5) * spec.pitchM} ${railY}) scale(1 -1)`"
            >
              <RailVehicle
                kind="wagon"
                :set="rail.wagonType"
              />
            </g>
          </template>
          <template v-else>
            <g
              v-for="b in boxesOf(r)"
              :key="b.id"
              class="box"
              :class="b.look"
              :transform="`translate(${b.x} ${b.y})`"
            >
              <rect
                :y="-CONTAINER_HEIGHT_M[b.size]"
                :width="lengthOf(b.size)"
                :height="CONTAINER_HEIGHT_M[b.size]"
                rx="0.12"
              />
              <path :d="RIBS[b.size]" />
              <text
                v-if="boxText"
                :x="lengthOf(b.size) / 2"
                :y="-b.textY + m(BOX_TEXT_PX * 0.36)"
                :font-size="m(BOX_TEXT_PX)"
              >{{ feet(b.size) }}</text>
            </g>
          </template>
        </template>
        <text
          v-for="n in r.wagons"
          :key="n"
          class="number"
          :x="(n - 0.5) * spec.pitchM"
          :y="numberY"
          :font-size="m(TEXT_PX)"
        >{{ r.first + n }}</text>
      </template>

      <g
        v-for="p in r.places"
        :key="row[p.index].id"
        :transform="`translate(${p.xM} ${groundY}) scale(${shrink})`"
      >
        <g
          v-if="waitsOn === 'cassettes'"
          class="carrier"
        >
          <path d="M-6.18 -1.3H6.18V-1H-6.18ZM-5.9 -.1H5.9V0H-5.9ZM-6.18 -1.58H-5.84V-1.3H-6.18ZM5.84 -1.58H6.18V-1.3H5.84Z" />
          <path
            class="web"
            d="M-5.9 -1H5.9V-.1H-5.9Z"
          />
        </g>
        <g
          v-else-if="waitsOn === 'trailers'"
          class="carrier"
        >
          <path d="M-6.18 -1.3H6.18V-1.05H-6.18ZM-6.1 -1.05H-2.4L-2.7 -.75H-5.8ZM3.3 -1.05H3.5V-.05H3.7V0H3.1V-.05H3.3Z" />
          <circle
            v-for="x in [-5.2, -3.9]"
            :key="x"
            :cx="x"
            cy="-.5"
            r=".5"
          />
        </g>
        <path
          v-else
          class="ground"
          d="M-6.1 0H6.1"
        />
        <g
          v-if="row[p.index].size"
          class="box"
          :class="row[p.index].way === 'in' ? 'at-in' : 'at-beside'"
          :transform="`translate(${-lengthOf(row[p.index].size!) / 2} ${-DECK_M[waitsOn]})`"
        >
          <rect
            :y="-CONTAINER_HEIGHT_M[row[p.index].size!]"
            :width="lengthOf(row[p.index].size!)"
            :height="CONTAINER_HEIGHT_M[row[p.index].size!]"
            rx="0.12"
          />
          <path :d="RIBS[row[p.index].size!]" />
          <text
            v-if="boxText"
            :x="lengthOf(row[p.index].size!) / 2"
            :y="-CONTAINER_HEIGHT_M[row[p.index].size!] / 2 + m(BOX_TEXT_PX * 0.36) / shrink"
            :font-size="m(BOX_TEXT_PX) / shrink"
          >{{ feet(row[p.index].size!) }}</text>
        </g>
        <rect
          v-else
          class="free"
          x="-6.1"
          :y="-DECK_M[waitsOn] - 2.5"
          width="12.2"
          height="2.5"
          rx="0.12"
        />
      </g>
    </svg>
  </div>
  <p class="note key">
    <span><i class="swatch at-in" />{{ t('info.train.key.in') }}</span>
    <span><i class="swatch at-train" />{{ t('info.train.key.on') }}</span>
    <span><i class="swatch at-beside" />{{ t(`info.train.key.waits.${waitsOn}`) }}</span>
    <span><i class="swatch free" />{{ t(`info.train.key.free.${waitsOn}`) }}</span>
  </p>
</template>

<style scoped src="./infoPage.css"></style>
<style scoped>
svg {
  display: block;
  max-width: 100%;
}

svg + svg {
  margin-top: 0.9rem;
}

.box rect {
  fill: var(--at);
  stroke: color-mix(in srgb, var(--at) 70%, var(--tt-text));
  stroke-width: 0.12;
}

.box path {
  fill: none;
  stroke: color-mix(in srgb, var(--at) 84%, var(--tt-text));
  stroke-width: 0.12;
}

text {
  font-weight: 600;
  text-anchor: middle;
}

.box text {
  fill: var(--tt-box-text);
}

.box.at-train text {
  fill: var(--tt-on-train);
}

.box.at-beside text,
.number {
  fill: var(--tt-text);
}

.free {
  fill: none;
  stroke: var(--tt-border-strong);
  stroke-dasharray: 0.6 0.5;
  stroke-width: 0.12;
}

.carrier {
  fill: var(--tt-text-muted);
}

.carrier .web {
  fill-opacity: 0.35;
}

.ground {
  stroke: var(--tt-text-muted);
  stroke-width: 0.25;
}

.rail {
  fill: var(--tt-text-muted);
}

.sleepers {
  stroke: var(--tt-border-strong);
  stroke-dasharray: 0.26 0.34;
  stroke-width: 0.3;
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
