<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import { t } from '../../i18n/messages'
import { paramError, paramNumber, type TunableParam } from '../../modules/strategyTuning'
import { useTwinStore } from '../../store/twinStore'

/** One number of a decision strategy (#652): a text field, as a number field hides what it cannot read. */
const props = defineProps<{ param: TunableParam; name: string }>()
const emit = defineEmits<{ typed: [text: string]; left: [text: string]; reset: [] }>()

const store = useTwinStore()
const id = useId()
const input = ref<HTMLInputElement | null>(null)
const error = computed(() => paramError(props.param.text, props.param.spec, store.fmt))
const number = (n: number): string => paramNumber(store.fmt, n)
const range = computed(() => {
  const { min, max, unit, default: own } = props.param.spec
  return t('setup.decisions.paramRange', { min: number(min), max: number(max), default: number(own), unit })
})

// the browser then treats the field as any other it rejects: Start opens its tab and the folded part, and goes to it
watch([error, input], () => input.value?.setCustomValidity(error.value ?? ''), { flush: 'post' })

async function reset(): Promise<void> {
  emit('reset')
  await nextTick()
  input.value?.focus() // the button is disabled now and would drop the focus
}
</script>

<template>
  <div class="param">
    <label :for="id">{{ param.label }}</label>
    <div class="entry">
      <input
        :id="id"
        ref="input"
        type="text"
        inputmode="decimal"
        autocomplete="off"
        :name="name"
        :value="param.text"
        :aria-invalid="error ? true : undefined"
        :aria-describedby="error ? `${id}-error ${id}-hint` : `${id}-hint`"
        @input="emit('typed', ($event.target as HTMLInputElement).value)"
        @change="emit('left', ($event.target as HTMLInputElement).value)"
      >
      <button
        type="button"
        :disabled="!param.changed"
        :aria-label="t('setup.decisions.paramResetLabel', { label: param.label })"
        @click="reset"
      >
        {{ t('setup.decisions.paramReset') }}
      </button>
    </div>
    <p
      v-if="error"
      :id="`${id}-error`"
      class="error"
      role="alert"
    >
      {{ error }}
    </p>
    <p :id="`${id}-hint`">
      {{ range }} {{ param.spec.description }}
    </p>
  </div>
</template>

<style scoped>
.param {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  font-size: 0.75rem;
  color: var(--tt-text-muted);
}

label {
  font-weight: 600;
  color: var(--tt-text);
}

p {
  margin: 0;
  line-height: 1.45;
}

.error {
  color: var(--tt-danger);
}

.entry {
  display: flex;
  gap: 0.4rem;
}

input,
button {
  height: 2rem;
  padding: 0 0.6rem;
  font: inherit;
  color: var(--tt-text);
  background: var(--tt-surface-sunken);
  border: 1px solid var(--tt-border);
  border-radius: 6px;
}

input {
  flex: 1;
  min-width: 0;
}

input[aria-invalid='true'] {
  border-color: var(--tt-danger-border);
}

input:focus-visible,
button:focus-visible {
  outline: none;
  border-color: var(--tt-accent);
  box-shadow: var(--tt-ring);
}

button {
  background: var(--tt-control);
  cursor: pointer;
}

button:disabled {
  opacity: 0.5;
  cursor: default;
}
</style>
