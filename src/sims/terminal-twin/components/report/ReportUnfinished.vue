<script setup lang="ts">
/** The final report's card of work left when the run stopped (#637), with the reason it stopped. */
import { computed } from 'vue'
import type { KpiReport } from '../../engine'
import { unfinishedWork } from '../../modules/unfinishedWork'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const props = defineProps<{ kpis: KpiReport; trucksLeaving: number; reason: string }>()
const store = useTwinStore()
const n = (v: number) => store.fmt.number(v, 0)

const rows = computed(() => {
  const left = unfinishedWork(props.kpis, props.trucksLeaving)
  const out = [{ id: 'ships', label: t('report.unfinished.ships'), value: n(left.ships) }]
  if (left.trains !== null) out.push({ id: 'trains', label: t('report.unfinished.trains'), value: n(left.trains) })
  if (left.trucks !== null) {
    out.push({ id: 'queued', label: t('report.unfinished.queued'), value: n(left.trucks.queued) })
    out.push({ id: 'past', label: t('report.unfinished.past'), value: n(left.trucks.past) })
  }
  return out
})
</script>

<template>
  <section
    class="card"
    data-testid="tt-report-unfinished"
  >
    <h3>{{ t('report.unfinished') }}</h3>
    <p class="muted">
      {{ reason }} {{ t('report.unfinished.note') }}
    </p>
    <dl class="kpis">
      <template
        v-for="r in rows"
        :key="r.id"
      >
        <dt>{{ r.label }}</dt>
        <dd :data-testid="`tt-report-unfinished-${r.id}`">
          {{ r.value }}
        </dd>
      </template>
    </dl>
  </section>
</template>

<style scoped src="./report.css"></style>
