<script setup lang="ts">
/** The bay's work packages, in the side column of This bay. The row under the pointer is `focus`, so its cells can be outlined (#431). */
import TtIcon from '../ui/TtIcon.vue'
import type { PackageRow } from '../../modules/bayView'
import { t, type MessageKey } from '../../i18n/messages'

/** `crane`: the crane of all the packages, already named over the list; null: each row names its own. */
defineProps<{ packages: PackageRow[]; crane: string | null }>()
const emit = defineEmits<{ focus: [id: string | null] }>()

const pad2 = (n: number): string => String(n).padStart(2, '0')
const pct = (done: number, total: number): string => (total > 0 ? `${Math.round((100 * done) / total)}%` : '0%')

function tierText([from, to]: [number, number]): string {
  return from === to ? t('bayViewer.pkgTier', { tier: pad2(from) }) : t('bayViewer.pkgTiers', { from: pad2(from), to: pad2(to) })
}
</script>

<template>
  <p
    v-if="packages.length === 0"
    class="muted"
  >
    {{ t('bayViewer.noPackages') }}
  </p>
  <ul
    v-else
    class="packages"
    data-testid="tt-bay-packages"
  >
    <li
      v-for="p in packages"
      :key="p.id"
      class="pkg"
      :data-package="p.id"
      :data-status="p.status"
      @pointerenter="emit('focus', p.id)"
      @pointerleave="emit('focus', null)"
    >
      <TtIcon
        v-if="p.status === 'complete'"
        class="pkg-mark"
        name="check"
      />
      <span
        v-else
        class="pkg-mark dot"
      />
      <span class="pkg-kind">{{ t('bayViewer.pkgLine', { kind: t(`bayViewer.pkg.${p.kind}` as MessageKey), section: p.section === 'deck' ? t('bayViewer.deck') : t('bayViewer.hold') }) }}</span>
      <span
        v-if="p.total !== null"
        class="pkg-count"
      >{{ t('bayViewer.progress', { done: p.done ?? 0, total: p.total }) }}</span>
      <span class="pkg-meta">{{ [t(`bayViewer.pkgState.${p.status}` as MessageKey), ...(p.tiers ? [tierText(p.tiers)] : []), ...(crane ? [] : [p.stsId])].join(' · ') }}</span>
      <span
        v-if="p.total && p.status === 'active'"
        class="pkg-bar"
        :style="{ '--done': pct(p.done ?? 0, p.total) }"
      />
    </li>
  </ul>
</template>

<style scoped>
.muted {
  color: var(--tt-text-muted);
}

.packages {
  margin: 0.35rem 0 0;
  padding: 0;
  list-style: none;
}

.pkg {
  position: relative;
  display: grid;
  grid-template-columns: 1.1rem 1fr auto;
  align-items: baseline;
  column-gap: 0.45rem;
  padding: 0.4rem 0.5rem;
  border-radius: var(--tt-radius-sm);
}

.pkg:hover {
  background: var(--tt-control);
}

.pkg[data-status='active'] {
  background: var(--tt-surface-raised);
  box-shadow: inset 0 0 0 1px var(--bv-in-progress);
}

.pkg-mark {
  align-self: center;
  justify-self: center;
  color: var(--tt-success);
  stroke-width: 2.6;
}

.dot {
  box-sizing: border-box;
  width: 0.65rem;
  height: 0.65rem;
  border: 2px solid var(--tt-border-strong);
  border-radius: 50%;
}

.pkg[data-status='released'] .dot {
  border-color: var(--tt-accent);
}

.pkg[data-status='active'] .dot {
  background: var(--bv-in-progress);
  border-color: var(--bv-in-progress);
}

.pkg-kind {
  font-weight: 600;
}

.pkg[data-status='complete'] .pkg-kind {
  color: var(--tt-text-muted);
  font-weight: 500;
}

.pkg-count {
  font-variant-numeric: tabular-nums;
}

.pkg-meta {
  grid-column: 2 / -1;
  color: var(--tt-text-muted);
  font-size: var(--tt-text-xs);
}

.pkg-bar {
  grid-column: 2 / -1;
  height: 4px;
  margin: 0.35rem 0 0.15rem;
  border-radius: 2px;
  background: linear-gradient(to right, var(--bv-in-progress) var(--done), var(--tt-border) var(--done));
}
</style>
