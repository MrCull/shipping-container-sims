<script setup lang="ts">
/** Names what a finger tapped in the 3D view, beside the point touched. Tapping the label opens what a mouse click opens. */
import { computed } from 'vue'
import TtIcon from './ui/TtIcon.vue'
import { entityKind } from '../modules/entityInspector'
import { useTwinStore } from '../store/twinStore'
import { t, type MessageKey } from '../i18n/messages'

const store = useTwinStore()

/** Closer to the top of the view than this (px) the label goes under the finger's point: there is no room above it. */
const ROOM_ABOVE_PX = 72

const text = computed(() => {
  const picked = store.tapped
  if (!picked) return ''
  if (picked.id === null) return t('gatehouse.title')
  const model = store.controller()?.model
  const kind = model ? entityKind(model, picked.id) : null
  if (!kind) return picked.id
  // a ship by its name, as in the window the label opens
  const id = (kind === 'vessel' && store.config?.vessels.find((v) => v.id === picked.id)?.name) || picked.id
  return t('inspector.selectionHeading', { kind: t(`inspector.kind.${kind}` as MessageKey), id })
})
</script>

<template>
  <button
    v-if="store.tapped && store.tappedAt"
    type="button"
    class="tap-label"
    :class="{ below: store.tappedAt.y < ROOM_ABOVE_PX }"
    :style="{ '--tap-x': `${store.tappedAt.x}px`, '--tap-y': `${store.tappedAt.y}px` }"
    data-testid="tt-tap-label"
    @click="store.openTapped()"
  >
    {{ text }}
    <TtIcon name="next" />
  </button>
</template>

<style scoped>
.tap-label {
  --half: 7rem;
  position: absolute;
  left: clamp(var(--half), var(--tap-x), calc(100% - var(--half)));
  top: var(--tap-y);
  /* clear of the point touched, so the tap that shows the label cannot also press it */
  transform: translate(-50%, calc(-100% - 1rem));
  z-index: 8;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  max-width: calc(2 * var(--half));
  min-height: 2.75rem;
  padding: 0.4rem 0.9rem;
  border: 1px solid var(--tt-accent);
  border-radius: 999px;
  background: var(--tt-panel-strong);
  box-shadow: var(--tt-shadow);
  color: var(--tt-text);
  font-size: 0.9rem;
  font-weight: 600;
  white-space: nowrap;
}

.tap-label.below {
  transform: translate(-50%, 1rem);
}
</style>
