import { readdirSync, existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { runnerImport, type Plugin, type ResolvedConfig } from 'vite'
import {
  homeMeta,
  normaliseOrigin,
  playableSims,
  replaceHeadBlock,
  simMeta,
  simPath,
  sitemapXml,
  type SeoSim,
} from './src/seo/siteMeta.ts'

/**
 * Build step for search engines and link previews, which read a page's HTML without running the app.
 *
 * After the bundle is written it loads every `src/sims/<id>/definition.ts` (the same files the app discovers) and
 * writes, from `src/seo/siteMeta.ts`:
 * - `dist/index.html`: the home page head (title, description, canonical, Open Graph, JSON-LD listing the games);
 * - `dist/sim/<id>/index.html` per playable sim: the same page with that game's head and its cover as share image;
 * - `dist/sitemap.xml`: the home page and every playable sim;
 * - `dist/staticwebapp.config.json`: `public/`'s copy plus a rewrite from `/sim/<id>` to its page, so Azure serves it
 *   without a trailing-slash redirect (every other path still falls back to `index.html`).
 * A new playable sim needs nothing here: it appears on the next build.
 */
export function seoPages(): Plugin {
  let config: ResolvedConfig

  return {
    name: 'seo-pages',
    apply: 'build',
    configResolved(resolved) {
      config = resolved
    },
    async writeBundle(options, bundle) {
      const outDir = options.dir ?? resolve(config.root, config.build.outDir)
      const origin = normaliseOrigin(config.env.VITE_SITE_ORIGIN as string | undefined)
      const base = config.base.replace(/\/$/, '')

      // Source path of each emitted asset -> its served URL, for the covers' `?url` imports.
      const assetUrlBySource = new Map<string, string>()
      for (const out of Object.values(bundle)) {
        if (out.type !== 'asset') continue
        for (const src of out.originalFileNames ?? []) assetUrlBySource.set(src.replace(/^\/+/, ''), `${base}/${out.fileName}`)
      }

      const sims = playableSims(await loadSims(config.root, assetUrlBySource))
      if (sims.length === 0) throw new Error('seo-pages: no playable sims found under src/sims/')

      const indexPath = join(outDir, 'index.html')
      const shell = readFileSync(indexPath, 'utf8')
      writeFileSync(indexPath, replaceHeadBlock(shell, homeMeta(sims, origin), origin))
      for (const sim of sims) {
        const dir = join(outDir, 'sim', sim.id)
        mkdirSync(dir, { recursive: true })
        writeFileSync(join(dir, 'index.html'), replaceHeadBlock(shell, simMeta(sim, origin), origin))
      }

      const lastmod = new Date().toISOString().slice(0, 10)
      writeFileSync(join(outDir, 'sitemap.xml'), sitemapXml(origin, ['/', ...sims.map(s => simPath(s.id))], lastmod))

      const swaPath = join(outDir, 'staticwebapp.config.json')
      if (existsSync(swaPath)) {
        const swa = JSON.parse(readFileSync(swaPath, 'utf8')) as { routes?: Array<Record<string, unknown>> }
        const simRoutes = sims.flatMap(s => [
          { route: simPath(s.id), rewrite: `${simPath(s.id)}/index.html` },
          { route: `${simPath(s.id)}/`, rewrite: `${simPath(s.id)}/index.html` },
        ])
        swa.routes = [...simRoutes, ...(swa.routes ?? [])]
        writeFileSync(swaPath, `${JSON.stringify(swa, null, 2)}\n`)
      }

      config.logger.info(`seo-pages: wrote head for / and ${sims.length} sims, sitemap.xml (${origin})`)
    },
  }
}

/** Loads every sim definition through Vite (so `?url` and `@/` imports resolve) and maps its cover to the build URL. */
async function loadSims(root: string, assetUrlBySource: Map<string, string>): Promise<SeoSim[]> {
  const simsDir = join(root, 'src', 'sims')
  const sims: SeoSim[] = []
  for (const id of readdirSync(simsDir).sort()) {
    const file = join(simsDir, id, 'definition.ts')
    if (!existsSync(file)) continue
    const { module } = await runnerImport<{ definition: SeoSim }>(file, {
      root,
      configFile: false,
      logLevel: 'error',
      resolve: { alias: { '@': join(root, 'src') } },
    })
    const def = module.definition
    const cover = def.cardImage ? assetUrlBySource.get(def.cardImage.replace(/^\/+/, '')) : undefined
    sims.push({
      id: def.id,
      title: def.title,
      tagline: def.tagline,
      description: def.description,
      status: def.status,
      tags: def.tags,
      order: def.order,
      cardImage: cover,
    })
  }
  return sims
}
