<script setup lang="ts">
/** A count for each of the last whole hours, oldest on the left, with its number over every bar; null is a gap: no work that hour. */
import { computed } from 'vue'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const props = defineProps<{ values: readonly (number | null)[]; label: string; /** A `.state-*` of `skin.css` for the bars, instead of moving boxes. */ state?: string }>()
const store = useTwinStore()
const top = computed(() => Math.max(1, ...props.values.map((v) => v ?? 0)))
const text = (n: number | null): string => (n === null ? t('info.noWork') : store.fmt.number(n, 0))
</script>

<template>
  <div :style="{ maxWidth: `${values.length * 5}rem` }">
    <div
      class="bars"
      role="img"
      :aria-label="t('info.hourly', { label, values: values.map(text).join(', ') })"
    >
      <div
        v-for="(v, i) in values"
        :key="values.length - i"
      >
        <template v-if="v !== null">
          {{ text(v) }}<i
            :class="`state-${state ?? 'move'}`"
            :style="{ height: `${(100 * v) / top}%` }"
          />
        </template>
        <i
          v-else
          class="gap state-idle"
          :title="text(v)"
        />
      </div>
    </div>
    <p class="axis">
      <span>{{ store.displayTime < 3600 ? t('info.start') : t('info.hoursAgo', { n: values.length }) }}</span><span>{{ t('info.now') }}</span>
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
  background: var(--state);
}

.bars .gap {
  height: 100%;
  background: var(--state);
  opacity: 0.6;
  grid-row: 1 / -1;
}

.axis {
  display: flex;
  justify-content: space-between;
  margin: 0.2rem 0 0;
  color: var(--tt-text-muted);
  font-size: var(--tt-text-sm);
}
</style>
