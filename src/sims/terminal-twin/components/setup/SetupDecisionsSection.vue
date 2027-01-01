<script setup lang="ts">
import { t } from '../../i18n/messages'
import { useSetupDraft } from '../../composables/useSetupDraft'
import GuideLink from './GuideLink.vue'
import DecisionSettings from './DecisionSettings.vue'

const d = useSetupDraft()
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
  </fieldset>
</template>

<style scoped src="./setupSection.css"></style>
