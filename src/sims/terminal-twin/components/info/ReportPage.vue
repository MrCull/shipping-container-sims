<script setup lang="ts">
/** The Final report tab of the Dashboard: the report once the run has ended. */
import FinalReport from '../FinalReport.vue'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const store = useTwinStore()
</script>

<template>
  <div data-testid="tt-info-report">
    <FinalReport
      v-if="store.runEnded"
      embedded
    />
    <p
      v-else
      class="pending"
    >
      {{ t('dashboard.reportPending') }}
    </p>
  </div>
</template>

<style scoped>
.pending {
  color: var(--tt-text-muted);
}
</style>
