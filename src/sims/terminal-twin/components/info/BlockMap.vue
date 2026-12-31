<script setup lang="ts">
/** Every block of the yard from above, the WSTP at the top: a square per stack. A bay opens on its block's page, end on. */
import { computed, ref } from 'vue'
import InfoLink from './InfoLink.vue'
import TtTabs from '../ui/TtTabs.vue'
import { boxesInBay, reeferPlaces, stacksOf, type YardBlock, type YardStack } from '../../modules/yardBlocks'
import { BOX_COLOURS, boxClass, boxKey, type BoxColour } from '../../modules/yardBoxColours'
import { useInfoStore } from '../../store/infoStore'
import { t } from '../../i18n/messages'

const props = defineProps<{ blocks: readonly YardBlock[]; nowS: number; nextTrainId: string | null }>()
const info = useInfoStore()

const by = ref<BoxColour>('dig')
const colours = BOX_COLOURS.map((id) => ({ id, label: t(`info.yard.colour.${id}`) }))
const key = computed(() => boxKey(by.value, Math.max(...props.blocks.map((b) => b.tiers)), props.nextTrainId !== null))
const plans = computed(() => props.blocks.map((block) => ({ block, stacks: stacksOf(block, props.nextTrainId), reefers: reeferPlaces(block) })))
/** The box of a stack that a colouring is about. */
const colour = (s: YardStack): string => `box-${boxClass(by.value, by.value === 'dig' ? s.worst : by.value === 'age' ? s.oldest : by.value === 'leaves' ? s.leaving : s.top, props.nowS, props.nextTrainId)}`

const pointed = ref<{ id: string; bay: number } | null>(null)
const says = computed((): string => {
  const block = props.blocks.find((b) => b.id === pointed.value?.id)
  if (!block || !pointed.value) return t('info.yard.mapPoint')
  const boxes = boxesInBay(block, pointed.value.bay)
  return t('info.yard.mapBay', { id: block.id, bay: pointed.value.bay, of: block.bays, n: boxes.length, wanted: boxes.filter((b) => b.inWay !== null).length, dig: boxes.filter((b) => b.inWay).length })
})
function bayAt(e: MouseEvent, block: YardBlock): number {
  const r = (e.currentTarget as Element).getBoundingClientRect()
  return Math.min(block.bays, Math.max(1, Math.ceil((block.bays * (e.clientY - r.top)) / Math.max(1, r.height))))
}
</script>

<template>
  <section
    class="card"
    data-testid="tt-info-map"
  >
    <div class="title">
      <h3>{{ t('info.yard.above') }}</h3>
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
    <p
      class="says"
      data-testid="tt-info-map-says"
    >
      {{ says }}
    </p>
    <div
      class="plans"
      @pointerleave="pointed = null"
    >
      <div
        v-for="{ block, stacks, reefers } in plans"
        :key="block.id"
        class="plan"
      >
        <InfoLink :to="{ page: 'block', id: block.id }">
          {{ block.id }}
        </InfoLink>
        <svg
          :viewBox="`0 0 ${block.rows * 10} ${block.bays * 10}`"
          preserveAspectRatio="none"
          role="img"
          :aria-label="t('info.yard.mapLabel', { id: block.id })"
          :data-testid="`tt-info-map-${block.id}`"
          @pointermove="pointed = { id: block.id, bay: bayAt($event, block) }"
          @click="info.open({ page: 'block', id: block.id, bay: bayAt($event, block) })"
        >
          <template v-if="reefers">
            <rect
              class="reefer-places"
              x="0"
              :y="(reefers.firstBay - 1) * 10"
              :width="block.rows * 10"
              :height="(block.bays - reefers.firstBay + 1) * 10"
            />
            <rect
              v-for="after in reefers.racksAfter"
              :key="`rack${after}`"
              class="rack"
              x="0"
              :y="after * 10 - 1.5"
              :width="block.rows * 10"
              height="3"
            />
          </template>
          <rect
            v-for="s in stacks"
            :key="`${s.bay}:${s.row}`"
            class="box"
            :class="colour(s)"
            :x="(s.row - 1) * 10 + 0.6"
            :y="(s.bay - 1) * 10 + 0.6"
            width="8.8"
            :height="s.span * 10 - 1.2"
          />
          <rect
            v-if="pointed?.id === block.id"
            class="bay"
            x="0"
            :y="(pointed.bay - 1) * 10"
            :width="block.rows * 10"
            height="10"
          />
        </svg>
      </div>
    </div>
    <p class="note below">
      {{ t('info.yard.aboveNote') }} <template v-if="plans.some((p) => p.reefers)">
        {{ t('info.yard.reeferPlaces') }}
      </template> {{ t(`info.yard.aboveStack.${by}`) }}
    </p>
  </section>
</template>

<style scoped src="./infoPage.css"></style>
<style scoped>
.key {
  display: flex;
  flex-wrap: wrap;
  gap: 0.2rem 0.9rem;
}

.says {
  margin: 0.4rem 0;
  font-size: var(--tt-text-md);
}

.plans {
  display: grid;
  overflow-x: auto;
  grid-auto-flow: column;
  grid-auto-columns: minmax(2.4rem, 1fr);
  gap: 0.25rem;
}

.plan {
  display: grid;
  gap: 0.2rem;
  justify-items: center;
  font-size: var(--tt-text-sm);
  font-weight: 600;
}

svg {
  display: block;
  width: 100%;
  height: 28rem;
  border-radius: 3px;
  background: var(--tt-surface-sunken);
  cursor: pointer;
}

.box {
  fill: var(--box);
}

.bay {
  fill: none;
  stroke: var(--tt-text);
  stroke-width: 2px;
  vector-effect: non-scaling-stroke;
}
</style>
