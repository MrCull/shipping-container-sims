<script setup lang="ts">
/** The yard blocks whose boxes kept quay cranes waiting, with the time each cost. */
import InfoLink from './InfoLink.vue'
import { minutes } from '../../modules/infoText'
import type { QuayCrane } from '../../modules/quayCranes'
import { t } from '../../i18n/messages'

defineProps<{ blocks: QuayCrane['waitBlocks'] }>()
</script>

<template>
  <ul
    v-if="blocks.length > 0"
    class="list"
    data-testid="tt-info-wait-blocks"
  >
    <li
      v-for="b in blocks"
      :key="b.blockId ?? ''"
      class="pair"
    >
      <InfoLink
        v-if="b.blockId"
        :to="{ page: 'block', id: b.blockId }"
      >
        {{ t('info.block', { id: b.blockId }) }}
      </InfoLink>
      <span v-else>{{ t('info.noBlock') }}</span>
      <span>{{ minutes(b.s) }}</span>
    </li>
  </ul>
  <p v-else>
    {{ t('info.none') }}
  </p>
</template>

<style scoped src="./infoPage.css"></style>
