import { readFileSync, readdirSync, existsSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { createServer, type Plugin, type ViteDevServer } from 'vite'
import { guideDocument, renderGuideBody } from '../src/utils/guidePage.ts'
import {
  HOME_DESCRIPTION,
  HOME_HEADING,
  HOME_SHARE_IMAGE_PATH,
  HOME_TITLE,
  SITE_NAME,
  absoluteUrl,
  escapeHtml,
  guideJsonLd,
  guidePath,
  homeJsonLd,
  simJsonLd,
  simPageDescription,
  simPageHeading,
  simPageTitle,
  simPath,
  type SeoSim,
} from '../src/utils/seo.ts'

/** What the build needs from a sim's `definition.ts`. */
interface SeoSimDefinition extends SeoSim {
  status: string
  order?: number
  /** Dev URL of the cover (`/src/sims/<id>/assets/...`), from its `?url` import. */
  cardImage?: string
}

interface PageHead {
  title: string
  description: string
  path: string
  image: string
  jsonLd: object
  /** Readable page content put inside `#app` (the app replaces it when it mounts). */
  body: string
}

const SEO_BLOCK = /<!-- seo:start -->[\s\S]*?<!-- seo:end -->/
const BODY_BLOCK = /<!-- seo-body:start -->[\s\S]*?<!-- seo-body:end -->/

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** The head tags between index.html's seo markers: title, description, canonical, share cards and JSON-LD. */
export function renderHead(head: PageHead): string {
  const url = absoluteUrl(head.path)
  const image = absoluteUrl(head.image)
  const title = escapeHtml(head.title)
  const description = escapeHtml(head.description)
  const json = JSON.stringify(head.jsonLd).replace(/</g, '\\u003c')
  return [
    '<!-- seo:start -->',
    `<title>${title}</title>`,
    `<meta name="description" content="${description}" />`,
    '<meta name="robots" content="index, follow" />',
    `<link rel="canonical" href="${url}" />`,
    '<meta property="og:type" content="website" />',
    `<meta property="og:site_name" content="${escapeHtml(SITE_NAME)}" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${image}" />`,
    `<meta property="og:image:alt" content="${title}" />`,
    '<meta property="og:locale" content="en_GB" />',
    '<meta name="twitter:card" content="summary_large_image" />',
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${description}" />`,
    `<meta name="twitter:image" content="${image}" />`,
    `<script type="application/ld+json">${json}</script>`,
    '<!-- seo:end -->',
  ].join('\n    ')
}

export function replaceHead(html: string, head: PageHead): string {
  if (!SEO_BLOCK.test(html)) throw new Error('seo-pages: index.html has no <!-- seo:start --> ... <!-- seo:end --> block')
  if (!BODY_BLOCK.test(html)) throw new Error('seo-pages: index.html has no <!-- seo-body:start --> ... <!-- seo-body:end --> block')
  return html
    .replace(SEO_BLOCK, () => renderHead(head))
    .replace(BODY_BLOCK, () => `<!-- seo-body:start -->${head.body}<!-- seo-body:end -->`)
}

const guideLink = (sim: SeoSim): string => (sim.guide ? `<p><a href="${guidePath(sim.id)}">${escapeHtml(sim.guide.title)}</a></p>` : '')

function gameLinks(sims: readonly SeoSim[]): string {
  const items = sims.map((sim) => {
    const kind = sim.seoKind ? `: ${escapeHtml(sim.seoKind)}` : ''
    return (
      `<li><h3><a href="${simPath(sim.id)}">${escapeHtml(sim.title)}</a>${kind}</h3>` +
      `<p>${escapeHtml(sim.description)}</p>${guideLink(sim)}</li>`
    )
  })
  return `<ul>${items.join('')}</ul>`
}

/**
 * Plain HTML content for crawlers and link checkers that run no JavaScript: a heading, what the page is and links to
 * every game. Vue replaces it when the app mounts.
 */
export function renderHomeBody(sims: readonly SeoSim[]): string {
  return (
    '<main class="prerender">' +
    `<h1>${escapeHtml(HOME_HEADING)}</h1>` +
    `<p>${escapeHtml(HOME_DESCRIPTION)}</p>` +
    `<h2>Play ${sims.length} free container games</h2>` +
    gameLinks(sims) +
    '</main>'
  )
}

export function renderSimBody(sim: SeoSim, others: readonly SeoSim[]): string {
  const keywords = sim.seoKeywords ?? []
  return (
    '<main class="prerender">' +
    `<nav><a href="/">${escapeHtml(SITE_NAME)}</a> / ${escapeHtml(sim.title)}</nav>` +
    `<h1>${escapeHtml(simPageHeading(sim))}</h1>` +
    `<p>${escapeHtml(simPageDescription(sim))}</p>` +
    (keywords.length ? `<p>Genre: ${escapeHtml(keywords.join(', '))}.</p>` : '') +
    guideLink(sim) +
    (others.length ? `<h2>More free container games</h2>${gameLinks(others)}` : '') +
    '</main>'
  )
}

export function renderSitemap(entries: readonly { path: string; image?: string }[]): string {
  const urls = entries.map(({ path, image }) => {
    const img = image ? `\n    <image:image><image:loc>${escapeXml(absoluteUrl(image))}</image:loc></image:image>` : ''
    return `  <url>\n    <loc>${escapeXml(absoluteUrl(path))}</loc>${img}\n  </url>`
  })
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
    ...urls,
    '</urlset>',
    '',
  ].join('\n')
}

export function renderRobots(): string {
  return `User-agent: *\nAllow: /\n\nSitemap: ${absoluteUrl('/sitemap.xml')}\n`
}

function homeHead(sims: readonly SeoSim[]): PageHead {
  return {
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    path: '/',
    image: HOME_SHARE_IMAGE_PATH,
    jsonLd: homeJsonLd(sims),
    body: renderHomeBody(sims),
  }
}

/** A game's guide page, from index.html as built (or as the dev server sends it). */
function guidePage(indexHtml: string, root: string, sim: SeoSimDefinition, all: readonly SeoSimDefinition[], image: string): string {
  if (!sim.guide) throw new Error(`seo-pages: ${sim.id} has no guide`)
  const markdown = readFileSync(join(root, 'src/sims', sim.id, sim.guide.file), 'utf8')
  const head: PageHead = {
    title: `${sim.guide.title} | ${SITE_NAME}`,
    description: sim.guide.description,
    path: guidePath(sim.id),
    image,
    jsonLd: guideJsonLd(sim, sim.guide, absoluteUrl(image)),
    body: '',
  }
  const others = all.filter((other) => other.id !== sim.id)
  const css = readFileSync(join(root, 'vite-plugins/guidePage.css'), 'utf8')
  return guideDocument(replaceHead(indexHtml, head), css, renderGuideBody(sim, markdown, image, others))
}

/** Playable sims in home-page order, read through Vite so their `?url` imports resolve. */
async function loadSims(server: ViteDevServer, root: string): Promise<SeoSimDefinition[]> {
  const ids = readdirSync(join(root, 'src/sims')).filter((id) => existsSync(join(root, 'src/sims', id, 'definition.ts')))
  const sims: SeoSimDefinition[] = []
  for (const id of ids) {
    const mod = (await server.ssrLoadModule(`/src/sims/${id}/definition.ts`)) as { definition?: SeoSimDefinition }
    if (mod.definition?.status === 'playable') sims.push(mod.definition)
  }
  return sims.sort((a, b) => (a.order ?? 99) - (b.order ?? 99))
}

/**
 * Writes the site's search files at build time from the sims' definitions, so a new game is listed without a
 * hand-edited file: `sitemap.xml`, `robots.txt`, and `sim/<id>.html` per playable game (index.html with that game's
 * title, description, canonical, share image and JSON-LD, so crawlers and link previews that run no JavaScript see
 * the right page), `sim/<id>/guide.html` for a game with a `guide` (static, without the app), plus the Azure Static Web Apps rewrites that serve those files at `/sim/<id>` and `/sim/<id>/guide`. The home head in
 * index.html (between the seo markers) is filled the same way, in the dev server too.
 */
export function seoPages(): Plugin {
  let root = process.cwd()
  let outDir = 'dist'
  let sims: SeoSimDefinition[] | undefined
  let devServer: ViteDevServer | undefined

  async function getSims(): Promise<SeoSimDefinition[]> {
    if (sims) return sims
    if (devServer) return (sims = await loadSims(devServer, root))
    const server = await createServer({
      root,
      configFile: false,
      logLevel: 'silent',
      appType: 'custom',
      server: { middlewareMode: true, hmr: false, watch: null },
      resolve: { alias: { '@': join(root, 'src') } },
    })
    try {
      return (sims = await loadSims(server, root))
    } finally {
      await server.close()
    }
  }

  return {
    name: 'seo-pages',
    configResolved(config) {
      root = config.root
      outDir = join(config.root, config.build.outDir)
    },
    configureServer(server) {
      devServer = server
      server.middlewares.use(async (req, res, next) => {
        try {
          const path = (req.originalUrl ?? '').split('?')[0]
          const all = path.startsWith('/sim/') ? await getSims() : []
          const sim = all.find((s) => s.guide && guidePath(s.id) === path)
          if (!sim) return next()
          const html = await server.transformIndexHtml(path, readFileSync(join(root, 'index.html'), 'utf8'))
          res.setHeader('Content-Type', 'text/html; charset=utf-8')
          res.end(guidePage(html, root, sim, all, sim.cardImage ?? HOME_SHARE_IMAGE_PATH))
        } catch (error) {
          next(error)
        }
      })
    },
    async transformIndexHtml(html) {
      return replaceHead(html, homeHead(await getSims()))
    },
    async writeBundle(_options, bundle) {
      const all = await getSims()
      // Built URL of each cover, keyed by its dev URL (`/src/...`).
      const builtAsset = new Map<string, string>()
      for (const out of Object.values(bundle)) {
        if (out.type !== 'asset') continue
        for (const original of out.originalFileNames ?? []) builtAsset.set(`/${original}`, `/${out.fileName}`)
      }

      const indexHtml = readFileSync(join(outDir, 'index.html'), 'utf8')
      mkdirSync(join(outDir, 'sim'), { recursive: true })
      const sitemap: { path: string; image?: string }[] = [{ path: '/', image: HOME_SHARE_IMAGE_PATH }]
      const routes: { route: string; rewrite: string }[] = []

      for (const sim of all) {
        const image = (sim.cardImage && builtAsset.get(sim.cardImage)) || HOME_SHARE_IMAGE_PATH
        const head: PageHead = {
          title: simPageTitle(sim),
          description: simPageDescription(sim),
          path: simPath(sim.id),
          image,
          jsonLd: simJsonLd(sim, absoluteUrl(image)),
          body: renderSimBody(
            sim,
            all.filter((other) => other.id !== sim.id),
          ),
        }
        writeFileSync(join(outDir, 'sim', `${sim.id}.html`), replaceHead(indexHtml, head))
        sitemap.push({ path: simPath(sim.id), image })
        routes.push({ route: simPath(sim.id), rewrite: `${simPath(sim.id)}.html` })

        if (sim.guide) {
          mkdirSync(join(outDir, 'sim', sim.id), { recursive: true })
          writeFileSync(join(outDir, 'sim', sim.id, 'guide.html'), guidePage(indexHtml, root, sim, all, image))
          sitemap.push({ path: guidePath(sim.id), image })
          routes.push({ route: guidePath(sim.id), rewrite: `${guidePath(sim.id)}.html` })
        }
      }

      writeFileSync(join(outDir, 'sitemap.xml'), renderSitemap(sitemap))
      writeFileSync(join(outDir, 'robots.txt'), renderRobots())

      const swaPath = join(outDir, 'staticwebapp.config.json')
      const swa = existsSync(swaPath) ? (JSON.parse(readFileSync(swaPath, 'utf8')) as { routes?: unknown[] }) : {}
      swa.routes = [...routes, ...(swa.routes ?? [])]
      writeFileSync(swaPath, `${JSON.stringify(swa, null, 2)}\n`)
    },
  }
}
