<script setup lang="ts">
import { useSetupDraft } from '../../composables/useSetupDraft'
import { t } from '../../i18n/messages'
import { ARRIVAL_STOWS } from '../../scenario/robBays'
import { LOAD_STOWAGES } from '../../scenario/loadBooking'

/** Vessel planning (#447): how a vessel arrives stowed (`arrivalStow`) and how its load is booked (`loadStowage`). */
const d = useSetupDraft()
</script>

<template>
  <fieldset
    class="field"
    data-testid="tt-vessel-planning"
  >
    <legend>{{ t('setup.planning.title') }}</legend>
    <p class="hint">
      {{ t('setup.planning.note') }}
    </p>
    <div class="grid">
      <label class="mini">
        <span>{{ t('setup.planning.arrivalStow') }}</span>
        <select
          v-model="d.arrivalStow"
          name="arrival-stow"
          data-testid="tt-arrival-stow"
        >
          <option
            v-for="s in ARRIVAL_STOWS"
            :key="s"
            :value="s"
          >{{ t(`setup.planning.arrivalStow.${s}`) }}</option>
        </select>
      </label>
      <label class="mini">
        <span>{{ t('setup.planning.loadStowage') }}</span>
        <select
          v-model="d.loadStowage"
          name="load-stowage"
          data-testid="tt-load-stowage"
        >
          <option
            v-for="s in LOAD_STOWAGES"
            :key="s"
            :value="s"
          >{{ s }}</option>
        </select>
      </label>
    </div>
  </fieldset>
</template>

<style scoped src="./setupSection.css"></style>
