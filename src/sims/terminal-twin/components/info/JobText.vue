<script setup lang="ts">
/** A sentence about a shuttle's job, with links to the quay crane and the yard block where its text has `{from}` and `{to}`. */
import { computed } from 'vue'
import InfoLink from './InfoLink.vue'
import type { InfoPage } from '../../modules/infoPages'
import type { ShuttleJob } from '../../modules/shuttles'
import { boxNames } from '../../modules/shuttleText'
import { t, type MessageKey, type MessageParams } from '../../i18n/messages'

const props = defineProps<{ text: MessageKey; job: ShuttleJob; params?: MessageParams }>()

interface Piece {
  label: string
  to?: InfoPage
}

const pieces = computed((): Piece[] => {
  const { craneId, blockId, toYard } = props.job
  const crane: Piece = { label: craneId, to: { page: 'machine', id: craneId } }
  const block: Piece = blockId === null ? { label: t('info.shc.theYard') } : { label: t('info.block', { id: blockId }), to: { page: 'block', id: blockId } }
  const [from, to] = toYard ? [crane, block] : [block, crane]
  return t(props.text, { box: boxNames(props.job), ...props.params })
    .split(/(\{from\}|\{to\})/)
    .map((part) => (part === '{from}' ? from : part === '{to}' ? to : { label: part }))
})
</script>

<template>
  <span><template
    v-for="(p, i) in pieces"
    :key="i"
  ><InfoLink
    v-if="p.to"
    :to="p.to"
  >{{ p.label }}</InfoLink><template v-else>{{ p.label }}</template></template></span>
</template>
