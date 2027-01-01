<script setup lang="ts">
/**
 * Every yard block as a bar: how many of its boxes the ships at the quay want, and how many of those need digging out. A bar
 * opens its block. With a block on show, the arrow at each end and the left and right arrow keys open the one beside it.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import TtIcon from '../ui/TtIcon.vue'
import TtTabs from '../ui/TtTabs.vue'
import { trainName } from '../../modules/trainText'
import { isTypingTarget } from '../../modules/shortcuts'
import type { YardBlock } from '../../modules/yardBlocks'
import { useInfoStore } from '../../store/infoStore'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const props = defineProps<{ blocks: readonly YardBlock[]; /** The block on show, or null for the whole yard. */ current: string | null; nextTrainId: string | null }>()
const info = useInfoStore()
const twin = useTwinStore()

/** Whose boxes the bars show: the ships' at the quay, or the trains'. */
const picked = ref<'ships' | 'trains'>('ships')
const who = computed(() => (props.nextTrainId === null ? 'ships' : picked.value))
const options = (['ships', 'trains'] as const).map((id) => ({ id, label: t(`info.yard.stripFor.${id}`) }))
const bar = (b: YardBlock) => (who.value === 'ships' ? { dig: b.toDig, clear: b.wanted - b.toDig, later: 0, count: t('info.yard.ofWanted', { n: b.toDig, of: b.wanted }) } : { dig: b.trainToDig, clear: b.forTrain - b.trainToDig, later: b.forLaterTrains, count: t('info.yard.stripTrains', { n: b.forTrain, later: b.forLaterTrains }) })
const most = computed(() => Math.max(1, ...props.blocks.map((b) => bar(b).dig + bar(b).clear + bar(b).later)))
/** Room above the bars for the most cranes that wait for one block (a line each), never less than two, so the bars rarely move. */
const waitingLines = computed(() => Math.max(2, ...props.blocks.map((b) => b.waitingSts.length)))
const at = computed(() => props.blocks.findIndex((b) => b.id === props.current))
const beside = (by: number): string => props.blocks[(at.value + by + props.blocks.length) % props.blocks.length].id
const open = (id: string): void => info.open({ page: 'block', id })
const height = (n: number): string => `${(100 * n) / most.value}%`
const label = (b: YardBlock): string => {
  if (who.value === 'trains') return t('info.yard.stripBlockTrains', { id: b.id, n: b.forTrain, dig: b.trainToDig, later: b.forLaterTrains })
  const text = t('info.yard.stripBlock', { id: b.id, n: b.toDig, of: b.wanted })
  return b.waitingSts.length > 0 ? t('info.yard.stripWaiting', { text, cranes: b.waitingSts.join(', ') }) : text
}

/** Before the twin's own shortcuts, where the arrow keys move the camera behind this window. */
function onKey(e: KeyboardEvent): void {
  if (props.current === null || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
  if (isTypingTarget(e.target) || twin.helpOpen || twin.guideOpen || twin.savesOpen) return
  e.preventDefault()
  e.stopImmediatePropagation()
  open(beside(e.key === 'ArrowLeft' ? -1 : 1))
}

/** Where they do not all fit, the one on show stays in sight. */
const bars = ref<HTMLElement | null>(null)
watch(
  () => props.current,
  async () => {
    await nextTick()
    const shown = bars.value?.querySelector<HTMLElement>('[aria-current]')
    if (bars.value && shown) bars.value.scrollLeft = shown.offsetLeft - (bars.value.clientWidth - shown.offsetWidth) / 2
  },
  { immediate: true },
)
onMounted(() => window.addEventListener('keydown', onKey, true))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey, true))
</script>

<template>
  <nav
    class="card"
    :aria-label="t('info.yard.strip')"
    data-testid="tt-info-block-strip"
  >
    <div class="title">
      <h3>{{ t(nextTrainId === null ? 'info.yard.stripTitle' : 'info.yard.stripTitleAll') }}</h3>
      <TtTabs
        v-if="nextTrainId !== null"
        v-model="picked"
        :options="options"
        :label="t('info.yard.stripTitleAll')"
        testid="tt-info-strip-for"
      />
    </div>
    <p
      class="note key"
      data-testid="tt-info-strip-key"
    >
      <span><i class="swatch box-dig-3" />{{ t('info.yard.stripDig') }}</span>
      <span v-if="who === 'ships'"><i class="swatch box-clear" />{{ t('info.yard.stripClear') }}</span>
      <template v-else>
        <span><i class="swatch box-by-train" />{{ t('info.yard.stripTrain', { train: trainName(nextTrainId!, twin.config!) }) }}</span>
        <span><i class="swatch box-by-later" />{{ t('info.yard.key.later') }}</span>
      </template>
      <span v-if="who === 'ships'"><b class="crane">{{ t('info.yard.stripCrane') }}</b> {{ t('info.yard.stripNote') }}</span>
    </p>
    <div
      class="strip"
      :class="{ steps: current !== null }"
    >
      <button
        v-if="current !== null"
        type="button"
        class="arrow"
        :aria-label="t('info.yard.prevBlock', { id: beside(-1) })"
        data-testid="tt-info-prev-block"
        @click="open(beside(-1))"
      >
        <TtIcon name="prev" />{{ beside(-1) }}
      </button>
      <div
        ref="bars"
        class="bars"
        :style="{ '--waiting-lines': waitingLines }"
      >
        <button
          v-for="b in blocks"
          :key="b.id"
          type="button"
          class="block"
          :aria-current="b.id === current ? 'page' : undefined"
          :aria-label="label(b)"
          :title="label(b)"
          :data-testid="`tt-info-block-${b.id}`"
          @click="open(b.id)"
        >
          <span class="waiting">{{ who === 'ships' ? b.waitingSts.join(' ') : '' }}</span>
          <span class="bar">
            <i
              class="box-dig-3"
              :style="{ height: height(bar(b).dig) }"
            />
            <i
              :class="who === 'ships' ? 'box-clear' : 'box-by-train'"
              :style="{ height: height(bar(b).clear) }"
            />
            <i
              class="box-by-later"
              :style="{ height: height(bar(b).later) }"
            />
          </span>
          <b>{{ b.id }}</b>
          <span class="count">{{ bar(b).count }}</span>
        </button>
      </div>
      <button
        v-if="current !== null"
        type="button"
        class="arrow"
        :aria-label="t('info.yard.nextBlock', { id: beside(1) })"
        data-testid="tt-info-next-block"
        @click="open(beside(1))"
      >
        <TtIcon name="next" />{{ beside(1) }}
      </button>
    </div>
    <p class="note below">
      {{ t(who === 'ships' ? 'info.yard.stripCount' : 'info.yard.stripCountTrains') }}
    </p>
  </nav>
</template>

<style scoped src="./infoPage.css"></style>
<style scoped>
.strip {
  display: grid;
  gap: 0.6rem;
}

.steps {
  grid-template-columns: 4rem minmax(0, 1fr) 4rem;
}

.crane {
  color: var(--tt-danger);
}

.count {
  color: var(--tt-text-muted);
  font-size: 0.72rem;
}

.arrow {
  display: grid;
  gap: 0.25rem;
  align-content: center;
  justify-items: center;
  min-height: 2.75rem;
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-sm);
  background: var(--tt-control);
  color: var(--tt-text);
  font: inherit;
  font-size: var(--tt-text-sm);
  font-weight: 600;
}

.arrow:hover {
  background: var(--tt-control-hover);
}

.bars {
  position: relative;
  display: grid;
  overflow-x: auto;
  grid-auto-flow: column;
  grid-auto-columns: minmax(2.4rem, 1fr);
  gap: 0.25rem;
}

.block {
  display: grid;
  align-content: start;
  min-width: 0;
  padding: 0;
  border: 0;
  background: none;
  color: var(--tt-text);
  font: inherit;
  font-size: var(--tt-text-sm);
}

/* the waiting quay cranes, by name, a line each */
.waiting {
  display: grid;
  height: calc(var(--waiting-lines) * 1.1em + 0.6rem);
  color: var(--tt-danger);
  font-size: 0.72rem;
  font-weight: 650;
  line-height: 1.1;
  align-content: end;
  justify-items: center;
}

.bar {
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  height: 5rem;
  padding: 3px;
  border: 2px solid transparent;
  border-bottom-color: var(--tt-border-strong);
}

.bar i {
  display: block;
  background: var(--box);
}

.bar i:first-child {
  border-radius: 3px 3px 0 0;
}

.block b {
  margin-top: 0.2rem;
  border-radius: 5px;
  font-weight: 550;
}

.block:hover .bar {
  background: var(--tt-control-hover);
}

.block[aria-current] .bar {
  border-color: var(--tt-accent);
  border-radius: 5px;
}

.block[aria-current] b {
  background: var(--tt-accent-soft);
  color: var(--tt-accent);
}

.key {
  display: flex;
  flex-wrap: wrap;
  gap: 0.2rem 0.9rem;
  margin-bottom: 0.3rem;
}

@container info (max-width: 34rem) {
  .steps {
    grid-template-columns: 1fr 1fr;
  }

  .bars {
    grid-column: 1 / -1;
    grid-row: 1;
  }

  .arrow {
    grid-auto-flow: column;
  }
}
</style>
