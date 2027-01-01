<script setup lang="ts">
import { SHORTCUT_HELP, TOUCH_HELP } from '../../modules/shortcuts'
import { t } from '../../i18n/messages'
import { useTwinStore } from '../../store/twinStore'

const store = useTwinStore()
/** A phone or tablet: fingers first, the keyboard folded away for whoever has one attached. */
const touch = window.matchMedia?.('(pointer: coarse)').matches ?? false
</script>

<template>
  <div
    class="backdrop"
    @click.self="store.setHelpOpen(false)"
  >
    <section
      class="help"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tt-help-title"
      data-testid="tt-shortcut-help"
    >
      <h2 id="tt-help-title">
        {{ t(touch ? 'shortcuts.touch.title' : 'shortcuts.title') }}
      </h2>
      <table
        v-if="touch"
        data-testid="tt-touch-help"
      >
        <tbody>
          <tr
            v-for="row in TOUCH_HELP"
            :key="row.keys"
          >
            <th scope="row">
              {{ t(row.keys) }}
            </th>
            <td>{{ t(row.action) }}</td>
          </tr>
        </tbody>
      </table>
      <component
        :is="touch ? 'details' : 'div'"
        class="keys"
      >
        <summary v-if="touch">
          {{ t('shortcuts.touch.keyboard') }}
        </summary>
        <table>
          <tbody>
            <tr
              v-for="row in SHORTCUT_HELP"
              :key="row.keys"
            >
              <th scope="row">
                <kbd>{{ t(row.keys) }}</kbd>
              </th>
              <td>{{ t(row.action) }}</td>
            </tr>
          </tbody>
        </table>
        <p class="note">
          {{ t('shortcuts.inputsNote') }}
        </p>
      </component>
      <div class="buttons">
        <button
          type="button"
          class="btn"
          data-testid="tt-help-guide"
          @click="store.setGuideOpen(true)"
        >
          {{ t('guide.openAll') }}
        </button>
        <button
          type="button"
          class="btn"
          @click="store.setHelpOpen(false)"
        >
          {{ t('shortcuts.close') }}
        </button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.backdrop {
  position: absolute;
  inset: 0;
  z-index: 40;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
  background: var(--tt-scrim);
  animation: tt-fade 0.16s var(--tt-ease);
}

@keyframes tt-fade {
  from {
    opacity: 0;
  }
}

.help {
  width: min(30rem, 100%);
  max-height: 100%;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 0.9rem;
  padding: 1.5rem 1.6rem;
  background: var(--tt-surface);
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-lg);
  box-shadow: var(--tt-shadow-lg);
  color: var(--tt-text);
  font-family: var(--tt-font);
  scrollbar-width: thin;
}

h2 {
  font-size: 1.25rem;
  font-weight: 700;
  letter-spacing: -0.015em;
}

table {
  border-collapse: collapse;
  font-size: var(--tt-text-md);
}

tr + tr {
  border-top: 1px solid var(--tt-hairline);
}

th {
  width: 6.5rem;
  padding: 0.45rem 0.8rem 0.45rem 0;
  text-align: left;
  font-weight: 400;
  white-space: nowrap;
}

td {
  padding: 0.45rem 0;
  color: var(--tt-text-muted);
}

kbd {
  display: inline-block;
  min-width: 1.7rem;
  padding: 0.15rem 0.45rem;
  border: 1px solid var(--tt-border-strong);
  border-bottom-width: 2px;
  border-radius: 6px;
  background: var(--tt-surface-raised);
  color: var(--tt-text);
  font-family: var(--tt-font-mono);
  font-size: 0.76rem;
  text-align: center;
}

.keys {
  display: grid;
  gap: 0.9rem;
}

summary {
  min-height: 2.75rem;
  align-content: center;
  color: var(--tt-text-muted);
  font-size: var(--tt-text-md);
  cursor: pointer;
}

.note {
  color: var(--tt-text-muted);
  font-size: var(--tt-text-sm);
}

.buttons {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
}

.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  height: 2.1rem;
  padding: 0 0.85rem;
  background: var(--tt-control);
  border: 1px solid var(--tt-hairline);
  border-radius: var(--tt-radius-sm);
  color: var(--tt-text);
  font-size: var(--tt-text-sm);
  font-weight: 550;
  white-space: nowrap;
  transition:
    background 0.12s var(--tt-ease),
    border-color 0.12s var(--tt-ease);
}

.btn:hover:not(:disabled) {
  background: var(--tt-control-hover);
  border-color: var(--tt-border-strong);
}

.btn.primary {
  background: var(--tt-accent);
  border-color: var(--tt-accent);
  color: var(--tt-on-accent);
  font-weight: 650;
}

.btn.primary:hover:not(:disabled) {
  background: var(--tt-accent-hover);
  border-color: var(--tt-accent-hover);
}

.btn:disabled {
  opacity: 0.45;
  cursor: default;
}

@media (pointer: coarse) {
  .btn {
    height: 2.75rem;
  }
}
</style>
