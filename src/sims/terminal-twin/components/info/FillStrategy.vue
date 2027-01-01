<script setup lang="ts">
/** How this run chooses a place for a box: read from its scenario, in words. */
import { computed } from 'vue'
import { strategies, type DigCounts } from '../../engine'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

defineProps<{ /** What keeping off active digs did; null with the setting off. */ digs: DigCounts | null; /** How well it keeps boxes on their own kind; shown only where that is what it tries. */ kinds: string | null }>()
const store = useTwinStore()

const FILLS = ['grouped', 'nearest-wtp', 'random'] as const
const DUGS = ['nearest-valid', 'min-future-rehandles'] as const
const known = <T extends string>(list: readonly T[], name: string): T | null => list.find((x) => x === name) ?? null
const strategyOf = (point: 'yardAllocation' | 'rehandleTarget'): string => store.config?.decisions?.points?.[point]?.strategy ?? strategies[point].default
const name = computed(() => strategyOf('yardAllocation'))
const fill = computed(() => known(FILLS, name.value))
const dug = computed(() => known(DUGS, strategyOf('rehandleTarget')))
const text = computed(() => [fill.value && t(`info.yard.strategyText.${fill.value}`), dug.value && t(`info.yard.dugText.${dug.value}`), t('info.yard.oneStrategy')].filter(Boolean).join(' '))
</script>

<template>
  <section
    class="card"
    data-testid="tt-info-strategy"
  >
    <h3>{{ t('info.yard.strategy', { name: fill ? t(`info.yard.strategy.${fill}`) : name }) }}</h3>
    <p class="prose">
      {{ text }}
    </p>
    <p
      v-if="digs && fill && fill !== 'random'"
      class="prose"
      data-testid="tt-info-digs"
    >
      {{ t('info.yard.digs', { moved: digs.moved, forced: digs.forced }) }}
    </p>
    <p
      v-if="kinds && fill === 'grouped'"
      class="prose"
      data-testid="tt-info-own-kind"
    >
      {{ kinds }}
    </p>
  </section>
</template>

<style scoped src="./infoPage.css"></style>
<style scoped>
.prose {
  max-width: 75ch;
  font-size: var(--tt-text-md);
  line-height: 1.5;
}

.prose + .prose {
  margin-top: 0.4rem;
}
</style>
