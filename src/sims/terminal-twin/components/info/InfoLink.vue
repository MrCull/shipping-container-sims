<script setup lang="ts">
/** A link to an info page, or to the bay viewer or truck bookings. Where that does not exist (yet, or in this scenario) it is plain text, never a dead link. */
import { computed } from 'vue'
import { targetExists } from './pages'
import type { InfoPanel, InfoTarget } from '../../modules/infoPages'
import { useInfoStore } from '../../store/infoStore'
import { useTwinStore } from '../../store/twinStore'

const props = defineProps<{
  to: InfoTarget
  /** The window this link is in, when that is not the Dashboard: Back returns to it. */
  from?: InfoPanel['panel']
}>()
const twin = useTwinStore()
const info = useInfoStore()
const exists = computed(() => twin.config !== null && targetExists(props.to, twin.config))
</script>

<template>
  <button
    v-if="exists"
    type="button"
    class="link"
    @click="info.open(to, from)"
  >
    <slot />
  </button>
  <span v-else><slot /></span>
</template>

<style scoped src="./infoPage.css"></style>
