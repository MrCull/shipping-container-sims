<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

/**
 * Asks before a game in progress is left (`useLeaveConfirm`). A native modal, so the page behind is inert and focus stays
 * inside; Esc and a tap outside mean stay. A sim themes it with the `--leave-dialog-*` variables on `<body>`.
 */
defineProps<{ warning?: string }>()
const emit = defineEmits<{ answer: [leave: boolean] }>()

const dialog = ref<HTMLDialogElement | null>(null)

/** The sims listen for keys on `window`: none may reach the game behind (keyup may, so no held key sticks). */
function shieldKeys(event: KeyboardEvent): void {
  event.stopPropagation()
}

onMounted(() => {
  window.addEventListener('keydown', shieldKeys, true)
  dialog.value?.showModal()
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', shieldKeys, true)
  dialog.value?.close() // gives focus back to where it was
})
</script>

<template>
  <dialog
    ref="dialog"
    class="leave"
    aria-labelledby="leave-sim-title"
    aria-describedby="leave-sim-text"
    data-testid="leave-sim-dialog"
    @cancel.prevent="emit('answer', false)"
    @click.self="emit('answer', false)"
  >
    <div class="body">
      <h2 id="leave-sim-title">
        Back to the menu?
      </h2>
      <p id="leave-sim-text">
        {{ warning ?? 'Your current game will end.' }}
      </p>
      <div class="actions">
        <button
          type="button"
          class="stay"
          autofocus
          data-testid="leave-sim-stay"
          @click="emit('answer', false)"
        >
          Keep playing
        </button>
        <button
          type="button"
          class="go"
          data-testid="leave-sim-go"
          @click="emit('answer', true)"
        >
          Leave
        </button>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.leave {
  width: min(26rem, calc(100vw - 2rem));
  margin: auto;
  padding: 0; /* the body fills the box, so a click on the dialog itself is a click outside */
  background: var(--leave-dialog-bg, var(--color-bg-card));
  border: 1px solid var(--leave-dialog-border, var(--color-border));
  border-radius: 16px;
  box-shadow: 0 30px 80px rgba(0, 0, 0, 0.5);
  color: var(--leave-dialog-text, var(--color-text));
  font-family: var(--font-body);
}

.leave::backdrop {
  background: rgba(4, 8, 14, 0.62);
}

.body {
  display: flex;
  flex-direction: column;
  gap: 0.7rem;
  padding: 1.6rem;
}

h2 {
  font-size: 1.6rem;
  font-weight: 800;
  letter-spacing: -0.03em;
  line-height: 1.1;
}

p {
  color: var(--leave-dialog-muted, var(--color-text-muted));
  font-size: 1.02rem;
  line-height: 1.5;
}

.actions {
  display: flex;
  gap: 0.6rem;
  margin-top: 0.7rem;
}

button {
  height: 3rem;
  padding: 0 1.3rem;
  background: transparent;
  border: 1px solid var(--leave-dialog-border, var(--color-border));
  border-radius: 10px;
  color: inherit;
  font-size: 1rem;
  font-weight: 650;
}

button:focus-visible {
  outline: 3px solid var(--leave-dialog-accent, var(--color-primary-glow));
  outline-offset: 2px;
}

.go:hover {
  border-color: currentColor;
}

.stay {
  flex: 1;
  background: var(--leave-dialog-accent, var(--color-primary-glow));
  border-color: transparent;
  color: var(--leave-dialog-on-accent, var(--color-bg));
  font-weight: 700;
}
</style>
