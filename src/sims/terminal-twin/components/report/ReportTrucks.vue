<script setup lang="ts">
/** The final report's card of truck bookings and truck visits (#646). */
import { computed } from 'vue'
import { ATTENDANCES, type AttendanceCounts, type LandsideKpiReport } from '../../engine'
import { truckFigures } from '../../modules/truckFigures'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const props = defineProps<{ landside: LandsideKpiReport }>()
const store = useTwinStore()

const parts = computed(() => {
  const { bookings: b, visits: v } = truckFigures(props.landside)
  const row = (id: 'made' | 'refused' | 'moved' | 'changed' | 'completed' | 'fellBack' | keyof AttendanceCounts, n: number) => ({ id, label: t(`report.trucks.${id}`), value: store.fmt.number(n, 0) })
  return [
    ...(b ? [{ id: 'bookings', note: t('report.trucks.bookingsNote'), rows: [row('made', b.made), row('moved', b.moved), row('changed', b.changed), row('refused', b.refused)] }] : []),
    ...(b?.attendance ? [{ id: 'attendance', note: t('report.trucks.attendanceNote'), rows: [...ATTENDANCES, 'queueMissed' as const, 'queueOverrun' as const].map((k) => row(k, b.attendance![k])) }] : []),
    { id: 'visits', note: t('report.trucks.visitsNote'), rows: [row('completed', v.completed), row('fellBack', v.fellBack)] },
  ]
})
</script>

<template>
  <section
    class="card"
    data-testid="tt-report-trucks"
  >
    <h3>{{ t(parts.length > 1 ? 'report.trucks' : 'report.trucks.visitsOnly') }}</h3>
    <template
      v-for="p in parts"
      :key="p.id"
    >
      <p class="muted">
        {{ p.note }}
      </p>
      <dl class="kpis">
        <template
          v-for="r in p.rows"
          :key="r.id"
        >
          <dt>{{ r.label }}</dt>
          <dd :data-testid="`tt-report-trucks-${r.id}`">
            {{ r.value }}
          </dd>
        </template>
      </dl>
    </template>
  </section>
</template>

<style scoped src="./report.css"></style>

<style scoped>
.kpis + .muted {
  margin-top: 0.5rem;
}
</style>
