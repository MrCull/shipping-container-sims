<script setup lang="ts" generic="Id extends string">
/**
 * A row of joined buttons with one chosen: tabs between pages (`pages`: the chosen one is the current page), or a choice
 * within a page such as a sort order.
 */
defineProps<{
  options: readonly { id: Id; label: string }[]
  modelValue: Id
  /** What the row chooses, for screen readers. */
  label: string
  pages?: boolean
  /** Each button's test id is this plus its own id. */
  testid?: string
}>()
const emit = defineEmits<{ 'update:modelValue': [id: Id] }>()
</script>

<template>
  <component
    :is="pages ? 'nav' : 'div'"
    class="tt-tabs"
    :role="pages ? undefined : 'group'"
    :aria-label="label"
  >
    <button
      v-for="o in options"
      :key="o.id"
      type="button"
      :class="{ active: o.id === modelValue }"
      :aria-current="pages && o.id === modelValue ? 'page' : undefined"
      :aria-pressed="pages ? undefined : o.id === modelValue"
      :data-testid="testid && `${testid}-${o.id}`"
      @click="emit('update:modelValue', o.id)"
    >
      {{ o.label }}
    </button>
  </component>
</template>

<style scoped>
.tt-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 3px;
  width: fit-content;
  max-width: 100%;
  padding: 3px;
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius);
  background: var(--tt-surface-sunken);
}

button {
  min-height: 2.4rem;
  padding: 0 0.85rem;
  border: 1px solid transparent;
  border-radius: var(--tt-radius-sm);
  background: transparent;
  color: var(--tt-text-muted);
  font-size: var(--tt-text-sm);
  font-weight: 550;
}

button:hover {
  background: var(--tt-control-hover);
  color: var(--tt-text);
}

button.active {
  border-color: var(--tt-accent-line);
  background: var(--tt-accent-soft);
  color: var(--tt-text);
}
</style>
