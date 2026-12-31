<script setup lang="ts">
/**
 * Every box of a block: a strip per row, seen from the side with the WSTP on the left, and one bay seen end on. The bay on
 * show is outlined in every row; it starts at the one with most boxes to dig out.
 */
import { computed, ref, watch } from 'vue'
import TtButton from '../ui/TtButton.vue'
import TtTabs from '../ui/TtTabs.vue'
import { boxesInBay, reeferPlaces, worstBay, type YardBlock, type YardBox } from '../../modules/yardBlocks'
import { BOX_COLOURS, boxClass, boxKey, daysInYard, type BoxColour } from '../../modules/yardBoxColours'
import { REEFER_MAX_TIERS } from '../../engine'
import { trainName } from '../../modules/trainText'
import { useInfoStore } from '../../store/infoStore'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const props = defineProps<{ block: YardBlock; nowS: number; nextTrainId: string | null; /** A box to show: its bay end on, and the box marked. */ show?: { id: string } | null }>()
const store = useTwinStore()
const info = useInfoStore()

const by = ref<BoxColour>('dig')
const colours = BOX_COLOURS.map((id) => ({ id, label: t(`info.yard.colour.${id}`) }))
const key = computed(() => boxKey(by.value, props.block.tiers, props.nextTrainId !== null))

const bay = ref(1)
const bayView = ref<HTMLElement | null>(null)
/** The box the pointer is on, by id, so that its words follow it from second to second. */
const pointed = ref<string | null>(null)
watch(
  () => props.block.id,
  () => {
    const asked = info.page?.page === 'block' ? info.page.bay : undefined
    bay.value = asked ?? worstBay(props.block)
    // a bay asked for by name stands far down the page; the window has put a new page at its top by the next frame
    if (asked !== undefined) requestAnimationFrame(() => bayView.value?.scrollIntoView({ block: 'center' }))
  },
  { immediate: true },
)

watch(
  () => props.show,
  (show) => {
    const box = props.block.boxes.find((b) => b.id === show?.id)
    if (!box) return
    bay.value = box.bay
    pointed.value = box.id
    bayView.value?.scrollIntoView({ block: 'center' })
  },
)

const rows = computed(() => {
  const out = Array.from({ length: props.block.rows }, (_, i) => ({ row: i + 1, boxes: [] as YardBox[] }))
  for (const b of props.block.boxes) out[b.row - 1].boxes.push(b)
  return out
})
const colour = (b: YardBox): string => `box-${boxClass(by.value, b, props.nowS, props.nextTrainId)}`

const reefers = computed(() => reeferPlaces(props.block))
const reeferBay = computed(() => reefers.value !== null && bay.value >= reefers.value.firstBay)
const inBay = computed(() => boxesInBay(props.block, bay.value))
const cells = computed(() => {
  const { rows: nRows, tiers } = props.block
  const at = new Map(inBay.value.map((b) => [`${b.tier}:${b.row}`, b]))
  return Array.from({ length: nRows * tiers }, (_, i) => at.get(`${tiers - Math.floor(i / nRows)}:${(i % nRows) + 1}`) ?? null)
})

const pointedBox = computed(() => props.block.boxes.find((b) => b.id === pointed.value) ?? null)
const inItsWay = computed(() => new Set(pointedBox.value?.over ?? []))
const mark = (b: YardBox) => ({ pointed: b.id === pointed.value, over: inItsWay.value.has(b.id) })
function say(b: YardBox): string {
  const ship = store.config?.vessels.find((v) => v.id === b.vesselId)?.name ?? ''
  const wanted = b.inWay === null ? (b.trainId !== null ? t('info.yard.box.train', { train: trainName(b.trainId, store.config!) }) : t('info.yard.box.rest')) : b.inWay === 0 ? t('info.yard.box.clear', { ship }) : t('info.yard.box.dig', { ship, n: b.inWay, boxes: b.over.join(', ') })
  return t('info.yard.boxAt', {
    box: b.id,
    row: b.row,
    bay: b.span === 2 ? `${b.bay}-${b.bay + 1}` : b.bay,
    tier: b.tier,
    size: b.span * 20,
    kind: t(`info.yard.kind.${b.kind}`).toLowerCase(),
    days: store.fmt.number(daysInYard(b, props.nowS), 1),
    wanted,
  })
}
/** The bay, from the WSTP, and the tier under the pointer. */
function placeAt(e: MouseEvent): { bay: number; tier: number } {
  const r = (e.currentTarget as Element).getBoundingClientRect()
  const along = (at: number, size: number, n: number): number => Math.min(n, Math.max(1, Math.ceil((n * at) / Math.max(1, size))))
  return { bay: along(e.clientX - r.left, r.width, props.block.bays), tier: along(r.bottom - e.clientY, r.height, props.block.tiers) }
}
function point(e: MouseEvent, boxes: readonly YardBox[]): void {
  const at = placeAt(e)
  pointed.value = boxes.find((b) => b.tier === at.tier && at.bay >= b.bay && at.bay < b.bay + b.span)?.id ?? null
}
</script>

<template>
  <section
    class="card"
    data-testid="tt-info-boxes"
  >
    <div class="title">
      <h3>{{ t('info.yard.side') }}</h3>
      <TtTabs
        v-model="by"
        :options="colours"
        :label="t('info.yard.colour')"
        testid="tt-info-box-colour"
      />
    </div>
    <p
      class="note key"
      data-testid="tt-info-box-key"
    >
      <span
        v-for="k in key"
        :key="k.colour"
      ><i
        class="swatch"
        :class="`box-${k.colour}`"
      />{{ k.label }}</span>
    </p>
    <p class="ends note">
      <span>{{ t('info.yard.wstpEnd') }}</span>
      <span class="hint">{{ t('info.yard.clickBay') }}</span>
      <span>{{ t('info.yard.lstpEnd', { n: block.bays }) }}</span>
    </p>
    <p
      v-if="reefers"
      class="note"
    >
      {{ t('info.yard.reeferPlaces') }}
    </p>
    <div
      class="rows"
      @pointerleave="pointed = null"
    >
      <div
        v-for="r in rows"
        :key="r.row"
        class="line"
      >
        <span class="note">{{ t('info.yard.row', { n: r.row }) }}</span>
        <svg
          :viewBox="`0 0 ${block.bays * 10} ${block.tiers * 10}`"
          preserveAspectRatio="none"
          role="img"
          :aria-label="t('info.yard.rowLabel', { n: r.row, boxes: r.boxes.length })"
          :data-testid="`tt-info-row-${r.row}`"
          @pointermove="point($event, r.boxes)"
          @click="bay = placeAt($event).bay"
        >
          <template v-if="reefers">
            <rect
              class="reefer-places"
              :x="(reefers.firstBay - 1) * 10"
              y="0"
              :width="(block.bays - reefers.firstBay + 1) * 10"
              :height="block.tiers * 10"
            />
            <rect
              v-for="after in reefers.racksAfter"
              :key="`rack${after}`"
              class="rack"
              :x="after * 10 - 1"
              y="0"
              width="2"
              :height="block.tiers * 10"
            />
          </template>
          <rect
            v-for="b in r.boxes"
            :key="b.id"
            class="box"
            :class="[colour(b), mark(b)]"
            :x="(b.bay - 1) * 10 + 0.4"
            :y="(block.tiers - b.tier) * 10 + 0.8"
            :width="b.span * 10 - 0.8"
            height="8.4"
          />
          <rect
            class="bay"
            :x="(bay - 1) * 10"
            y="0"
            width="10"
            :height="block.tiers * 10"
          />
        </svg>
      </div>
    </div>
    <p
      class="say"
      data-testid="tt-info-box-says"
    >
      {{ pointedBox ? say(pointedBox) : t('info.yard.point') }}
    </p>

    <div class="title end-on">
      <h3 data-testid="tt-info-bay">
        {{ t('info.yard.bay', { n: bay, of: block.bays }) }}
      </h3>
      <div class="steps">
        <TtButton
          icon="prev"
          :disabled="bay <= 1"
          :aria-label="t('info.yard.bayWstp', { n: Math.max(1, bay - 1) })"
          data-testid="tt-info-bay-prev"
          @click="bay--"
        >
          {{ t('info.yard.toBay', { n: Math.max(1, bay - 1) }) }}
        </TtButton>
        <TtButton
          icon-after="next"
          :disabled="bay >= block.bays"
          :aria-label="t('info.yard.bayLstp', { n: Math.min(block.bays, bay + 1) })"
          data-testid="tt-info-bay-next"
          @click="bay++"
        >
          {{ t('info.yard.toBay', { n: Math.min(block.bays, bay + 1) }) }}
        </TtButton>
      </div>
    </div>
    <div
      ref="bayView"
      class="bay-view"
    >
      <div
        class="cells"
        :style="{ gridTemplateColumns: `repeat(${block.rows}, minmax(0, 1fr))` }"
        @pointerleave="pointed = null"
      >
        <div
          v-for="(b, i) in cells"
          :key="i"
          class="cell"
          :class="b ? ['full', colour(b), mark(b)] : reeferBay ? [i < block.rows * (block.tiers - REEFER_MAX_TIERS) ? 'closed' : 'reefer'] : null"
          :title="b ? say(b) : undefined"
          @pointerenter="pointed = b?.id ?? null"
        >
          {{ by === 'dig' && b?.inWay ? b.inWay : '' }}
        </div>
        <span
          v-for="n in block.rows"
          :key="`row${n}`"
          class="note row-name"
        >{{ t('info.yard.row', { n }) }}</span>
      </div>
      <div
        class="counts"
        data-testid="tt-info-bay-counts"
      >
        <p>{{ t('info.yard.bayBoxes', { n: inBay.length }) }}</p>
        <p>{{ t('info.yard.bayWanted', { n: inBay.filter((b) => b.inWay !== null).length }) }}</p>
        <p>{{ t('info.yard.bayDig', { n: inBay.filter((b) => b.inWay).length }) }}</p>
        <p
          v-if="reeferBay"
          data-testid="tt-info-reefer-bay"
        >
          {{ t('info.yard.reeferBay', { n: REEFER_MAX_TIERS }) }}
        </p>
        <p class="note">
          <template v-if="by === 'dig'">
            {{ t('info.yard.bayNumbers') }}
          </template>
          {{ t('info.yard.bayBoth') }}
        </p>
      </div>
    </div>
  </section>
</template>

<style scoped src="./infoPage.css"></style>
<style scoped>
.key {
  display: flex;
  flex-wrap: wrap;
  gap: 0.2rem 0.9rem;
  margin: 0.5rem 0;
}

.ends {
  display: flex;
  justify-content: space-between;
  gap: 0.5rem;
  margin: 0 0 0.3rem 3.4rem;
}

.rows {
  display: grid;
  gap: 0.4rem;
}

.line {
  display: grid;
  grid-template-columns: 3rem minmax(0, 1fr);
  gap: 0.4rem;
  align-items: center;
}

svg {
  display: block;
  width: 100%;
  height: 2.7rem;
  border-bottom: 2px solid var(--tt-border-strong);
  cursor: pointer;
}

.box {
  fill: var(--box);
}

.box.pointed {
  stroke: var(--tt-text);
  stroke-width: 1.5px;
  vector-effect: non-scaling-stroke;
}

.box.over {
  stroke: var(--tt-text);
  stroke-dasharray: 3 2;
  stroke-width: 1.5px;
  vector-effect: non-scaling-stroke;
}

.bay {
  fill: none;
  stroke: var(--tt-text);
  stroke-width: 2px;
  vector-effect: non-scaling-stroke;
}

/* two lines kept free, so the page does not jump while the pointer moves */
.say {
  min-height: 2.8em;
  margin-top: 0.5rem;
  font-size: var(--tt-text-md);
  line-height: 1.4;
}

.end-on {
  margin-top: 0.75rem;
  padding-top: 0.75rem;
  border-top: 1px solid var(--tt-border);
}

.steps {
  display: flex;
  gap: 0.4rem;
}

.bay-view {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 9.5rem;
  gap: 1rem;
}

.cells {
  display: grid;
  gap: 4px;
  align-content: start;
}

.cell {
  display: grid;
  height: 2.1rem;
  border: 1px solid var(--tt-border);
  border-radius: 4px;
  font-weight: 700;
  place-items: center;
}

.cell.full {
  border-color: transparent;
  background: var(--box);
  color: var(--tt-box-text);
}

.cell.reefer {
  background: color-mix(in srgb, var(--tt-text) 12%, transparent);
}

.cell.closed {
  visibility: hidden;
}

.cell.pointed {
  outline: 2px solid var(--tt-text);
}

.cell.over {
  outline: 2px dashed var(--tt-text);
}

.row-name {
  font-size: 0.72rem;
  text-align: center;
}

.counts {
  display: grid;
  gap: 0.4rem;
  align-content: start;
  font-size: var(--tt-text-md);
}

@container info (max-width: 34rem) {
  .hint {
    display: none;
  }

  .bay-view {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
