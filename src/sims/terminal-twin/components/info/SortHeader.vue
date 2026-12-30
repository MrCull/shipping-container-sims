<script setup lang="ts" generic="Column extends string">
/**
 * The head of a table column that sorts the table: a `th` with a button and an arrow, or with `list` a `span`, for the head
 * of a list whose rows are buttons (`.row` of `infoPage.css`). The rule is `modules/tableSort.ts`.
 */
import { clickColumn, type TableSort } from '../../modules/tableSort'

defineProps<{ column: Column; label: string; /** Columns that start from the lowest. */ namesUp?: readonly Column[]; list?: boolean }>()
const sort = defineModel<TableSort<Column>>({ required: true })
</script>

<template>
  <component
    :is="list ? 'span' : 'th'"
    :scope="list ? undefined : 'col'"
    :aria-sort="list ? undefined : sort.column !== column ? 'none' : sort.down ? 'descending' : 'ascending'"
  >
    <button
      type="button"
      :class="{ active: sort.column === column }"
      :aria-pressed="list ? sort.column === column : undefined"
      :data-testid="`tt-info-sort-${column}`"
      @click="sort = clickColumn(sort, column, namesUp)"
    >
      {{ label }}<span aria-hidden="true">{{ sort.column !== column ? '↕' : sort.down ? '▼' : '▲' }}</span>
    </button>
  </component>
</template>

<style scoped>
button {
  min-height: 2.75rem;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: inherit;
}

button:hover,
.active {
  color: var(--tt-accent);
}

button > span {
  display: inline-block;
  width: 1.1em;
  font-size: 0.8em;
  text-align: right;
}
</style>
