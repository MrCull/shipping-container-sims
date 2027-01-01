<script setup lang="ts">
/** Copy run summary (#638): plain text to the clipboard, or a box to copy it from where the browser refuses. */
import { nextTick, ref } from 'vue'
import { runSummaryText, type RunFigures } from '../../modules/runFigures'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const props = defineProps<{ run: RunFigures }>()
const store = useTwinStore()
const copied = ref(false)
/** The text to copy by hand, after the clipboard refused. */
const byHand = ref<string | null>(null)
const box = ref<HTMLTextAreaElement | null>(null)

async function copy(): Promise<void> {
  const text = runSummaryText(props.run, store.fmt)
  copied.value = false
  byHand.value = null
  try {
    // no clipboard at all on a page without https
    await navigator.clipboard.writeText(text)
    copied.value = true
  } catch {
    byHand.value = text
    await nextTick()
    box.value?.focus()
    box.value?.select()
  }
}
</script>

<template>
  <div class="copy">
    <button
      type="button"
      class="export-btn"
      data-testid="tt-report-copy"
      @click="copy"
    >
      {{ t('report.copy') }}
    </button>
    <span
      class="muted"
      role="status"
      data-testid="tt-report-copied"
    >{{ copied ? t('report.copy.done') : byHand !== null ? t('report.copy.refused') : '' }}</span>
    <textarea
      v-if="byHand !== null"
      ref="box"
      readonly
      rows="10"
      :value="byHand"
      :aria-label="t('report.copy.title')"
      data-testid="tt-report-copy-text"
    />
  </div>
</template>

<style scoped src="./report.css"></style>

<style scoped>
.copy {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
  margin-bottom: 0.4rem;
}

textarea {
  width: 100%;
  box-sizing: border-box;
  border: 1px solid var(--tt-hairline);
  border-radius: 6px;
  background: var(--tt-control);
  color: var(--tt-text);
  font-family: var(--tt-font-mono);
  font-size: 0.72rem;
}
</style>
