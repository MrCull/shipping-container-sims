<script setup lang="ts">
/** Tooltip of a cell of the bay viewer: its place and the box in it. Fixed at the pointer (client coordinates). `onKg`: the weight of the much lighter box it stands on. */
import { computed } from 'vue'
import type { BayCell } from '../../modules/bayView'
import { statusText } from '../../modules/bayText'
import { useTwinStore } from '../../store/twinStore'
import { t, type MessageKey } from '../../i18n/messages'

const props = defineProps<{ cell: BayCell; x: number; y: number; onKg?: number }>()
const store = useTwinStore()

const tipRows = computed(() => {
  const d = props.cell.details
  const rows: { label: string; value: string }[] = [
    { label: t('bayViewer.tip.location'), value: d.location },
    { label: t('bayViewer.tip.status'), value: statusText(d.status, store.bayPlan) },
  ]
  if (d.boxId) rows.push({ label: t('bayViewer.tip.container'), value: d.boxId })
  if (d.size) rows.push({ label: t('inspector.fact.size'), value: d.size })
  if (d.isoType) rows.push({ label: t('inspector.fact.isoType'), value: d.isoType })
  if (d.line) rows.push({ label: t('inspector.fact.line'), value: d.line })
  if (d.direction) rows.push({ label: t('inspector.fact.direction'), value: t(`inspector.direction.${d.direction}` as MessageKey) })
  if (d.pol) rows.push({ label: t('inspector.fact.pol'), value: d.pol })
  if (d.pod) rows.push({ label: t('inspector.fact.pod'), value: d.pod })
  if (d.grossKg !== undefined) rows.push({ label: t('inspector.fact.grossWeight'), value: t('inspector.kg', { n: store.fmt.number(d.grossKg, 0) }) })
  if (props.onKg !== undefined && d.grossKg !== undefined)
    rows.push({ label: t('bayViewer.tip.standsOn'), value: t('bayViewer.tip.lighterBox', { mass: store.fmt.mass(props.onKg / 1000), less: store.fmt.mass((d.grossKg - props.onKg) / 1000) }) })
  if (d.weightClass) rows.push({ label: t('inspector.fact.weightClass'), value: t(`inspector.weightClass.${d.weightClass}` as MessageKey) })
  if (d.full !== undefined) rows.push({ label: t('inspector.fact.load'), value: t(`inspector.load.${d.full ? 'full' : 'empty'}` as MessageKey) })
  if (d.emptyFor) rows.push({ label: t('bayViewer.tip.emptyFor'), value: [d.emptyFor.isoType ?? d.emptyFor.size, d.emptyFor.line].join(' · ') })
  return rows
})

const tipStyle = computed(() => {
  const x = Math.min(props.x + 14, window.innerWidth - 250)
  const y = Math.min(props.y + 14, window.innerHeight - 380)
  return { left: `${x}px`, top: `${y}px` }
})
</script>

<template>
  <div
    class="tip"
    data-testid="tt-bay-tooltip"
    :style="tipStyle"
  >
    <dl>
      <template
        v-for="r in tipRows"
        :key="r.label"
      >
        <dt>{{ r.label }}</dt>
        <dd>{{ r.value }}</dd>
      </template>
    </dl>
  </div>
</template>

<style scoped>
.tip {
  position: fixed;
  z-index: 20;
  min-width: 11rem;
  max-width: 16rem;
  padding: 0.55rem 0.7rem;
  border-radius: var(--tt-radius);
  border: 1px solid var(--tt-border-strong);
  background: var(--tt-surface-raised);
  box-shadow: var(--tt-shadow);
  pointer-events: none;
}

.tip dl {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 0.15rem 0.75rem;
  margin: 0;
}

.tip dt {
  color: var(--tt-text-muted);
}

.tip dd {
  margin: 0;
  font-variant-numeric: tabular-nums;
  word-break: break-word;
}
</style>
