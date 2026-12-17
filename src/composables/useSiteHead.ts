import { watch } from 'vue'
import {
  absoluteUrl,
  homeMeta,
  jsonLdText,
  normaliseOrigin,
  notFoundMeta,
  simMeta,
  SITE_NAME,
  type PageMeta,
} from '@/seo/siteMeta'
import type { SimDefinition } from '@/types/sim'

/**
 * Keeps the live document head in step with the route. The tags come from `src/seo/siteMeta.ts`, the same module
 * the build uses to write each page's static head (`vite-seo-pages.ts`), so what a crawler reads before JavaScript
 * matches what the app sets after.
 */

/** Production site origin; override with VITE_SITE_ORIGIN in .env for previews. */
export function getSiteOrigin(): string {
  return normaliseOrigin(import.meta.env.VITE_SITE_ORIGIN)
}

function ensureMeta(attr: 'name' | 'property', key: string): HTMLMetaElement {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`)
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(attr, key)
    document.head.appendChild(el)
  }
  return el
}

function removeMeta(attr: 'name' | 'property', key: string): void {
  document.head.querySelector(`meta[${attr}="${key}"]`)?.remove()
}

function setLinkRel(rel: string, href: string): void {
  let el = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`)
  if (!el) {
    el = document.createElement('link')
    el.rel = rel
    document.head.appendChild(el)
  }
  el.href = href
}

function setJsonLd(data: Record<string, unknown>): void {
  let el = document.head.querySelector<HTMLScriptElement>('script#seo-jsonld')
  if (!el) {
    el = document.createElement('script')
    el.type = 'application/ld+json'
    el.id = 'seo-jsonld'
    document.head.appendChild(el)
  }
  el.textContent = jsonLdText(data)
}

export function applyPageMeta(meta: PageMeta): void {
  const origin = getSiteOrigin()
  const canonical = absoluteUrl(origin, meta.path)

  document.title = meta.title
  ensureMeta('name', 'description').content = meta.description
  ensureMeta('name', 'robots').content = meta.robots
  setLinkRel('canonical', canonical)

  ensureMeta('property', 'og:type').content = meta.ogType
  ensureMeta('property', 'og:site_name').content = SITE_NAME
  ensureMeta('property', 'og:title').content = meta.title
  ensureMeta('property', 'og:description').content = meta.description
  ensureMeta('property', 'og:url').content = canonical
  ensureMeta('name', 'twitter:title').content = meta.title
  ensureMeta('name', 'twitter:description').content = meta.description

  if (meta.image) {
    const image = absoluteUrl(origin, meta.image)
    ensureMeta('property', 'og:image').content = image
    ensureMeta('name', 'twitter:image').content = image
    ensureMeta('name', 'twitter:card').content = 'summary_large_image'
  } else {
    removeMeta('property', 'og:image')
    removeMeta('name', 'twitter:image')
    ensureMeta('name', 'twitter:card').content = 'summary'
  }

  setJsonLd(meta.jsonLd)
}

export function setHomePageMeta(sims: readonly SimDefinition[]): void {
  applyPageMeta(homeMeta(sims, getSiteOrigin()))
}

export function setSimPageMeta(sim: SimDefinition): void {
  applyPageMeta(simMeta(sim, getSiteOrigin()))
}

export function setSimNotFoundMeta(simId: string): void {
  applyPageMeta(notFoundMeta(simId))
}

/** Call from SimPage: keeps document title and meta in sync when sim loads or route changes. */
export function watchSimHead(
  getSim: () => SimDefinition | undefined,
  getSimId: () => string,
): () => void {
  return watch(
    () => [getSimId(), getSim()] as const,
    ([id, sim]) => {
      if (sim && sim.status === 'playable') setSimPageMeta(sim)
      else if (sim) applyPageMeta({ ...simMeta(sim, getSiteOrigin()), robots: 'noindex, follow' })
      else setSimNotFoundMeta(id)
    },
    { immediate: true },
  )
}
