import { describe, expect, it } from 'vitest'
import {
  PLAY_FREE_LINE,
  SITE_ORIGIN,
  absoluteUrl,
  homeJsonLd,
  simJsonLd,
  simKeywords,
  simPageDescription,
  simPageHeading,
  simPageTitle,
} from './seo'

const sim = { id: 'yardshift', title: 'Yardshift', tagline: 'Dig out the next box', description: 'A yard puzzle.', tags: ['Puzzle'] }
const withKind = { ...sim, seoKind: 'free container yard puzzle game', seoKeywords: ['brain teaser', 'puzzle game'] }

type Graph = { '@graph': { '@type': string; itemListElement?: { url?: string; item?: string }[]; keywords?: string }[] }

describe('seo', () => {
  it('names the www origin, which the bare domain redirects to', () => {
    expect(SITE_ORIGIN).toBe('https://www.container-games.net')
    expect(absoluteUrl('/sim/yardshift')).toBe('https://www.container-games.net/sim/yardshift')
    expect(absoluteUrl('https://cdn.example/x.png')).toBe('https://cdn.example/x.png')
  })

  it('puts what the game is in its title when the sim says', () => {
    expect(simPageTitle(sim)).toBe('Yardshift | Shipping Container Sims')
    expect(simPageHeading(withKind)).toBe('Yardshift: Free container yard puzzle game')
    expect(simPageTitle(withKind)).toBe('Yardshift: Free container yard puzzle game | Shipping Container Sims')
  })

  it('joins tagline and description as sentences and ends with the play-free line', () => {
    expect(simPageDescription(sim)).toBe(`Dig out the next box. A yard puzzle. ${PLAY_FREE_LINE}`)
    expect(simPageDescription({ ...sim, tagline: 'Stack it!', description: 'No stop' })).toBe(
      `Stack it! No stop. ${PLAY_FREE_LINE}`,
    )
  })

  it('lists keywords once, kind first', () => {
    expect(simKeywords(withKind)).toEqual(['free container yard puzzle game', 'brain teaser', 'puzzle game'])
  })

  it('lists every game on the home page and describes one game with a breadcrumb on its own page', () => {
    const home = homeJsonLd([sim]) as Graph
    const list = home['@graph'].find((n) => n['@type'] === 'ItemList')
    expect(list?.itemListElement?.[0].url).toBe('https://www.container-games.net/sim/yardshift')

    const page = simJsonLd(withKind, 'https://www.container-games.net/a.png') as Graph
    expect(page['@graph'].find((n) => n['@type'] === 'VideoGame')).toMatchObject({
      name: 'Yardshift',
      keywords: 'free container yard puzzle game, brain teaser, puzzle game',
    })
    const crumbs = page['@graph'].find((n) => n['@type'] === 'BreadcrumbList')
    expect(crumbs?.itemListElement?.[1].item).toBe('https://www.container-games.net/sim/yardshift')
  })
})
