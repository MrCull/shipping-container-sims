<script setup lang="ts">
/** A link to an info page. Until that page exists (or in a scenario without it) it is plain text, never a dead link. */
import { computed } from 'vue'
import { infoPageDef } from './pages'
import type { InfoPage } from '../../modules/infoPages'
import { useInfoStore } from '../../store/infoStore'
import { useTwinStore } from '../../store/twinStore'

const props = defineProps<{ to: InfoPage }>()
const twin = useTwinStore()
const info = useInfoStore()
const exists = computed(() => twin.config !== null && infoPageDef(props.to, twin.config) !== null)
</script>

<template>
  <button
    v-if="exists"
    type="button"
    class="link"
    @click="info.open(to)"
  >
    <slot />
  </button>
  <span v-else><slot /></span>
</template>

<style scoped src="./infoPage.css"></style>
