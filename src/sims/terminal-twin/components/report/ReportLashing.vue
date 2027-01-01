<script setup lang="ts">
/** The final report's card of a limited number of lashing teams (#661): their work, and what the quay cranes lost by it. */
import { computed } from 'vue'
import { LASHING_WORK, type LashingKpiReport } from '../../engine'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const props = defineProps<{ lashing: LashingKpiReport }>()
const store = useTwinStore()

const teams = computed(() => store.fmt.number(store.config?.hatch?.lashingTeams ?? 0, 0))
const parts = computed(() =>
  LASHING_WORK.map((work) => {
    const w = props.lashing[work]
    const { number, duration } = store.fmt
    return {
      work,
      rows: [
        { id: 'done' as const, value: number(w.done, 0) },
        ...(w.active + w.queued > 0 ? [{ id: 'left' as const, value: t('report.lashing.leftValue', { active: number(w.active, 0), queued: number(w.queued, 0) }) }] : []),
        { id: 'queue' as const, value: duration(w.queueS) },
        { id: 'active' as const, value: duration(w.activeS) },
        { id: 'craneTeam' as const, value: duration(w.craneTeamWaitS) },
        { id: 'craneWork' as const, value: duration(w.craneWaitS - w.craneTeamWaitS) },
      ],
    }
  }),
)
</script>

<template>
  <section
    class="card"
    data-testid="tt-report-lashing"
  >
    <h3>{{ t('report.lashing') }}</h3>
    <p class="muted">
      {{ t('report.lashing.note', { teams }) }}
    </p>
    <template
      v-for="p in parts"
      :key="p.work"
    >
      <h4>{{ t(`report.lashing.${p.work}`) }}</h4>
      <dl class="kpis">
        <template
          v-for="r in p.rows"
          :key="r.id"
        >
          <dt>{{ t(`report.lashing.${r.id}`) }}</dt>
          <dd :data-testid="`tt-report-lashing-${p.work}-${r.id}`">
            {{ r.value }}
          </dd>
        </template>
      </dl>
    </template>
  </section>
</template>

<style scoped src="./report.css"></style>

<style scoped>
h4 {
  margin: 0.5rem 0 0.25rem;
}
</style>
