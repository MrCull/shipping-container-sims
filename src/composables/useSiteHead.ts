import { watch } from 'vue'
import type { SimDefinition } from '@/types/sim'
import {
  HOME_DESCRIPTION,
  HOME_SHARE_IMAGE_PATH,
  HOME_TITLE,
  SITE_NAME,
  SITE_ORIGIN,
  absoluteUrl,
  simPageDescription,
  simPageTitle,
  simPath,
} from '@/utils/seo'

/** Production site origin; override with VITE_SITE_ORIGIN in .env for previews. */
export function getSiteOrigin(): string {
  const fromEnv = import.meta.env.VITE_SITE_ORIGIN
  if (typeof fromEnv === 'string' && fromEnv.length > 0) {
    return fromEnv.replace(/\/$/, '')
  }
  return SITE_ORIGIN
}

function ensureMeta(attr: 'name' | 'property', key: string): HTMLMetaElement {
  const selector = attr === 'name' ? `meta[name="${key}"]` : `meta[property="${key}"]`
  let el = document.head.querySelector(selector) as HTMLMetaElement | null
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(attr, key)
    document.head.appendChild(el)
  }
  return el
}

function setLinkRel(rel: string, href: string): void {
  let el = document.head.querySelector(`link[rel="${rel}"]`) as HTMLLinkElement | null
  if (!el) {
    el = document.createElement('link')
    el.rel = rel
    document.head.appendChild(el)
  }
  el.href = href
}

export function applySiteMeta(opts: {
  title: string
  description: string
  canonicalPath: string
  /** Root-relative or absolute share image; defaults to the home share image. */
  image?: string
  /** false marks the page noindex (an unknown game). */
  indexable?: boolean
}): void {
  const origin = getSiteOrigin()
  const canonical = absoluteUrl(opts.canonicalPath, origin)
  const image = absoluteUrl(opts.image ?? HOME_SHARE_IMAGE_PATH, origin)

  document.title = opts.title

  ensureMeta('name', 'description').content = opts.description
  ensureMeta('name', 'robots').content = opts.indexable === false ? 'noindex, follow' : 'index, follow'
  setLinkRel('canonical', canonical)

  ensureMeta('property', 'og:type').content = 'website'
  ensureMeta('property', 'og:site_name').content = SITE_NAME
  ensureMeta('property', 'og:title').content = opts.title
  ensureMeta('property', 'og:description').content = opts.description
  ensureMeta('property', 'og:url').content = canonical
  ensureMeta('property', 'og:image').content = image

  ensureMeta('name', 'twitter:card').content = 'summary_large_image'
  ensureMeta('name', 'twitter:title').content = opts.title
  ensureMeta('name', 'twitter:description').content = opts.description
  ensureMeta('name', 'twitter:image').content = image
}

export function setHomePageMeta(): void {
  applySiteMeta({
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    canonicalPath: '/',
  })
}

export function setSimPageMeta(sim: SimDefinition): void {
  applySiteMeta({
    title: simPageTitle(sim),
    description: simPageDescription(sim),
    canonicalPath: simPath(sim.id),
    image: sim.cardImage,
    indexable: sim.status === 'playable',
  })
}

export function setSimNotFoundMeta(simId: string): void {
  applySiteMeta({
    title: `Game not found | ${SITE_NAME}`,
    description: `No game matches “${simId}” on ${SITE_NAME}. Browse container stacking, stowage, crane and tycoon games on the home page.`,
    canonicalPath: '/',
    indexable: false,
  })
}

/** Call from SimPage: keeps document title and meta in sync when sim loads or route changes. */
export function watchSimHead(
  getSim: () => SimDefinition | undefined,
  getSimId: () => string,
): () => void {
  return watch(
    () => [getSimId(), getSim()] as const,
    ([id, sim]) => {
      if (sim) setSimPageMeta(sim)
      else setSimNotFoundMeta(id)
    },
    { immediate: true },
  )
}
