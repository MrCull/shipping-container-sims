<script setup lang="ts">
/** The final report's card of how far the shuttle carriers drove empty (#647). */
import { computed } from 'vue'
import { kpiFormat } from '../../modules/kpiStrip'
import type { ShuttleTravel } from '../../modules/shuttleTravel'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const props = defineProps<{ travel: ShuttleTravel }>()
const store = useTwinStore()

const rows = computed(() => {
  const { emptyM, trips, perTripM, meanEmptyShare } = props.travel
  const fmt = store.fmt
  const none = t('unit.none')
  return [
    { id: 'empty', label: t('report.shuttles.empty'), value: fmt.length(emptyM) },
    { id: 'trips', label: t('report.shuttles.trips'), value: fmt.number(trips, 0) },
    { id: 'perTrip', label: t('report.shuttles.perTrip'), value: perTripM === null ? none : fmt.length(perTripM) },
    { id: 'share', label: t('report.shuttles.share'), value: meanEmptyShare === null ? none : kpiFormat.pct(fmt, meanEmptyShare * 100) },
  ]
})
</script>

<template>
  <section
    class="card"
    data-testid="tt-report-shuttles"
  >
    <h3>{{ t('report.shuttles') }}</h3>
    <dl class="kpis">
      <template
        v-for="r in rows"
        :key="r.id"
      >
        <dt>{{ r.label }}</dt>
        <dd :data-testid="`tt-report-shuttles-${r.id}`">
          {{ r.value }}
        </dd>
      </template>
    </dl>
  </section>
</template>

<style scoped src="./report.css"></style>
