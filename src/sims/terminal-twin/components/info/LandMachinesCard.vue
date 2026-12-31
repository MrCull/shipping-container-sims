<script setup lang="ts">
/** All equipment, where trucks are served beside the gate (#577): the shuttles for trucks and trains and the reach stackers, one row each. */
import { computed } from 'vue'
import { carrierDoing, type LandMachines } from '../../modules/landMachines'
import { periodText } from '../../modules/infoText'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const props = defineProps<{ land: LandMachines; periodS: number }>()
const store = useTwinStore()
const num = (n: number): string => store.fmt.number(n, 0)
const rows = computed(() => [
  ...props.land.carriers.map((c) => ({ id: c.id, state: c.state === 'free' ? 'idle' : c.state, doing: carrierDoing(c), busy: t('info.percent', { n: num(100 * c.busy) }), boxes: c.boxesHour })),
  ...props.land.stackers.map((s) => ({ id: s.id, state: s.carrying ? 'carry' : 'idle', doing: t(s.carrying ? 'info.land.stacker.lifting' : 'info.land.stacker.free'), busy: '–', boxes: s.boxesHour })),
])
</script>

<template>
  <section
    class="card"
    data-testid="tt-info-land"
  >
    <h3>{{ t(land.stackers.length ? 'info.land.titleTrains' : 'info.land.title') }} <span class="note">{{ num(rows.length) }}</span></h3>
    <table>
      <thead>
        <tr>
          <td />
          <th
            scope="col"
            class="text"
          >
            {{ t('info.all.col.now') }}
          </th>
          <th scope="col">
            {{ t('info.land.busy', { period: periodText(periodS) }) }}
          </th>
          <th scope="col">
            {{ t('info.land.boxes') }}
          </th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="r in rows"
          :key="r.id"
        >
          <th scope="row">
            <i
              class="dot"
              :class="`state-${r.state}`"
            /> {{ r.id }}
          </th>
          <td
            class="text"
            :class="{ none: r.state === 'idle' }"
          >
            {{ r.doing }}
          </td>
          <td>{{ r.busy }}</td>
          <td>{{ num(r.boxes) }}</td>
        </tr>
      </tbody>
    </table>
  </section>
</template>

<style scoped src="./infoPage.css"></style>
<style scoped>
h3 .note {
  margin-left: 0.35rem;
  font-weight: 500;
}

.text {
  text-align: left;
}
</style>
