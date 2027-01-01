<script setup lang="ts">
/** A line of the guide: plain text, bold, keys and names in code, and links. */
import type { GuideSpan } from '../../modules/guideText'

defineProps<{ spans: GuideSpan[] }>()
const emit = defineEmits<{ go: [id: string] }>()
</script>

<template>
  <template
    v-for="(s, i) in spans"
    :key="i"
  >
    <strong v-if="s.kind === 'bold'">{{ s.text }}</strong>
    <code v-else-if="s.kind === 'code'">{{ s.text }}</code>
    <a
      v-else-if="s.href?.startsWith('#')"
      :href="s.href"
      @click.prevent="emit('go', s.href.slice(1))"
    >{{ s.text }}</a>
    <a
      v-else-if="s.href"
      :href="s.href"
      target="_blank"
      rel="noopener"
    >{{ s.text }}</a>
    <!-- v-text: a line break round the text would show as a space before the next comma -->
    <span
      v-else
      v-text="s.text"
    />
  </template>
</template>

<style scoped>
code {
  padding: 0.08em 0.35em;
  background: var(--tt-surface-sunken);
  border: 1px solid var(--tt-border);
  border-radius: 4px;
  font-family: var(--tt-font-mono);
  font-size: 0.9em;
}

a {
  color: var(--tt-accent);
}
</style>
