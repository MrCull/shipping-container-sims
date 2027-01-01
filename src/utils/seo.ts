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

export const HOME_TITLE = `Free Container Games Online: Puzzle, Crane and Port Challenges | ${SITE_NAME}`

/** The home page's visible headline in the prerendered HTML (the Vue page has its own styled one). */
export const HOME_HEADING = 'Free shipping container games and puzzle challenges in your browser'

export const HOME_DESCRIPTION =
  'Play free online container games: stack a tower in Contenga, solve ship stowage puzzles in Stowage Master, ' +
  'build a port in Box Empire, drive a crane in Lock & Load and beat yard puzzle challenges in Yardshift. ' +
  'No download, no sign-up.'

/** The closing line of every game page's description. */
export const PLAY_FREE_LINE = 'Play free in your browser on phone or desktop, no download or sign-up.'

/** Share image for the home page (in `public/`): 1200 by 630, the size link previews expect. */
export const HOME_SHARE_IMAGE_PATH = '/og-image.jpg'

/** A game's guide that is also a web page of its own, at `guidePath(id)`. */
export interface SeoGuide {
  /** The Markdown file, from the sim's folder. */
  file: string
  /** What it is, in search words; used as the page title and the text of links to it. */
  title: string
  description: string
}

/** The fields of a sim definition that its page metadata needs. */
export interface SeoSim {
  id: string
  title: string
  tagline: string
  description: string
  tags: string[]
  /** What the game is, in search words (e.g. "free container yard puzzle game"). */
  seoKind?: string
  /** Search phrases people use for this kind of game. */
  seoKeywords?: string[]
  guide?: SeoGuide
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export function simPath(id: string): string {
  return `/sim/${id}`
}

/** A static file the app's router does not know: link to it with a plain `<a>`, never a RouterLink. */
export function guidePath(id: string): string {
  return `${simPath(id)}/guide`
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** The game's name with what it is, e.g. "Yardshift: Free container yard puzzle game". */
export function simPageHeading(sim: SeoSim): string {
  return sim.seoKind ? `${sim.title}: ${capitalise(sim.seoKind)}` : sim.title
}

export function simPageTitle(sim: SeoSim): string {
  return `${simPageHeading(sim)} | ${SITE_NAME}`
}

export function simPageDescription(sim: SeoSim): string {
  const tagline = sim.tagline.trim()
  const joined = /[.!?]$/.test(tagline) ? `${tagline} ${sim.description}` : `${tagline}. ${sim.description}`
  const body = joined.replace(/\s+/g, ' ').trim()
  return /[.!?]$/.test(body) ? `${body} ${PLAY_FREE_LINE}` : `${body}. ${PLAY_FREE_LINE}`
}

/** Every search phrase for a game: its kind, its keywords and its tags, without repeats. */
export function simKeywords(sim: SeoSim): string[] {
  const all = [sim.seoKind, ...(sim.seoKeywords ?? []), ...sim.tags.map((t) => `${t.toLowerCase()} game`)]
  return [...new Set(all.filter((k): k is string => Boolean(k)))]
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
        '@type': 'Organization',
        name: SITE_NAME,
        url: absoluteUrl('/', origin),
        logo: absoluteUrl('/favicon.svg', origin),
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

/** schema.org data for one game's page: the game and its breadcrumb trail back to the home page. */
export function simJsonLd(sim: SeoSim, imageUrl: string | undefined, origin: string = SITE_ORIGIN): object {
  const url = absoluteUrl(simPath(sim.id), origin)
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'VideoGame',
        name: sim.title,
        headline: simPageHeading(sim),
        description: simPageDescription(sim),
        url,
        ...(imageUrl ? { image: imageUrl } : {}),
        genre: sim.tags,
        keywords: simKeywords(sim).join(', '),
        gamePlatform: ['Web browser', 'Mobile', 'Desktop'],
        playMode: 'SinglePlayer',
        applicationCategory: 'GameApplication',
        operatingSystem: 'Any',
        isAccessibleForFree: true,
        inLanguage: 'en',
        isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: absoluteUrl('/', origin) },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Games', item: absoluteUrl('/', origin) },
          { '@type': 'ListItem', position: 2, name: sim.title, item: url },
        ],
      },
    ],
  }
}

/** schema.org data of a game's guide page: the article, the game it is about, and the trail back to the home page. */
export function guideJsonLd(sim: SeoSim, guide: SeoGuide, imageUrl: string): object {
  const url = absoluteUrl(guidePath(sim.id))
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'TechArticle',
        headline: guide.title,
        description: guide.description,
        url,
        image: imageUrl,
        inLanguage: 'en',
        isAccessibleForFree: true,
        about: { '@type': 'VideoGame', name: sim.title, url: absoluteUrl(simPath(sim.id)) },
        publisher: { '@type': 'Organization', name: SITE_NAME, url: absoluteUrl('/') },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Games', item: absoluteUrl('/') },
          { '@type': 'ListItem', position: 2, name: sim.title, item: absoluteUrl(simPath(sim.id)) },
          { '@type': 'ListItem', position: 3, name: 'Guide', item: url },
        ],
      },
    ],
  }
}
