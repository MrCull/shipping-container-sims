<script setup lang="ts">
/** Opens the guide at the part about these settings (#651), over the settings, which stay as they are. */
import TtIcon from '../ui/TtIcon.vue'
import type { GuideSection } from '../../modules/guideSections'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

defineProps<{ section: GuideSection }>()
const store = useTwinStore()
</script>

<template>
  <button
    type="button"
    class="guide-link"
    :data-testid="`tt-guide-link-${section}`"
    @click="store.setGuideOpen(true, section)"
  >
    <TtIcon name="book" /> {{ t(`setup.guide.${section}`) }}
  </button>
</template>

<style scoped>
.guide-link {
  display: inline-flex;
  align-items: center;
  align-self: flex-start;
  gap: 0.4rem;
  padding: 0.2rem 0;
  border: none;
  background: none;
  color: var(--tt-accent);
  cursor: pointer;
  font: inherit;
  font-size: var(--tt-text-sm);
}

.guide-link:hover {
  text-decoration: underline;
}

.guide-link:focus-visible {
  outline: none;
  border-radius: var(--tt-radius-sm);
  box-shadow: var(--tt-ring);
}

@media (pointer: coarse) {
  .guide-link {
    min-height: 2.5rem;
  }
}
</style>
