import type { Component } from 'vue'

export type SimStatus = 'playable' | 'coming-soon' | 'wip'

export interface SimDefinition {
  id: string
  title: string
  tagline: string
  description: string
  icon: string
  /** Optional raster/vector URL for home cards and in-sim branding (Vite: `?url` import). */
  logoSrc?: string
  /** Home page tile cover (Vite: `?url` import): a screenshot of the game that fills its tile, about 16:9. */
  cardImage?: string
  status: SimStatus
  color: string
  tags: string[]
  /** What the game is, for search titles and copy (e.g. "free container yard puzzle game"). */
  seoKind?: string
  /** Search phrases people use for this kind of game; used in page copy and JSON-LD keywords. */
  seoKeywords?: string[]
  order?: number
  progressSummary?: () => string | null
  component: () => Promise<{ default: Component }>
}
