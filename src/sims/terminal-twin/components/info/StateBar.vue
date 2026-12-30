<script setup lang="ts">
/** How a stretch of time was split between states, as one bar; `legend` names the states under it, with their shares. */
import { computed } from 'vue'
import { shareOf } from '../../modules/infoPeriod'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

export interface BarState {
  id: string
  label: string
  /** Any unit: only the proportions count. */
  value: number
}

const props = defineProps<{ states: readonly BarState[]; legend?: 'names' | 'shares'; /** The states the legend names, by id; all by default. */ named?: readonly string[]; slim?: boolean; hideBar?: boolean }>()
const store = useTwinStore()

const share = (s: BarState): number => shareOf(props.states, s.id)
const text = (s: BarState): string => t('info.share', { label: s.label, share: store.fmt.number(share(s), 0) })
const inLegend = computed(() => (props.named ? props.states.filter((s) => props.named!.includes(s.id)) : props.states))
</script>

<template>
  <div>
    <div
      v-if="!hideBar"
      class="bar"
      :class="{ slim }"
      role="img"
      :aria-label="states.map(text).join(', ')"
    >
      <template
        v-for="s in states"
        :key="s.id"
      >
        <i
          v-if="s.value > 0"
          :class="`state-${s.id}`"
          :style="{ width: `${share(s)}%` }"
          :title="text(s)"
        />
      </template>
    </div>
    <ul
      v-if="legend"
      class="legend"
      :aria-hidden="!hideBar || undefined"
    >
      <li
        v-for="s in inLegend"
        :key="s.id"
      >
        <i
          class="dot"
          :class="`state-${s.id}`"
        />{{ legend === 'shares' ? text(s) : s.label }}
      </li>
    </ul>
  </div>
</template>

<style scoped src="./infoPage.css"></style>
<style scoped>
.bar {
  display: flex;
  gap: 1px;
  height: 1rem;
  overflow: hidden;
  border-radius: 5px;
}

.bar.slim {
  height: 0.75rem;
}

.bar i {
  height: 100%;
  background: var(--state);
}

.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem 1rem;
  margin: 0.6rem 0 0;
  padding: 0;
  list-style: none;
  color: var(--tt-text-muted);
  font-size: var(--tt-text-sm);
}

.legend li {
  display: flex;
  align-items: center;
  gap: 0.35rem;
}
</style>
