<script setup lang="ts">
/** The yard blocks whose boxes kept quay cranes waiting, with the time each cost, and their yard cranes when given. */
import InfoLink from './InfoLink.vue'
import { minutes } from '../../modules/infoText'
import type { QuayCrane } from '../../modules/quayCranes'
import type { YardCrane } from '../../modules/yardCranes'
import { t } from '../../i18n/messages'

const props = defineProps<{ blocks: QuayCrane['waitBlocks']; /** The yard cranes: a link to those of each block. */ cranes?: readonly YardCrane[] }>()
const cranesOf = (blockId: string | null): YardCrane[] => (props.cranes ?? []).filter((c) => c.blockId === blockId)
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
      <span
        v-if="cranesOf(b.blockId).length > 0"
        class="cranes note"
      >{{ t('info.itsCranes') }}
        <InfoLink
          v-for="c in cranesOf(b.blockId)"
          :key="c.id"
          :to="{ page: 'machine', id: c.id }"
        >
          {{ t(`info.asc.end.short.${c.end ?? 'only'}`) }}
        </InfoLink>
      </span>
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
  gap: 0 0.75rem;
  align-items: center;
}

.track i {
  display: block;
  height: 0.5rem;
  border-radius: 3px;
  background: var(--state);
}

.cranes {
  display: flex;
  grid-column: 1 / -1;
  gap: 0.6rem;
}

.time {
  text-align: right;
  white-space: nowrap;
}
</style>
