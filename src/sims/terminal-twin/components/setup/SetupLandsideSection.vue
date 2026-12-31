<script setup lang="ts">
import { SCALE_LIMITS } from '../../scenario/limits'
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
    </div>
  </fieldset>
</template>

<style scoped src="./setupSection.css"></style>
