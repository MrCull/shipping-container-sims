<script setup lang="ts">
/** The quay cranes shuttles worked for, with how many boxes each. */
import InfoLink from './InfoLink.vue'
import type { CraneBoxes } from '../../modules/shuttles'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

defineProps<{ cranes: readonly CraneBoxes[] }>()
const store = useTwinStore()
</script>

<template>
  <ul
    v-if="cranes.length > 0"
    class="list"
    data-testid="tt-info-cranes"
  >
    <li
      v-for="c in cranes"
      :key="c.craneId"
      class="pair"
    >
      <InfoLink :to="{ page: 'machine', id: c.craneId }">
        {{ c.craneId }}
      </InfoLink>
      <span>{{ c.boxes === 1 ? t('info.shc.oneBox') : t('info.shc.boxes', { n: store.fmt.number(c.boxes, 0) }) }}</span>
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
  display: flex;
  justify-content: space-between;
  gap: 0.75rem;
}
</style>
