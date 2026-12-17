/**
 * Search and share metadata for every page, as pure data: no DOM, no Vue, no `import.meta.env`.
 *
 * Two callers build the same head from it, so a page reads the same to every visitor:
 * - `src/composables/useSiteHead.ts` updates the live document as the router moves (browsers and Google's renderer);
 * - `vite-seo-pages.ts` writes it into the static HTML at build time (`dist/index.html` and one
 *   `dist/sim/<id>/index.html` per playable sim), plus `sitemap.xml`, for crawlers and link previews
 *   (Slack, Discord, X, Facebook) that never run the app's JavaScript.
 */

export const SITE_NAME = 'Shipping Container Sims'
export const DEFAULT_SITE_ORIGIN = 'https://container-games.net'
export const SITE_LANGUAGE = 'en'

/** The fields of a `SimDefinition` that the head uses (kept structural so the build can pass loaded definitions). */
export interface SeoSim {
  id: string
  title: string
  tagline: string
  description: string
  status: string
  tags: string[]
  order?: number
  /** Site-relative or absolute URL of the 16:9 cover; used as the share image. */
  cardImage?: string
}

export interface PageMeta {
  title: string
  description: string
  /** Site-relative path, starting with `/`. */
  path: string
  /** Site-relative or absolute share image URL; omitted means no image tags. */
  image?: string
  robots: 'index, follow' | 'noindex, follow'
  ogType: 'website'
  jsonLd: Record<string, unknown>
}

/** Playable sims in home page order (by `order`, then title). */
export function playableSims<T extends SeoSim>(sims: readonly T[]): T[] {
  return sims
    .filter(s => s.status === 'playable')
    .sort((a, b) => (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER) || a.title.localeCompare(b.title))
}

export function normaliseOrigin(origin: string | undefined): string {
  const o = (origin ?? '').trim().replace(/\/+$/, '')
  return o.length > 0 ? o : DEFAULT_SITE_ORIGIN
}

/** Absolute URL for a site path; an absolute URL is returned unchanged. */
export function absoluteUrl(origin: string, pathOrUrl: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl
  return `${normaliseOrigin(origin)}${pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`}`
}

export function simPath(id: string): string {
  return `/sim/${id}`
}

/** A cover URL a crawler can fetch (site path or http URL); an inlined `data:` URL is no share image. */
function shareImage(url: string | undefined): string | undefined {
  return url && /^(\/|https?:\/\/)/i.test(url) ? url : undefined
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/** "A, B and C" */
function listTitles(titles: string[]): string {
  if (titles.length <= 1) return titles.join('')
  return `${titles.slice(0, -1).join(', ')} and ${titles[titles.length - 1]}`
}

const HOME_TITLE = `${SITE_NAME} | Free shipping container games in your browser`

function publisher(origin: string): Record<string, unknown> {
  return { '@type': 'Organization', name: SITE_NAME, url: absoluteUrl(origin, '/') }
}

export function homeMeta(sims: readonly SeoSim[], origin: string): PageMeta {
  const games = playableSims(sims)
  const description = games.length > 0
    ? `Free shipping container games in your browser: ${listTitles(games.map(g => g.title))}. ` +
      'Stack, stow, crane and run a port. No install, no sign-up.'
    : 'Free shipping container games in your browser. No install, no sign-up.'
  const home = absoluteUrl(origin, '/')
  return {
    title: HOME_TITLE,
    description,
    path: '/',
    image: games.map(g => shareImage(g.cardImage)).find(Boolean),
    robots: 'index, follow',
    ogType: 'website',
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'WebSite',
          '@id': `${home}#website`,
          name: SITE_NAME,
          url: home,
          description,
          inLanguage: SITE_LANGUAGE,
          publisher: publisher(origin),
        },
        {
          '@type': 'ItemList',
          name: `${SITE_NAME} games`,
          itemListElement: games.map((g, i) => ({
            '@type': 'ListItem',
            position: i + 1,
            name: g.title,
            url: absoluteUrl(origin, simPath(g.id)),
          })),
        },
      ],
    },
  }
}

export function simMeta(sim: SeoSim, origin: string): PageMeta {
  const description = oneLine(`${sim.tagline} ${sim.description}`)
  const url = absoluteUrl(origin, simPath(sim.id))
  const cover = shareImage(sim.cardImage)
  const image = cover ? absoluteUrl(origin, cover) : undefined
  return {
    title: `${sim.title}: free browser game | ${SITE_NAME}`,
    description,
    path: simPath(sim.id),
    image: cover,
    robots: 'index, follow',
    ogType: 'website',
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'VideoGame',
          '@id': `${url}#game`,
          name: sim.title,
          description,
          url,
          ...(image ? { image } : {}),
          genre: sim.tags,
          gamePlatform: 'Web browser',
          applicationCategory: 'Game',
          operatingSystem: 'Any',
          isAccessibleForFree: true,
          inLanguage: SITE_LANGUAGE,
          publisher: publisher(origin),
          offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' },
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: SITE_NAME, item: absoluteUrl(origin, '/') },
            { '@type': 'ListItem', position: 2, name: sim.title, item: url },
          ],
        },
      ],
    },
  }
}

/** A `/sim/<id>` that names no sim: kept out of the index, canonical to the home page. */
export function notFoundMeta(simId: string): PageMeta {
  return {
    title: `Game not found | ${SITE_NAME}`,
    description: `No game matches "${simId}" on ${SITE_NAME}. Browse the container games on the home page.`,
    path: '/',
    robots: 'noindex, follow',
    ogType: 'website',
    jsonLd: { '@context': 'https://schema.org', '@type': 'WebPage', name: `Game not found | ${SITE_NAME}` },
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** JSON-LD body safe to place inside a `<script>` element. */
export function jsonLdText(data: Record<string, unknown>): string {
  return JSON.stringify(data).replace(/</g, '\\u003c')
}

/** Marks the head block that the build rewrites per page; `index.html` keeps the home defaults between them. */
export const SEO_BLOCK_START = '<!-- seo:start -->'
export const SEO_BLOCK_END = '<!-- seo:end -->'

/** The `<head>` tags for a page: title, description, robots, canonical, Open Graph, Twitter card and JSON-LD. */
export function headHtml(meta: PageMeta, origin: string, indent = '    '): string {
  const canonical = absoluteUrl(origin, meta.path)
  const image = meta.image ? absoluteUrl(origin, meta.image) : undefined
  const tag = (s: string) => `${indent}${s}`
  const lines = [
    tag(`<title>${escapeHtml(meta.title)}</title>`),
    tag(`<meta name="description" content="${escapeHtml(meta.description)}" />`),
    tag(`<meta name="robots" content="${meta.robots}" />`),
    tag(`<link rel="canonical" href="${escapeHtml(canonical)}" />`),
    tag(`<meta property="og:type" content="${meta.ogType}" />`),
    tag(`<meta property="og:site_name" content="${escapeHtml(SITE_NAME)}" />`),
    tag(`<meta property="og:title" content="${escapeHtml(meta.title)}" />`),
    tag(`<meta property="og:description" content="${escapeHtml(meta.description)}" />`),
    tag(`<meta property="og:url" content="${escapeHtml(canonical)}" />`),
    ...(image
      ? [
          tag(`<meta property="og:image" content="${escapeHtml(image)}" />`),
          tag(`<meta name="twitter:card" content="summary_large_image" />`),
          tag(`<meta name="twitter:image" content="${escapeHtml(image)}" />`),
        ]
      : [tag(`<meta name="twitter:card" content="summary" />`)]),
    tag(`<meta name="twitter:title" content="${escapeHtml(meta.title)}" />`),
    tag(`<meta name="twitter:description" content="${escapeHtml(meta.description)}" />`),
    tag(`<script type="application/ld+json" id="seo-jsonld">${jsonLdText(meta.jsonLd)}</script>`),
  ]
  return lines.join('\n')
}

/** Replaces the `seo:start` to `seo:end` block of an HTML page with the tags for `meta`. Throws when absent. */
export function replaceHeadBlock(html: string, meta: PageMeta, origin: string): string {
  const start = html.indexOf(SEO_BLOCK_START)
  const end = html.indexOf(SEO_BLOCK_END)
  if (start < 0 || end < start) {
    throw new Error(`index.html has no ${SEO_BLOCK_START} ... ${SEO_BLOCK_END} block`)
  }
  const lineStart = html.lastIndexOf('\n', start) + 1
  const indent = html.slice(lineStart, start).match(/^\s*/)?.[0] ?? ''
  return `${html.slice(0, start)}${SEO_BLOCK_START}\n${headHtml(meta, origin, indent)}\n${indent}${html.slice(end)}`
}

/** sitemap.xml for the given site paths. */
export function sitemapXml(origin: string, paths: string[], lastmod: string): string {
  const urls = paths.map(p => [
    '  <url>',
    `    <loc>${escapeHtml(absoluteUrl(origin, p))}</loc>`,
    `    <lastmod>${lastmod}</lastmod>`,
    '  </url>',
  ].join('\n'))
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls,
    '</urlset>',
    '',
  ].join('\n')
}
