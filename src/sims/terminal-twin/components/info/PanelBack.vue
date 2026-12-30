<script setup lang="ts">
/** Back from the bay viewer or the truck bookings to the Dashboard page that led there (#519); nothing when they were opened by themselves. */
import { computed } from 'vue'
import TtButton from '../ui/TtButton.vue'
import type { InfoPanel } from '../../modules/infoPages'
import { useInfoStore } from '../../store/infoStore'
import { t } from '../../i18n/messages'

const props = defineProps<{ panel: InfoPanel['panel'] }>()
const info = useInfoStore()
const title = computed(() => (info.panelBack?.panel === props.panel ? info.panelBack.title : null))
</script>

<template>
  <TtButton
    v-if="title !== null"
    icon="prev"
    data-testid="tt-panel-back"
    :title="t('info.backTo', { page: title })"
    :aria-label="t('info.backTo', { page: title })"
    @click="info.back()"
  >
    <span>{{ t('info.back') }}</span>
  </TtButton>
</template>

<style scoped>
/* on a phone the title needs the room */
@media (max-width: 560px) {
  span {
    display: none;
  }
}
</style>
