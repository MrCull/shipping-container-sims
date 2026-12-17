import { describe, expect, it } from 'vitest'
import {
  absoluteUrl,
  headHtml,
  homeMeta,
  normaliseOrigin,
  notFoundMeta,
  playableSims,
  replaceHeadBlock,
  simMeta,
  sitemapXml,
  type SeoSim,
} from './siteMeta'

const ORIGIN = 'https://example.test'

function sim(over: Partial<SeoSim> & { id: string }): SeoSim {
  return {
    title: over.id,
    tagline: 'Tag line.',
    description: 'A  game\n about boxes.',
    status: 'playable',
    tags: ['Puzzle'],
    ...over,
  }
}

const SIMS = [
  sim({ id: 'b', title: 'Bravo', order: 2, cardImage: '/assets/b.png' }),
  sim({ id: 'a', title: 'Alpha', order: 1, cardImage: 'data:image/png;base64,xx' }),
  sim({ id: 'w', title: 'Wip', status: 'wip', order: 0 }),
  sim({ id: 'c', title: 'Charlie & Co', order: 3 }),
]

describe('siteMeta', () => {
  it('lists playable sims in order and skips the rest', () => {
    expect(playableSims(SIMS).map(s => s.id)).toEqual(['a', 'b', 'c'])
  })

  it('normalises the origin and builds absolute URLs', () => {
    expect(normaliseOrigin(undefined)).toBe('https://container-games.net')
    expect(normaliseOrigin('https://x.test/')).toBe('https://x.test')
    expect(absoluteUrl(ORIGIN, '/sim/a')).toBe('https://example.test/sim/a')
    expect(absoluteUrl(ORIGIN, 'https://cdn.test/x.png')).toBe('https://cdn.test/x.png')
  })

  it('names every playable game in the home description and lists them in JSON-LD', () => {
    const meta = homeMeta(SIMS, ORIGIN)
    expect(meta.description).toContain('Alpha, Bravo and Charlie & Co')
    expect(meta.description).not.toContain('Wip')
    expect(meta.path).toBe('/')
    // The first playable cover that a crawler can fetch (Alpha's is an inlined data URL).
    expect(meta.image).toBe('/assets/b.png')
    const list = (meta.jsonLd['@graph'] as Array<Record<string, unknown>>)[1]
    expect((list.itemListElement as Array<{ url: string }>).map(i => i.url)).toEqual([
      'https://example.test/sim/a',
      'https://example.test/sim/b',
      'https://example.test/sim/c',
    ])
  })

  it('gives each sim its own canonical, description and VideoGame data', () => {
    const meta = simMeta(SIMS[0], ORIGIN)
    expect(meta.path).toBe('/sim/b')
    expect(meta.title).toContain('Bravo')
    expect(meta.description).toBe('Tag line. A game about boxes.')
    const game = (meta.jsonLd['@graph'] as Array<Record<string, unknown>>)[0]
    expect(game['@type']).toBe('VideoGame')
    expect(game.image).toBe('https://example.test/assets/b.png')
    expect(simMeta(SIMS[1], ORIGIN).image).toBeUndefined()
  })

  it('keeps an unknown sim out of the index', () => {
    expect(notFoundMeta('nope').robots).toBe('noindex, follow')
  })

  it('escapes HTML in the head tags and closes no script early', () => {
    const meta = { ...simMeta(SIMS[3], ORIGIN), description: 'Say "hi" </script><b>' }
    const html = headHtml(meta, ORIGIN, '')
    expect(html).toContain('content="Say &quot;hi&quot; &lt;/script&gt;&lt;b&gt;"')
    expect(html).toContain('Charlie &amp; Co')
    expect(html.match(/<\/script>/g)).toHaveLength(1)
    expect(html).toContain('<meta name="twitter:card" content="summary" />')
    expect(html).not.toContain('og:image')
  })

  it('replaces only the marked head block, keeping its indent', () => {
    const page = '<head>\n  <meta charset="UTF-8" />\n  <!-- seo:start -->\n  <title>old</title>\n  <!-- seo:end -->\n</head>'
    const out = replaceHeadBlock(page, simMeta(SIMS[0], ORIGIN), ORIGIN)
    expect(out).not.toContain('<title>old</title>')
    expect(out).toContain('<meta charset="UTF-8" />')
    expect(out).toContain('\n  <link rel="canonical" href="https://example.test/sim/b" />')
    expect(out).toMatch(/\n {2}<!-- seo:end -->\n<\/head>$/)
    expect(() => replaceHeadBlock('<head></head>', simMeta(SIMS[0], ORIGIN), ORIGIN)).toThrow(/seo:start/)
  })

  it('writes a sitemap with absolute locations and lastmod', () => {
    const xml = sitemapXml(ORIGIN, ['/', '/sim/a'], '2026-01-02')
    expect(xml).toContain('<loc>https://example.test/</loc>')
    expect(xml).toContain('<loc>https://example.test/sim/a</loc>')
    expect(xml.match(/<lastmod>2026-01-02<\/lastmod>/g)).toHaveLength(2)
  })
})
