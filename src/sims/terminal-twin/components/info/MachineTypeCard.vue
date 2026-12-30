<script setup lang="ts">
/** One type of machine: a tile for each, coloured by what it is doing now, and what each colour stands for, now and over the period. */
import InfoLink from './InfoLink.vue'
import MachineChips from './MachineChips.vue'
import StateBar from './StateBar.vue'
import type { EquipmentType } from '../../modules/infoEquipmentText'
import { shareOf } from '../../modules/infoPeriod'
import { periodText } from '../../modules/infoText'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

defineProps<{ type: EquipmentType; periodS: number }>()
const store = useTwinStore()
const count = (n: number): string => store.fmt.number(n, 0)
</script>

<template>
  <section
    class="card"
    :data-testid="`tt-info-type-${type.kind}`"
  >
    <h3>
      <InfoLink :to="{ page: 'type', kind: type.kind }">
        {{ t(`info.${type.kind}.name`) }}
      </InfoLink>
      <span class="note">{{ count(type.machines.length) }}</span>
    </h3>
    <MachineChips
      tiles
      :machines="type.machines"
      :label="t(`info.${type.kind}.chips`)"
    />
    <table>
      <thead>
        <tr>
          <td />
          <th scope="col">
            {{ t('info.all.col.now') }}
          </th>
          <th scope="col">
            {{ periodText(periodS) }}
          </th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="s in type.states"
          :key="s.id"
          :data-state="s.id"
        >
          <th scope="row">
            <i
              class="dot"
              :class="`state-${s.id}`"
            /> {{ s.label }}
          </th>
          <td :class="{ none: s.now === 0 }">
            {{ count(s.now) }}
          </td>
          <td>{{ t('info.percent', { n: count(shareOf(type.states, s.id)) }) }}</td>
        </tr>
      </tbody>
    </table>
    <p class="note bar-label">
      {{ t('info.all.spent', { period: periodText(periodS) }) }}
    </p>
    <StateBar :states="type.states" />
  </section>
</template>

<style scoped src="./infoPage.css"></style>
<style scoped>
.card {
  display: flex;
  flex-direction: column;
}

h3 .note {
  margin-left: 0.35rem;
  font-weight: 500;
}

table {
  margin: 0.75rem 0;
}

.bar-label {
  margin-bottom: 0.35rem;
}

.none {
  color: var(--tt-text-muted);
}
</style>
