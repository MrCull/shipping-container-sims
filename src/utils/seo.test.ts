import { describe, expect, it } from 'vitest'
import { SITE_ORIGIN, absoluteUrl, homeJsonLd, simJsonLd, simPageDescription, simPageTitle } from './seo'

const sim = { id: 'yardshift', title: 'Yardshift', tagline: 'Dig out the next box', description: 'A yard puzzle.', tags: ['Puzzle'] }

describe('seo', () => {
  it('names the www origin, which the bare domain redirects to', () => {
    expect(SITE_ORIGIN).toBe('https://www.container-games.net')
    expect(absoluteUrl('/sim/yardshift')).toBe('https://www.container-games.net/sim/yardshift')
    expect(absoluteUrl('https://cdn.example/x.png')).toBe('https://cdn.example/x.png')
  })

  it('builds a sim title and a description that joins tagline and description as sentences', () => {
    expect(simPageTitle(sim)).toBe('Yardshift | Shipping Container Sims')
    expect(simPageDescription(sim)).toBe('Dig out the next box. A yard puzzle.')
    expect(simPageDescription({ ...sim, tagline: 'Stack it!' })).toBe('Stack it! A yard puzzle.')
  })

  it('lists every game on the home page and describes one game on its own page', () => {
    const home = homeJsonLd([sim]) as { '@graph': { itemListElement?: { url: string }[] }[] }
    expect(home['@graph'][1].itemListElement?.[0].url).toBe('https://www.container-games.net/sim/yardshift')
    expect(simJsonLd(sim, 'https://www.container-games.net/a.png')).toMatchObject({ '@type': 'VideoGame', name: 'Yardshift' })
  })
})
