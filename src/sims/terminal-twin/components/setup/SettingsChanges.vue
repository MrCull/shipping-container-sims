<script setup lang="ts">
/** The settings that differ from the scenario as shipped (#636), above every tab of the settings. Read-only. */
import { computed } from 'vue'
import { useSetupDraft } from '../../composables/useSetupDraft'
import { useTwinStore } from '../../store/twinStore'
import { t, tCount } from '../../i18n/messages'

const d = useSetupDraft()
const store = useTwinStore()
const count = computed(() => d.changes.reduce((n, g) => n + g.changes.length, 0))
/** Seed and start are not part of the edits that Undo changes takes back: they are named apart. */
const seedDiffers = computed(() => d.shippedSeed !== null && d.seed !== d.shippedSeed)
const seedText = computed(() => t(!seedDiffers.value ? 'setup.changes.seed' : 'setup.changes.seedOwn', { seed: String(d.seed), own: String(d.shippedSeed) }))
const startText = computed(() => {
  const own = store.fmt.dateTime(d.shippedStart)
  return d.startDate && Math.abs(d.startDate.getTime() - d.shippedStart.getTime()) >= 60_000 ? t('setup.changes.start', { own: `${own.date} ${own.time}` }) : ''
})
</script>

<template>
  <details
    v-if="d.edited || seedDiffers || startText"
    class="changes"
    data-testid="tt-setup-changes"
  >
    <summary>{{ count === 0 ? t(seedDiffers || startText ? 'setup.changes.seedOnly' : 'setup.changes.none') : tCount('setup.changes.title', count, { n: store.fmt.number(count, 0) }) }}</summary>
    <div class="list">
      <section
        v-for="(g, i) in d.changes"
        :key="i"
      >
        <h4>{{ g.title }}</h4>
        <ul>
          <li
            v-for="c in g.changes"
            :key="c.label"
          >
            {{ t('setup.changes.line', { label: c.label }) }} <del>{{ c.from }}</del> <ins>{{ c.to }}</ins>
          </li>
        </ul>
      </section>
    </div>
    <p data-testid="tt-setup-changes-seed">
      {{ seedText }} {{ startText }}
    </p>
  </details>
</template>

<style scoped>
.changes {
  margin-bottom: 0.9rem;
  padding: 0.5rem 0.75rem;
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-sm);
  background: var(--tt-surface-sunken);
  font-size: 0.82rem;
}

summary {
  cursor: pointer;
  font-weight: 600;
}

.list {
  display: grid;
  gap: 0.5rem;
  max-height: 16rem;
  margin-top: 0.5rem;
  overflow-y: auto;
}

h4 {
  margin: 0;
  color: var(--tt-text-muted);
  font-size: 0.78rem;
  font-weight: 600;
}

ul {
  margin: 0;
  padding-left: 1.1rem;
}

del {
  color: var(--tt-text-muted);
}

ins {
  font-weight: 600;
  text-decoration: none;
}

/* what the strike-through says, for a list read without it */
ins::before {
  content: '→ ';
}

p {
  margin: 0.5rem 0 0;
  color: var(--tt-text-muted);
}
</style>
