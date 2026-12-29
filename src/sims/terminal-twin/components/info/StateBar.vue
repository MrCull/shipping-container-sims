<script setup lang="ts">
/** How a stretch of time was split between states, as one bar; `legend` names the states under it, with their shares. */
import { computed } from 'vue'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

export interface BarState {
  id: string
  label: string
  /** Any unit: only the proportions count. */
  value: number
}

const props = defineProps<{ states: readonly BarState[]; legend?: 'names' | 'shares'; slim?: boolean; hideBar?: boolean }>()
const store = useTwinStore()

const total = computed(() => props.states.reduce((n, s) => n + s.value, 0))
const share = (s: BarState): number => (total.value > 0 ? (100 * s.value) / total.value : 0)
const named = (s: BarState): string => t('info.share', { label: s.label, share: store.fmt.number(share(s), 0) })
</script>

<template>
  <div>
    <div
      v-if="!hideBar"
      class="bar"
      :class="{ slim }"
      role="img"
      :aria-label="states.map(named).join(', ')"
    >
      <template
        v-for="s in states"
        :key="s.id"
      >
        <i
          v-if="s.value > 0"
          :class="`state-${s.id}`"
          :style="{ width: `${share(s)}%` }"
          :title="named(s)"
        />
      </template>
    </div>
    <ul
      v-if="legend"
      class="legend"
      :aria-hidden="!hideBar || undefined"
    >
      <li
        v-for="s in states"
        :key="s.id"
      >
        <i
          class="dot"
          :class="`state-${s.id}`"
        />{{ legend === 'shares' ? named(s) : s.label }}
      </li>
    </ul>
  </div>
</template>

<style scoped src="./infoPage.css"></style>
<style scoped>
.bar {
  display: flex;
  gap: 1px;
  height: 1.25rem;
  overflow: hidden;
  border-radius: 5px;
  background: var(--tt-surface-sunken);
}

.bar.slim {
  height: 1.1rem;
}

.bar i {
  height: 100%;
  background: var(--state);
}

.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem 0.9rem;
  margin: 0.4rem 0 0;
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
