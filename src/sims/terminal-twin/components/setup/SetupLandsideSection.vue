<script setup lang="ts">
import { SCALE_LIMITS } from '../../scenario/limits'
import { MAX_TRAINS_A_DAY } from '../../scenario/railSetup'
import { t } from '../../i18n/messages'
import { useSetupDraft } from '../../composables/useSetupDraft'

const d = useSetupDraft()
</script>

<template>
  <fieldset
    v-if="d.scenarioHasLandside"
    class="field"
    data-testid="tt-landside"
  >
    <legend>{{ t('setup.landside.title') }}</legend>
    <div class="grid">
      <label class="mini">
        <span>{{ t('setup.landside.peakTrucks') }}</span>
        <input
          v-model.number="d.peakTrucks"
          type="number"
          min="0"
          :max="SCALE_LIMITS.trucksPerHour"
          step="1"
          name="peak-trucks"
          data-testid="tt-peak-trucks"
        >
      </label>
      <label class="mini">
        <span>{{ t('setup.landside.gateIn') }}</span>
        <input
          v-model.number="d.gateIn"
          type="number"
          min="1"
          max="12"
          step="1"
          name="gate-in"
        >
      </label>
      <label class="mini">
        <span>{{ t('setup.landside.gateOut') }}</span>
        <input
          v-model.number="d.gateOut"
          type="number"
          min="1"
          max="12"
          step="1"
          name="gate-out"
        >
      </label>
      <label class="mini">
        <span>{{ t('setup.landside.trucksAt') }}</span>
        <select
          v-model="d.trucksAt"
          name="trucks-at"
          data-testid="tt-trucks-at"
        >
          <option value="gate">{{ t('setup.landside.trucksAt.gate') }}</option>
          <option value="blocks">{{ t('setup.landside.trucksAt.blocks') }}</option>
        </select>
      </label>
      <template v-if="d.trucksAt === 'gate'">
        <label class="mini">
          <span>{{ t('setup.landside.places') }}</span>
          <input
            v-model.number="d.truckPlaces"
            type="number"
            min="1"
            max="40"
            step="1"
            name="truck-places"
            data-testid="tt-truck-places"
          >
        </label>
        <label class="mini">
          <span>{{ t('setup.landside.shuttles') }}</span>
          <input
            v-model.number="d.truckShuttles"
            type="number"
            min="1"
            max="40"
            step="1"
            name="truck-shuttles"
            data-testid="tt-truck-shuttles"
          >
        </label>
      </template>
      <template v-if="d.mayHaveTrains">
        <label class="mini">
          <span>{{ t('setup.landside.trains') }}</span>
          <select
            v-model.number="d.trainsPerDay"
            name="trains"
            data-testid="tt-trains"
          >
            <option
              v-for="n in MAX_TRAINS_A_DAY + 1"
              :key="n"
              :value="n - 1"
            >{{ n === 1 ? t('setup.landside.trains.none') : n - 1 }}</option>
          </select>
        </label>
        <label
          v-if="d.trainsPerDay > 0 && d.mayDoubleStack"
          class="mini"
        >
          <span>{{ t('setup.landside.stack') }}</span>
          <select
            v-model="d.doubleStack"
            name="double-stack"
            data-testid="tt-double-stack"
          >
            <option :value="false">{{ t('setup.landside.stack.single') }}</option>
            <option :value="true">{{ t('setup.landside.stack.double') }}</option>
          </select>
        </label>
      </template>
    </div>
    <p
      v-if="d.mayHaveTrains && d.trainsPerDay > 0 && !d.mayDoubleStack"
      class="hint"
      data-testid="tt-no-double-stack"
    >
      {{ t('setup.landside.stack.no') }}
    </p>
  </fieldset>
</template>

<style scoped src="./setupSection.css"></style>
