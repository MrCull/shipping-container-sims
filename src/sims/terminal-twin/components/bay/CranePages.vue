<script setup lang="ts">
/** Links from the bay viewer to the page of each quay crane on show (#519): the cranes of this bay, or of the whole ship. */
import { computed } from 'vue'
import InfoLink from '../info/InfoLink.vue'
import type { WorkPackage } from '../../engine'
import { t } from '../../i18n/messages'

const props = defineProps<{ packages: readonly Pick<WorkPackage, 'stsId'>[] }>()
const cranes = computed(() => [...new Set(props.packages.map((p) => p.stsId))].sort())
</script>

<template>
  <p
    v-if="cranes.length > 0"
    class="cranes"
    data-testid="tt-bay-crane-pages"
  >
    {{ t('bayViewer.cranePages') }}
    <InfoLink
      v-for="id in cranes"
      :key="id"
      :to="{ page: 'machine', id }"
      from="ship"
    >
      {{ id }}
    </InfoLink>
  </p>
</template>

<style scoped>
.cranes {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  gap: 0.15rem 0.75rem;
  margin: 0;
  padding: 0 1.15rem 0.6rem;
  color: var(--tt-text-muted);
}
</style>
