<script setup lang="ts">
/** A small button for every machine of a type, coloured and labelled by what it is doing now. */
import { nextTick, ref, watch } from 'vue'
import { useInfoStore } from '../../store/infoStore'
import { t } from '../../i18n/messages'

const props = defineProps<{ machines: readonly { id: string; state: string; stateLabel: string; /** Both default to the id: on the button its number. */ name?: string; short?: string }[]; /** The machine on show. */ current?: string; label: string; /** Filled with the colour of the state, in a grid, instead of a square beside the number. */ tiles?: boolean; /** Two rows instead, in pairs from the top down; they slide sideways where they do not fit. */ pairs?: boolean }>()
const info = useInfoStore()
/** "107" for STS107: the type is in the title above. */
const short = (id: string): string => /\d+$/.exec(id)?.[0] ?? id

const root = ref<HTMLElement | null>(null)
watch(
  () => props.current,
  async () => {
    await nextTick()
    const nav = root.value
    const chip = nav?.querySelector<HTMLElement>('[aria-current]')
    if (nav && chip) nav.scrollLeft = chip.offsetLeft - (nav.clientWidth - chip.offsetWidth) / 2
  },
  { immediate: true },
)
</script>

<template>
  <nav
    ref="root"
    class="chips"
    :class="{ pairs, tiles }"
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
      :class="tiles && `state-${m.state}`"
      @click="info.open({ page: 'machine', id: m.id })"
    >
      <i
        v-if="!tiles"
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

.chips.pairs {
  position: relative;
  display: grid;
  overflow-x: auto;
  grid-template-rows: repeat(2, auto);
  grid-auto-flow: column;
  grid-auto-columns: minmax(4.1rem, 1fr);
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

.chips.pairs button {
  padding: 0 0.3rem;
}

.chips button:hover {
  border-color: var(--tt-border-strong);
}

.chips.tiles {
  display: grid;
  grid-template-columns: repeat(8, minmax(0, 1fr)); /* even, so that the two cranes of a yard block stay side by side */
}

@container info (min-width: 34.01rem) and (max-width: 55.99rem) {
  .chips.tiles {
    grid-template-columns: repeat(16, minmax(0, 1fr));
  }
}

.chips.tiles button {
  min-width: 0;
  padding: 0;
  border-radius: var(--tt-radius-sm);
  background: var(--state);
  color: var(--on-state);
}

.chips.tiles button:hover {
  border-color: var(--tt-text);
}

.chips [aria-current] {
  border-color: var(--tt-accent);
  background: var(--tt-accent-soft);
  box-shadow: inset 0 0 0 1px var(--tt-accent);
}
</style>
