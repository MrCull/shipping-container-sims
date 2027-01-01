import type { Component } from 'vue'
import type { SeoGuide } from '@/utils/seo'

export type SimStatus = 'playable' | 'coming-soon' | 'wip'

/** What a sim's root component exposes as `leaveGuard`, so `SimPage.vue` asks before a game in progress is left. */
export interface LeaveGuard {
  /** Leaving now would lose something the player is in the middle of. */
  inProgress: () => boolean
  /** Stops the game's clock while the question is open; returns the undo (which also runs when the player leaves). */
  hold: () => () => void
  /** What leaving costs; a general line when unset. */
  warning?: string
}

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
  /** A guide that is also served as a web page of its own, at `/sim/<id>/guide`. */
  guide?: SeoGuide
  order?: number
  progressSummary?: () => string | null
  component: () => Promise<{ default: Component }>
}
