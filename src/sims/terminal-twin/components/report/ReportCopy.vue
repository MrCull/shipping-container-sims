<script setup lang="ts">
/** Copy run summary (#638), as plain text. */
import CopyText from '../ui/CopyText.vue'
import { runSummaryText, type RunFigures } from '../../modules/runFigures'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const props = defineProps<{ run: RunFigures }>()
const store = useTwinStore()
</script>

<template>
  <CopyText
    class="copy"
    :label="t('report.copy')"
    :box-label="t('report.copy.title')"
    :text="() => runSummaryText(props.run, store.fmt)"
    testid="tt-report-copy"
  />
</template>

<style scoped>
.copy {
  margin-bottom: 0.4rem;
}
</style>
