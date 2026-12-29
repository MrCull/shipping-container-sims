<script setup lang="ts">
/** A count for each of the last whole hours, oldest on the left, with its number over every bar. */
import { computed } from 'vue'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const props = defineProps<{ values: readonly number[]; label: string }>()
const store = useTwinStore()
const top = computed(() => Math.max(1, ...props.values))
const text = (n: number): string => store.fmt.number(n, 0)
</script>

<template>
  <div>
    <div
      class="bars"
      role="img"
      :aria-label="t('info.hourly', { label, values: values.map(text).join(', ') })"
    >
      <div
        v-for="(v, i) in values"
        :key="values.length - i"
      >
        {{ text(v) }}<i :style="{ height: `${(100 * v) / top}%` }" />
      </div>
    </div>
    <p class="axis">
      <span>{{ t('info.hoursAgo', { n: values.length }) }}</span><span>{{ t('info.now') }}</span>
    </p>
  </div>
</template>

<style scoped>
.bars {
  display: flex;
  gap: 4px;
  height: 6.5rem;
}

.bars div {
  display: grid;
  flex: 1;
  max-width: 5rem;
  height: 100%;
  font-size: var(--tt-text-sm);
  text-align: center;
  align-items: end;
  grid-template-rows: auto minmax(0, 1fr);
}

.bars i {
  display: block;
  min-height: 1px;
  border-radius: 3px 3px 0 0;
  background: var(--tt-state-move);
}

.axis {
  display: flex;
  justify-content: space-between;
  margin: 0.2rem 0 0;
  color: var(--tt-text-muted);
  font-size: var(--tt-text-sm);
}
</style>
