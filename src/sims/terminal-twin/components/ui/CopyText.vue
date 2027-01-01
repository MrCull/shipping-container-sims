<script setup lang="ts">
/** A button that copies a text, or a box to copy it from where the browser refuses. The text is made on the press. */
import { nextTick, ref } from 'vue'
import { t } from '../../i18n/messages'

const props = defineProps<{ label: string; boxLabel: string; text: () => string; testid: string }>()
const copied = ref(false)
/** The text to copy by hand, after the clipboard refused. */
const byHand = ref<string | null>(null)
const box = ref<HTMLTextAreaElement | null>(null)

async function copy(): Promise<void> {
  const text = props.text()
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
      :data-testid="testid"
      @click="copy"
    >
      {{ label }}
    </button>
    <span
      class="said"
      role="status"
      :data-testid="`${testid}-said`"
    >{{ copied ? t('copy.done') : byHand !== null ? t('copy.refused') : '' }}</span>
    <textarea
      v-if="byHand !== null"
      ref="box"
      readonly
      rows="10"
      :value="byHand"
      :aria-label="boxLabel"
      :data-testid="`${testid}-text`"
    />
  </div>
</template>

<style scoped>
.copy {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
}

button {
  padding: 0.3rem 0.6rem;
  border: 1px solid var(--tt-hairline);
  border-radius: 6px;
  background: var(--tt-control);
  color: var(--tt-text);
  cursor: pointer;
  font: inherit;
}

button:hover {
  background: var(--tt-surface-hover);
}

.said {
  color: var(--tt-text-muted);
  font-size: 0.8rem;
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

@media (pointer: coarse) {
  button {
    min-height: 2.5rem;
  }
}
</style>
