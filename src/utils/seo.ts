/**
 * Search and share metadata shared by the browser (`src/composables/useSiteHead.ts`) and the build
 * (`vite-plugins/seoPages.ts`, which writes the sitemap, robots.txt and one prerendered HTML head per game).
 * Pure: no DOM, no Vite env, no `@/` imports, so the Vite config can load it too.
 */

/**
 * The site's one public origin. The bare domain redirects here (Cloudflare), so canonicals, the sitemap and share
 * URLs must name www, or search engines see every canonical URL redirect.
 */
export const SITE_ORIGIN = 'https://www.container-games.net'

export const SITE_NAME = 'Shipping Container Sims'

export const HOME_TITLE = `${SITE_NAME} | Free shipping container games in your browser`

export const HOME_DESCRIPTION =
  'Free shipping container games in your browser: stack towers in Contenga, plan vessel stowage in Stowage Master, ' +
  'run a terminal in Box Empire, drive a ship-to-shore crane in Lock & Load and dig out boxes in Yardshift. ' +
  'No install, no sign-up.'

/** Share image for the home page (in `public/`): 1200 by 630, the size link previews expect. */
export const HOME_SHARE_IMAGE_PATH = '/og-image.jpg'

/** The fields of a sim definition that its page metadata needs. */
export interface SeoSim {
  id: string
  title: string
  tagline: string
  description: string
  tags: string[]
}

export function simPath(id: string): string {
  return `/sim/${id}`
}

export function simPageTitle(sim: SeoSim): string {
  return `${sim.title} | ${SITE_NAME}`
}

export function simPageDescription(sim: SeoSim): string {
  const tagline = sim.tagline.trim()
  const joined = /[.!?]$/.test(tagline) ? `${tagline} ${sim.description}` : `${tagline}. ${sim.description}`
  return joined.replace(/\s+/g, ' ').trim()
}

/** An absolute URL on the site for a root-relative path (already absolute URLs pass through). */
export function absoluteUrl(path: string, origin: string = SITE_ORIGIN): string {
  if (/^https?:\/\//.test(path)) return path
  return `${origin.replace(/\/$/, '')}${path.startsWith('/') ? path : `/${path}`}`
}

/** schema.org data for the home page: the site and the list of games on it. */
export function homeJsonLd(sims: readonly SeoSim[], origin: string = SITE_ORIGIN): object {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        name: SITE_NAME,
        url: absoluteUrl('/', origin),
        description: HOME_DESCRIPTION,
        inLanguage: 'en',
      },
      {
        '@type': 'ItemList',
        name: `Games on ${SITE_NAME}`,
        itemListElement: sims.map((sim, i) => ({
          '@type': 'ListItem',
          position: i + 1,
          name: sim.title,
          url: absoluteUrl(simPath(sim.id), origin),
        })),
      },
    ],
  }
}

/** schema.org data for one game's page. */
export function simJsonLd(sim: SeoSim, imageUrl: string | undefined, origin: string = SITE_ORIGIN): object {
  return {
    '@context': 'https://schema.org',
    '@type': 'VideoGame',
    name: sim.title,
    description: simPageDescription(sim),
    url: absoluteUrl(simPath(sim.id), origin),
    ...(imageUrl ? { image: imageUrl } : {}),
    genre: sim.tags,
    gamePlatform: 'Web browser',
    applicationCategory: 'Game',
    operatingSystem: 'Any',
    isAccessibleForFree: true,
    inLanguage: 'en',
    isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: absoluteUrl('/', origin) },
  }
}
