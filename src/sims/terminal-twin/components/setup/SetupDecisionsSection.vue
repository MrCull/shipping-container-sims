<script setup lang="ts">
import { t } from '../../i18n/messages'
import { useCompareStore } from '../../store/compareStore'
import { useSetupDraft } from '../../composables/useSetupDraft'
import TtButton from '../ui/TtButton.vue'
import GuideLink from './GuideLink.vue'
import DecisionSettings from './DecisionSettings.vue'

const d = useSetupDraft()
const compare = useCompareStore()
</script>

<template>
  <fieldset class="field">
    <legend>{{ t('setup.decisions.title') }}</legend>
    <GuideLink section="decisions" />
    <details data-testid="tt-decisions-details">
      <summary>{{ t('setup.decisions.summary') }}</summary>
      <DecisionSettings
        v-model="d.decisions"
        v-model:param-texts="d.paramTexts"
      />
    </details>
    <TtButton
      class="compare"
      icon="chart"
      data-testid="tt-setup-compare"
      @click="compare.open = true"
    >
      {{ t('compare.open') }}
    </TtButton>
  </fieldset>
</template>

<style scoped src="./setupSection.css"></style>

<style scoped>
.compare {
  align-self: flex-start;
}
</style>
