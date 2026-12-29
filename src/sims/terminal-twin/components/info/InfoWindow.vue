<script setup lang="ts">
/**
 * The info window: one full-size panel over the 3D view that shows any page of the registry (`pages.ts`), with the path to
 * it, tabs beside it, the machine picker, Back and Close. It knows no page by name. Data is read once a second, only
 * while the window is mounted (open).
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import InfoLink from './InfoLink.vue'
import TtButton from '../ui/TtButton.vue'
import TtTabs from '../ui/TtTabs.vue'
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
const data = computed(() => (def.value && info.data?.query === def.value.query ? info.data.value : null))
const tabs = computed(() => (def.value?.tabs ?? []).map((x) => ({ id: pageKey(x.to), label: x.label })))

/** The machine `by` places along; the first entry of the picker is the page of them all. */
function step(by: number): void {
  const list = def.value?.machines.slice(1) ?? []
  const at = list.findIndex((m) => pageKey(m.to) === current.value)
  const next = list[(at + by + list.length) % list.length]
  if (next) info.open(next.to)
}

function openKey(key: string): void {
  const link = [...(def.value?.tabs ?? []), ...(def.value?.machines ?? [])].find((x) => pageKey(x.to) === key)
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
    :aria-label="t('info.window')"
  >
    <div
      ref="body"
      class="scroll"
    >
      <div class="page">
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
              <span aria-current="page">{{ def.title }}</span>
            </nav>
            <TtButton
              class="close"
              icon="close"
              :aria-label="t('info.close')"
              :title="t('info.close')"
              data-testid="tt-info-close"
              @click="info.close()"
            />
          </div>
          <div class="title">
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
                data-testid="tt-info-prev"
                @click="step(-1)"
              >
                {{ t('info.prev') }}
              </TtButton>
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
                data-testid="tt-info-next-machine"
                @click="step(1)"
              >
                {{ t('info.next') }}
              </TtButton>
              <TtButton
                v-if="def.entityId"
                icon="target"
                data-testid="tt-info-show-3d"
                @click="info.showIn3D(def.entityId)"
              >
                {{ t('info.show3d') }}
              </TtButton>
            </div>
          </div>
          <TtTabs
            v-if="tabs.length > 1"
            pages
            :model-value="current"
            :options="tabs"
            :label="t('info.tabs')"
            testid="tt-info-tab"
            @update:model-value="openKey"
          />
        </header>
        <component
          :is="def.component"
          v-if="data"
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
  z-index: 10; /* over the overlay bar (9), under the dashboard, which comes later in the page */
  background: var(--tt-surface);
  color: var(--tt-text);
  font-family: var(--tt-font);
  font-variant-numeric: tabular-nums;
}

.scroll {
  height: 100%;
  overflow-y: auto;
}

.page {
  container: info / inline-size;
  max-width: 80rem;
  margin: 0 auto;
  padding: 0.75rem clamp(0.75rem, 2.5vw, 1.75rem) 2rem;
}

.top,
.title,
.tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem 0.75rem;
}

.top {
  flex-wrap: nowrap;
}

.path {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem 0.5rem;
  color: var(--tt-text-muted);
  font-size: var(--tt-text-md);
  font-weight: 500;
}

.close {
  margin-left: auto;
}

.title {
  justify-content: space-between;
  margin: 0.5rem 0 0.75rem;
}

h2 {
  font-size: 1.6rem;
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.15;
}

h2:focus {
  outline: none;
}

select {
  min-height: 2.75rem;
  padding: 0 0.7rem;
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-sm);
  background: var(--tt-surface-raised);
  color: var(--tt-text);
  font: inherit;
  font-size: 1rem;
}

@container info (max-width: 34rem) {
  .tools {
    width: 100%;
  }

  select {
    flex: 1 1 100%;
    order: -1;
  }
}

.loading {
  padding: 1rem 0;
  color: var(--tt-text-muted);
}
</style>
