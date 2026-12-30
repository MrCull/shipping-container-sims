<script setup lang="ts">
/**
 * The Charts tab of the Dashboard, which is a separate chunk fetched on first open (the 3D view and the other pages never
 * pay for it). While the chunk loads it shows a status line; if the fetch fails it shows the
 * error with a Retry button, so the tab never appears to do nothing.
 */
import { onMounted } from 'vue'
import { createLazyComponent } from '../modules/lazyComponent'
import type { DashboardData } from '../worker/protocol'
import { t } from '../i18n/messages'

defineProps<{ data: DashboardData }>()
const lazy = createLazyComponent(() => import('./ChartsTab.vue'))
const { state, error, component } = lazy

onMounted(() => void lazy.load())
</script>

<template>
  <component
    :is="component"
    v-if="state === 'ready' && component"
    :data="data"
  />
  <p
    v-else-if="state === 'error'"
    class="msg"
    role="alert"
    data-testid="tt-dashboard-error"
  >
    {{ t('dashboard.tabLoadFailed', { error }) }}
    <button
      class="retry"
      data-testid="tt-dashboard-retry"
      @click="lazy.load()"
    >
      {{ t('dashboard.retry') }}
    </button>
  </p>
  <p
    v-else
    class="msg"
    role="status"
    data-testid="tt-dashboard-loading"
  >
    {{ t('dashboard.loadingTab') }}
  </p>
</template>

<style scoped>
.msg {
  padding: 1rem 0;
  color: var(--tt-text-muted);
  font-size: 0.9rem;
}

.retry {
  margin-left: 0.75rem;
  padding: 0.3rem 0.8rem;
  border: 1px solid var(--tt-hairline);
  border-radius: 6px;
  background: var(--tt-control);
  color: var(--tt-text);
  cursor: pointer;
  font: inherit;
}

.retry:hover {
  background: var(--tt-surface-hover);
}
</style>
