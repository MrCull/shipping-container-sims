<script setup lang="ts">
/** The blocks of the yard as a table: a click on a column's name puts the worst first, another click turns it round. */
import { computed, ref } from 'vue'
import InfoLink from './InfoLink.vue'
import SortHeader from './SortHeader.vue'
import { minutes } from '../../modules/infoText'
import { BLOCK_COLUMNS, sortBlocks, type BlockColumn, type YardBlock, type YardData } from '../../modules/yardBlocks'
import type { TableSort } from '../../modules/tableSort'
import { blockReason } from '../../modules/yardText'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const props = defineProps<{ data: YardData }>()
const store = useTwinStore()

const sort = ref<TableSort<BlockColumn>>({ column: 'waited', down: true })
const rows = computed(() => sortBlocks(props.data.blocks, sort.value.column, sort.value.down))
const columns = computed(() => BLOCK_COLUMNS.filter((c) => c !== 'train' || props.data.nextTrainId !== null))
const beside = computed(() => props.data.blocks.some((b) => b.landPads.length > 0))
const reason = (b: YardBlock): string => blockReason(b, props.data.cranes.cranes.filter((c) => c.blockId === b.id))
function cell(b: YardBlock, c: BlockColumn): string {
  const count = (n: number): string => store.fmt.number(n, 0)
  switch (c) {
    case 'block':
      return b.id
    case 'waited':
      return minutes(b.waitS)
    case 'dig':
      return count(b.toDig)
    case 'wanted':
      return count(b.wanted)
    case 'train':
      return b.trainToDig > 0 ? t('info.yard.trainDig', { n: count(b.forTrain), dig: count(b.trainToDig) }) : count(b.forTrain)
    case 'full':
      return t('info.yard.percent', { n: count(100 * b.fill) })
    case 'truck':
      return b.trucks > 0 ? minutes(b.truckS / b.trucks) : '–'
  }
}
</script>

<template>
  <div class="scroll">
    <table data-testid="tt-info-block-table">
      <thead>
        <tr>
          <SortHeader
            v-for="c in columns"
            :key="c"
            v-model="sort"
            :column="c"
            :label="t(c === 'truck' && beside ? 'info.yard.col.boxReady' : `info.yard.col.${c}`)"
            :names-up="['block']"
          />
          <th
            scope="col"
            class="why"
          >
            {{ t('info.yard.col.now') }}
          </th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="b in rows"
          :key="b.id"
          data-testid="tt-info-block-row"
          :data-id="b.id"
        >
          <td
            v-for="c in columns"
            :key="c"
            :class="{ sorted: c === sort.column }"
          >
            <InfoLink
              v-if="c === 'block'"
              :to="{ page: 'block', id: b.id }"
            >
              {{ b.id }}
            </InfoLink>
            <template v-else>
              {{ cell(b, c) }}
            </template>
          </td>
          <td class="why note">
            {{ reason(b) }}
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped src="./infoPage.css"></style>
<style scoped>
.scroll {
  overflow-x: auto;
}

table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--tt-text-md);
}

th,
td {
  padding: 0 0.6rem;
  text-align: right;
  white-space: nowrap;
}

td {
  height: 2.5rem;
  border-top: 1px solid var(--tt-border);
}

th:first-child,
td:first-child,
.why {
  text-align: left;
}

th:first-child,
td:first-child {
  padding-left: 0;
}

td:first-child,
.sorted {
  font-weight: 650;
}

th {
  color: var(--tt-text-muted);
  font-size: var(--tt-text-sm);
  font-weight: 550;
}

.why {
  white-space: normal;
}

/* no room for a sentence per row: the block's own page has it */
@container info (max-width: 56rem) {
  .why {
    display: none;
  }
}

@container info (max-width: 34rem) {
  table {
    font-size: var(--tt-text-sm);
  }

  th {
    font-size: 0.72rem;
    white-space: normal;
    vertical-align: bottom;
  }

  th,
  td {
    padding: 0 0.2rem;
  }

  td {
    white-space: normal;
  }
}
</style>
