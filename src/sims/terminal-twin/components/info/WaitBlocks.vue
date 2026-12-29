<script setup lang="ts">
/** The yard blocks whose boxes kept quay cranes waiting, with the time each cost. */
import InfoLink from './InfoLink.vue'
import { minutes } from '../../modules/infoText'
import type { QuayCrane } from '../../modules/quayCranes'
import { t } from '../../i18n/messages'

const props = defineProps<{ blocks: QuayCrane['waitBlocks'] }>()
const share = (s: number): string => `${(100 * s) / Math.max(1, ...props.blocks.map((b) => b.s))}%`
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
      <span class="track"><i
        class="state-box"
        :style="{ width: share(b.s) }"
      /></span>
      <span class="time">{{ minutes(b.s) }}</span>
    </li>
  </ul>
  <p
    v-else
    class="note"
  >
    {{ t('info.none') }}
  </p>
</template>

<style scoped src="./infoPage.css"></style>
<style scoped>
.pair {
  display: grid;
  grid-template-columns: minmax(5rem, auto) minmax(0, 1fr) minmax(4.5rem, auto);
  gap: 0.75rem;
  align-items: center;
}

.track i {
  display: block;
  height: 0.5rem;
  border-radius: 3px;
  background: var(--state);
}

.time {
  text-align: right;
  white-space: nowrap;
}
</style>
