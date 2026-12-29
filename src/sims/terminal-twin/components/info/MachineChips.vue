<script setup lang="ts">
/** A small button for every machine of a type, coloured and labelled by what it is doing now. */
import { useInfoStore } from '../../store/infoStore'
import { t } from '../../i18n/messages'

defineProps<{ machines: readonly { id: string; state: string; stateLabel: string; /** Both default to the id: on the button its number. */ name?: string; short?: string }[]; current: string; label: string }>()
const info = useInfoStore()
/** "107" for STS107: the type is in the title above. */
const short = (id: string): string => /\d+$/.exec(id)?.[0] ?? id
</script>

<template>
  <nav
    class="chips"
    :aria-label="label"
  >
    <button
      v-for="m in machines"
      :key="m.id"
      type="button"
      :aria-current="m.id === current ? 'page' : undefined"
      :aria-label="t('info.chip', { id: m.name ?? m.id, state: m.stateLabel })"
      :title="t('info.chip', { id: m.name ?? m.id, state: m.stateLabel })"
      :data-testid="`tt-info-chip-${m.id}`"
      @click="info.open({ page: 'machine', id: m.id })"
    >
      <i
        class="dot"
        :class="`state-${m.state}`"
      />{{ m.short ?? short(m.id) }}
    </button>
  </nav>
</template>

<style scoped src="./infoPage.css"></style>
<style scoped>
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
}

.chips button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.35rem;
  min-width: 2.75rem;
  min-height: 2.4rem;
  padding: 0 0.6rem;
  border: 1px solid var(--tt-border);
  border-radius: 99px;
  background: var(--tt-surface-raised);
  color: var(--tt-text);
  font-size: var(--tt-text-sm);
  font-weight: 550;
}

.chips button:hover {
  border-color: var(--tt-border-strong);
}

.chips [aria-current] {
  border-color: var(--tt-accent);
  background: var(--tt-accent-soft);
  box-shadow: inset 0 0 0 1px var(--tt-accent);
}
</style>
