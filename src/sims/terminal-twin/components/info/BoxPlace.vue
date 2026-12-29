<script setup lang="ts">
/** Where a box is, in words, with a link to the block or machine that has it: "still in block B12". */
import { computed } from 'vue'
import InfoLink from './InfoLink.vue'
import type { InfoPage } from '../../modules/infoPages'
import { aroundLink } from '../../modules/infoText'
import type { NextBox } from '../../modules/quayCranes'
import { t } from '../../i18n/messages'

const props = defineProps<{ box: NextBox }>()
const text = computed(() => aroundLink(`info.place.${props.box.at}`))
const link = computed((): { to: InfoPage; label: string } | null => {
  const id = props.box.holderId
  if (id === null) return null
  return props.box.at === 'yardSlot' || props.box.at === 'asc' ? { to: { page: 'block', id }, label: t('info.block', { id }) } : { to: { page: 'machine', id }, label: id }
})
</script>

<template>
  <span>{{ text[0] }}<InfoLink
    v-if="link"
    :to="link.to"
  >{{ link.label }}</InfoLink>{{ text[1] }}</span>
</template>
