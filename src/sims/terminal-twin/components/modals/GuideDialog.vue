<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { parseGuide } from '@/utils/guideText'
import { guidePath } from '@/utils/seo'
import guide from '../../docs/user-guide.md?raw'
import { GUIDE_SECTIONS } from '../../modules/guideSections'
import { t } from '../../i18n/messages'
import { useTwinStore } from '../../store/twinStore'
import TtIcon from '../ui/TtIcon.vue'
import GuideSpans from './GuideSpans.vue'

/**
 * The user guide over the start screen or a run: contents on the left (a row on top on a phone), the text beside it. The
 * text is `docs/user-guide.md`, the same file people read in the repository.
 */
const store = useTwinStore()
const blocks = parseGuide(guide)
const contents = computed(() => blocks.flatMap((b) => (b.kind === 'heading' && b.level === 2 ? [b] : [])))
const body = ref<HTMLElement | null>(null)
/** Where the focus goes back to. Opened from the shortcuts window, that button is gone, so the top bar's takes it. */
const openedFrom = document.activeElement === document.body ? document.querySelector('[data-testid=tt-guide-button]') : document.activeElement

function go(id: string): void {
  body.value?.querySelector(`[id="guide-${id}"]`)?.scrollIntoView({ block: 'start' })
  body.value?.focus({ preventScroll: true })
}

// The text has the focus, so that the arrow keys, Page Down and Space scroll it at once.
onMounted(() => (store.guideSection ? go(GUIDE_SECTIONS[store.guideSection]) : body.value?.focus()))
onBeforeUnmount(() => {
  if (openedFrom instanceof HTMLElement) openedFrom.focus({ preventScroll: true })
})
</script>

<template>
  <div
    class="backdrop"
    @click.self="store.setGuideOpen(false)"
  >
    <section
      class="guide"
      role="dialog"
      aria-modal="true"
      aria-labelledby="guide-terminal-twin-guide"
      data-testid="tt-guide"
    >
      <nav :aria-label="t('guide.contents')">
        <button
          v-for="h in contents"
          :key="h.id"
          type="button"
          @click="go(h.id)"
        >
          {{ h.text }}
        </button>
        <!-- the same text as a page of its own, to share or keep beside a run -->
        <a
          :href="guidePath('terminal-twin')"
          target="_blank"
          data-testid="tt-guide-page"
        >{{ t('guide.page') }}</a>
      </nav>
      <div
        ref="body"
        class="body"
        tabindex="-1"
        data-testid="tt-guide-body"
      >
        <template
          v-for="(b, i) in blocks"
          :key="i"
        >
          <component
            :is="`h${b.level + 1}`"
            v-if="b.kind === 'heading'"
            :id="`guide-${b.id}`"
          >
            {{ b.text }}
          </component>
          <p v-else-if="b.kind === 'paragraph'">
            <GuideSpans
              :spans="b.spans"
              @go="go"
            />
          </p>
          <component
            :is="b.ordered ? 'ol' : 'ul'"
            v-else-if="b.kind === 'list'"
          >
            <li
              v-for="(item, j) in b.items"
              :key="j"
            >
              <GuideSpans
                :spans="item"
                @go="go"
              />
            </li>
          </component>
          <div
            v-else
            class="table"
          >
            <table>
              <thead>
                <tr>
                  <th
                    v-for="(cell, j) in b.head"
                    :key="j"
                    scope="col"
                  >
                    <GuideSpans
                      :spans="cell"
                      @go="go"
                    />
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="(row, j) in b.rows"
                  :key="j"
                >
                  <td
                    v-for="(cell, k) in row"
                    :key="k"
                  >
                    <GuideSpans
                      :spans="cell"
                      @go="go"
                    />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </div>
      <button
        type="button"
        class="close"
        :title="t('guide.close')"
        :aria-label="t('guide.close')"
        data-testid="tt-guide-close"
        @click="store.setGuideOpen(false)"
      >
        <TtIcon name="close" />
      </button>
    </section>
  </div>
</template>

<style scoped>
.backdrop {
  position: absolute;
  inset: 0;
  z-index: 70; /* over the start screen, as the saves dialog */
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
  background: var(--tt-scrim);
}

.guide {
  position: relative;
  display: grid;
  grid-template-columns: 14.5rem minmax(0, 1fr);
  width: min(68rem, 100%);
  height: 100%;
  overflow: hidden;
  background: var(--tt-surface);
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-lg);
  box-shadow: var(--tt-shadow-lg);
  color: var(--tt-text);
  font-family: var(--tt-font);
}

nav {
  display: flex;
  flex-direction: column;
  gap: 0.1rem;
  overflow: auto;
  padding: 1.2rem 0.7rem;
  background: var(--tt-surface-sunken);
  border-right: 1px solid var(--tt-border);
  scrollbar-width: thin;
}

nav button,
nav a {
  flex: none;
  padding: 0.42rem 0.7rem;
  background: none;
  border: none;
  border-radius: var(--tt-radius-sm);
  color: var(--tt-text-muted);
  font: inherit;
  font-size: var(--tt-text-md);
  text-align: left;
  cursor: pointer;
}

nav a {
  color: var(--tt-accent);
  text-decoration: none;
}

nav button:hover,
nav a:hover {
  background: var(--tt-surface-hover);
  color: var(--tt-text);
}

nav button:focus-visible,
nav a:focus-visible,
.close:focus-visible {
  outline: none;
  box-shadow: var(--tt-ring);
}

.body {
  overflow: auto;
  padding: 1.6rem 2rem 3rem;
  outline: none;
  font-size: 0.95rem;
  line-height: 1.6;
  scrollbar-width: thin;
}

.body > * {
  max-width: 46rem;
}

h2 {
  margin-right: 2.5rem;
  font-size: 1.7rem;
  font-weight: 750;
  letter-spacing: -0.025em;
}

h3 {
  margin-top: 2.4rem;
  padding-top: 1.2rem;
  border-top: 1px solid var(--tt-border);
  font-size: 1.3rem;
  font-weight: 700;
  letter-spacing: -0.015em;
}

h4 {
  margin-top: 1.4rem;
  font-size: 1.02rem;
  font-weight: 650;
}

p,
ul,
ol,
.table {
  margin: 0.7rem 0 0;
}

ul,
ol {
  display: grid;
  gap: 0.35rem;
  padding-left: 1.3rem;
}

ul {
  list-style: disc;
}

ol {
  list-style: decimal;
}

.table {
  overflow-x: auto;
}

table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--tt-text-md);
  line-height: 1.45;
}

th,
td {
  padding: 0.45rem 0.8rem 0.45rem 0;
  border-bottom: 1px solid var(--tt-hairline);
  text-align: left;
  vertical-align: top;
}

th {
  color: var(--tt-text-muted);
  font-weight: 600;
}

td:first-child {
  min-width: 7rem;
}

td :deep(code) {
  white-space: nowrap;
}

.close {
  position: absolute;
  top: 0.9rem;
  right: 1rem;
  display: grid;
  place-items: center;
  width: 2.2rem;
  height: 2.2rem;
  background: var(--tt-surface-raised);
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-sm);
  color: var(--tt-text);
  cursor: pointer;
}

/* The page's own Menu and sound buttons lie over the top edge: start below them where the guide would reach them. */
@media (max-width: 1300px) {
  .backdrop {
    padding-top: 3.7rem;
  }
}

@media (max-width: 720px) {
  .backdrop {
    padding: 3.7rem 0 0;
  }

  /* With a run on screen, a phone keeps the page header in a row of its own above the sim. */
  .terminal-twin:has(.tt-topbar) .backdrop {
    padding: 0;
  }

  .guide {
    grid-template-rows: auto minmax(0, 1fr);
    grid-template-columns: minmax(0, 1fr);
    border: none;
    border-radius: 0;
  }

  nav {
    flex-direction: row;
    padding: 0.8rem 4rem 0.8rem 0.6rem;
    border-right: none;
    border-bottom: 1px solid var(--tt-border);
    scrollbar-width: none;
  }

  nav button,
  nav a {
    white-space: nowrap;
  }

  .close {
    top: 0.7rem;
    right: 0.7rem;
  }

  .body {
    padding: 1.2rem 1.1rem 3rem;
  }

  /* Readable columns that scroll sideways, rather than one word to a line. */
  td:not(:first-child) {
    min-width: 10rem;
  }
}
</style>
