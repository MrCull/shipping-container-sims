<script setup lang="ts">
/** All equipment: every machine by what it is doing now, how each type spent the last 2 hours, and which type waits for which. */
import { computed } from 'vue'
import InfoLink from './InfoLink.vue'
import LandMachinesCard from './LandMachinesCard.vue'
import MachineTypeCard from './MachineTypeCard.vue'
import WaitBlocks from './WaitBlocks.vue'
import WaitingCranes from './WaitingCranes.vue'
import { workDone, type EquipmentData } from '../../modules/infoEquipment'
import { equipmentLead, equipmentTypes } from '../../modules/infoEquipmentText'
import { periodText } from '../../modules/infoText'
import { totalWaitBlocks } from '../../modules/quayCranes'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const TOP_BLOCKS = 6

const props = defineProps<{ data: EquipmentData }>()
const store = useTwinStore()

const types = computed(() => equipmentTypes(props.data))
const count = (n: number): string => store.fmt.number(n, 0)
const lead = computed(() => equipmentLead(types.value, props.data.periodS, count))
const period = computed(() => periodText(props.data.periodS))
const blocks = computed(() => totalWaitBlocks(props.data.quay?.cranes ?? []).slice(0, TOP_BLOCKS))
const work = computed(() => workDone(props.data))
</script>

<template>
  <div
    class="stack"
    data-testid="tt-info-equipment"
  >
    <div class="card">
      <p
        class="lead"
        data-testid="tt-info-lead"
      >
        {{ lead }}
      </p>
    </div>
    <div
      class="columns types"
      :style="{ '--types': types.length }"
    >
      <MachineTypeCard
        v-for="x in types"
        :key="x.kind"
        :type="x"
        :period-s="data.periodS"
      />
    </div>
    <LandMachinesCard
      v-if="data.land"
      :land="data.land"
      :period-s="data.periodS"
    />
    <div
      class="columns types"
      :style="{ '--types': data.quay && data.yard ? 3 : data.quay ? 2 : 1 }"
    >
      <section
        v-if="data.quay"
        class="card"
      >
        <h3>{{ t('info.waiting.title') }}</h3>
        <WaitingCranes
          :quay="data.quay"
          :yard="data.yard"
        />
      </section>
      <section
        v-if="data.quay && data.yard"
        class="card"
      >
        <h3>{{ t('info.asc.keptWaiting') }}</h3>
        <WaitBlocks
          :blocks="blocks"
          :cranes="data.yard.cranes"
        />
        <p class="note below">
          {{ t('info.sts.lateNote', { period }) }}
        </p>
      </section>
      <section class="card">
        <h3>{{ t(data.nowS < 3600 ? 'info.all.workStart' : 'info.all.work') }}</h3>
        <table data-testid="tt-info-work">
          <thead>
            <tr>
              <td />
              <th scope="col">
                {{ t('info.all.col.total') }}
              </th>
              <th scope="col">
                {{ t('info.all.col.each') }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="w in work"
              :key="w.kind"
            >
              <th scope="row">
                <InfoLink :to="{ page: 'type', kind: w.kind }">
                  {{ t(`info.${w.kind}.name`) }}
                </InfoLink>
              </th>
              <td>{{ t(w.kind === 'asc' ? 'info.asc.jobs' : 'info.shc.boxes', { n: count(w.total) }) }}</td>
              <td>{{ w.each === null ? '–' : store.fmt.number(w.each, 1) }}</td>
            </tr>
          </tbody>
        </table>
        <p class="note below">
          {{ t('info.all.eachNote') }} <template v-if="data.yard">
            {{ t('info.asc.jobsNote') }}
          </template>
        </p>
      </section>
    </div>
  </div>
</template>

<style scoped src="./infoPage.css"></style>
<style scoped>
@container info (min-width: 56rem) {
  .types {
    grid-template-columns: repeat(var(--types), minmax(0, 1fr));
    align-items: stretch;
  }
}
</style>
