<script setup lang="ts">
/**
 * The Dashboard, or info window: one full-size panel over the 3D view that shows any page of the registry (`pages.ts`), with the path to
 * it, tabs beside it, the machine picker, Back and Close. It knows no page by name. Data is read once a second, only
 * while the window is mounted (open).
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import InfoLink from './InfoLink.vue'
import { PAGE_COMPONENTS } from './pageComponents'
import TtButton from '../ui/TtButton.vue'
import TtTabs from '../ui/TtTabs.vue'
import type { InfoLinkTo } from './pages'
import { pageKey } from '../../modules/infoPages'
import { useInfoStore } from '../../store/infoStore'
import { t } from '../../i18n/messages'

const REFRESH_MS = 1000

const info = useInfoStore()
const root = ref<HTMLElement | null>(null)
const heading = ref<HTMLElement | null>(null)
const body = ref<HTMLElement | null>(null)

const def = computed(() => info.def)
const current = computed(() => (info.page ? pageKey(info.page) : ''))
const id = computed(() => (info.page && 'id' in info.page ? info.page.id : undefined))
const data = computed(() => (def.value?.query && info.data?.query === def.value.query ? info.data.value : null))
const asTabs = (links: InfoLinkTo[] = []) => links.map((x) => ({ id: pageKey(x.to), label: x.label }))
const tabs = computed(() => asTabs(def.value?.tabs))
const subTabs = computed(() => asTabs(def.value?.subTabs))

/** The machine or block `by` places along; the page of them all in the picker is passed over. */
function step(by: number): void {
  const list = def.value?.machines.filter((m) => m.to.page === info.page?.page) ?? []
  const at = list.findIndex((m) => pageKey(m.to) === current.value)
  const next = list[(at + by + list.length) % list.length]
  if (next) info.open(next.to)
}

function openKey(key: string): void {
  const link = [...(def.value?.tabs ?? []), ...(def.value?.subTabs ?? []), ...(def.value?.machines ?? [])].find((x) => pageKey(x.to) === key)
  if (link) info.open(link.to)
}

let timer: ReturnType<typeof setInterval> | null = null
let openedFrom: Element | null = null
onMounted(() => {
  openedFrom = document.activeElement
  heading.value?.focus()
  timer = setInterval(() => void info.refresh(), REFRESH_MS)
})
onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
  if (openedFrom instanceof HTMLElement && openedFrom.isConnected) openedFrom.focus({ preventScroll: true })
})

// a new page starts at its top; focus follows only when the link that led here is gone with the old page
watch(current, async () => {
  await nextTick()
  if (body.value) body.value.scrollTop = 0
  if (!root.value?.contains(document.activeElement)) heading.value?.focus()
})
</script>

<template>
  <section
    v-if="def"
    ref="root"
    class="info"
    data-testid="tt-info"
    data-tt-popup
    :data-page="current"
    :aria-label="t('dashboard.title')"
  >
    <div
      ref="body"
      class="scroll"
    >
      <div
        class="page"
        :class="{ wide: def.wide }"
      >
        <header>
          <div class="top">
            <TtButton
              v-if="info.canGoBack"
              icon="prev"
              data-testid="tt-info-back"
              @click="info.back()"
            >
              {{ t('info.back') }}
            </TtButton>
            <nav
              v-if="def.path.length > 0"
              class="path"
              :aria-label="t('info.path')"
              data-testid="tt-info-path"
            >
              <template
                v-for="p in def.path"
                :key="pageKey(p.to)"
              >
                <InfoLink :to="p.to">
                  {{ p.label }}
                </InfoLink>
                <span aria-hidden="true">›</span>
              </template>
            </nav>
            <h2
              ref="heading"
              tabindex="-1"
              data-testid="tt-info-title"
            >
              {{ def.title }}
            </h2>
            <div
              v-if="def.machines.length > 0"
              class="tools"
            >
              <TtButton
                v-if="def.entityId"
                icon="prev"
                :aria-label="t('info.prev')"
                :title="t('info.prev')"
                data-testid="tt-info-prev"
                @click="step(-1)"
              />
              <select
                :value="current"
                :aria-label="t('info.pick')"
                data-testid="tt-info-pick"
                @change="openKey(($event.target as HTMLSelectElement).value)"
              >
                <option
                  v-for="m in def.machines"
                  :key="pageKey(m.to)"
                  :value="pageKey(m.to)"
                >
                  {{ m.label }}
                </option>
              </select>
              <TtButton
                v-if="def.entityId"
                icon-after="next"
                :aria-label="t('info.next')"
                :title="t('info.next')"
                data-testid="tt-info-next-machine"
                @click="step(1)"
              />
              <TtButton
                v-if="def.entityId"
                icon="target"
                data-testid="tt-info-show-3d"
                @click="info.showIn3D(def.entityId)"
              >
                {{ t('info.show3d') }}
              </TtButton>
            </div>
            <span
              v-if="def.machines.length === 0"
              class="hint"
            >{{ t('dashboard.hint') }}</span>
            <TtButton
              class="close"
              icon="close"
              :aria-label="t('info.close')"
              :title="t('info.close')"
              data-testid="tt-info-close"
              @click="info.close()"
            />
          </div>
          <div
            v-if="tabs.length > 0"
            class="tabs"
          >
            <TtTabs
              pages
              :model-value="def.tab ? pageKey(def.tab) : ''"
              :options="tabs"
              :label="t('dashboard.tabs')"
              testid="tt-info-main"
              @update:model-value="openKey"
            />
            <TtTabs
              v-if="subTabs.length > 1"
              pages
              :model-value="current"
              :options="subTabs"
              :label="t('info.tabs')"
              testid="tt-info-tab"
              @update:model-value="openKey"
            />
          </div>
        </header>
        <component
          :is="PAGE_COMPONENTS[def.view]"
          v-if="data || !def.query"
          :id="id"
          :data="data"
        />
        <p
          v-else
          class="loading"
          role="status"
        >
          {{ t('info.loading') }}
        </p>
      </div>
    </div>
  </section>
</template>

<style scoped src="./infoPage.css"></style>
<style scoped>
.info {
  position: absolute;
  inset: 0;
  z-index: 10; /* over the overlay bar (9) */
  background: var(--tt-bg);
  color: var(--tt-text);
  font-family: var(--tt-font);
  font-variant-numeric: tabular-nums;
}

.scroll {
  height: 100%;
  overflow-y: auto;
  scrollbar-gutter: stable; /* a drawing sized by the width must not make the bar come and go */
}

.page {
  --pad: clamp(0.75rem, 2.5vw, 1.75rem);

  container: info / inline-size;
  max-width: 80rem;
  margin: 0 auto;
  padding: 0 var(--pad) 2rem;
}

.page.wide {
  max-width: none;
}

.tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 1rem;
}

.hint {
  margin-left: auto;
  color: var(--tt-text-muted);
  font-size: var(--tt-text-sm);
}

header {
  position: sticky;
  z-index: 2;
  top: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr); /* a wide picker shrinks; the page does not get wider than a phone */
  gap: 0.7rem;
  justify-items: start;
  margin: 0 calc(-1 * var(--pad));
  padding: 0.7rem var(--pad);
  background: var(--tt-bg);
}

.top,
.tools {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.top {
  gap: 0.5rem 0.75rem;
  width: 100%;
}

.path {
  display: flex;
  flex-wrap: wrap;
  gap: 0 0.5rem;
  color: var(--tt-text-muted);
  font-size: 1.05rem;
  font-weight: 500;
  white-space: nowrap;
}

h2 {
  font-size: 1.4rem;
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.15;
  white-space: nowrap;
}

h2:focus {
  outline: none;
}

.tools {
  margin-left: auto;
}

.close:first-child,
h2 + .close {
  margin-left: auto;
}

select {
  min-height: 2.75rem;
  padding: 0 0.7rem;
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-sm);
  background: var(--tt-surface-raised);
  color: var(--tt-text);
  font: inherit;
  font-size: var(--tt-text-md);
}

@container info (max-width: 56rem) {
  .top {
    flex-wrap: wrap;
  }

  .hint {
    display: none;
  }

  .tools {
    order: 1;
    width: 100%;
  }

  .tools select {
    flex: 1;
    min-width: 0;
  }

  .close {
    margin-left: auto;
  }
}

/* on a phone the header does not stay in the way, and Back stands for the path, so the close button keeps its corner */
@container info (max-width: 34rem) {
  .path {
    display: none;
  }

  h2 {
    flex: 1;
    min-width: 0;
    white-space: normal;
  }

  header {
    position: static;
  }
}

.loading {
  padding: 1rem 0;
  color: var(--tt-text-muted);
}
</style>
