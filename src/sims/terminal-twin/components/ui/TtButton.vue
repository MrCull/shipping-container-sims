<script setup lang="ts">
/** The skin's push button, with an optional icon before or after its label. An icon alone needs an `aria-label`. */
import TtIcon from './TtIcon.vue'

type IconName = InstanceType<typeof TtIcon>['$props']['name']

defineProps<{ icon?: IconName; iconAfter?: IconName }>()
</script>

<template>
  <button
    type="button"
    class="tt-button"
  >
    <TtIcon
      v-if="icon"
      :name="icon"
    />
    <slot />
    <TtIcon
      v-if="iconAfter"
      :name="iconAfter"
    />
  </button>
</template>

<style scoped>
.tt-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.35rem;
  min-width: 2.75rem;
  min-height: 2.75rem;
  padding: 0 0.85rem;
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-sm);
  background: var(--tt-control);
  color: var(--tt-text);
  font-size: var(--tt-text-md);
  font-weight: 500;
  white-space: nowrap;
}

.tt-button:hover:not(:disabled) {
  background: var(--tt-control-hover);
  border-color: var(--tt-border-strong);
}

.tt-button:disabled {
  opacity: 0.5;
}
</style>
