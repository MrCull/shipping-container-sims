import type { SimDefinition } from '@/types/sim'
// Regenerate with `pnpm run tt:card` whenever the visuals change.
import cardImage from './assets/home-card.jpg?url'

// Keep this file light: it is eagerly imported for the home page. Everything
// else (engine, worker, Three.js view) loads with the component.
export const definition: SimDefinition = {
  id: 'terminal-twin',
  title: 'Terminal Twin',
  tagline: 'An event-driven digital twin of an automated container terminal',
  description:
    'A TOS test bench: watch ship-to-shore cranes work a vessel in 3D, run ' +
    'reproducible seeded scenarios from real time up to ×3600, and jump ahead ' +
    'with "Run to…". Built for trying terminal operating system logic.',
  icon: '🏗️',
  status: 'playable',
  order: 4,
  color: '#3b82f6',
  cardImage,
  tags: ['Simulation', 'Digital twin', '3D'],
  seoKind: 'free container terminal simulator',
  seoKeywords: ['container terminal simulation', 'port digital twin', 'terminal operating system test bench'],
  guide: {
    file: 'docs/user-guide.md',
    title: 'Terminal Twin guide: how an automated container terminal works',
    description:
      'How the free Terminal Twin port simulator works, part by part: quay cranes, shuttle carriers, stacking cranes, trucks and ' +
      'trains, the dashboard, and the decisions of a terminal operating system.',
  },
  component: () => import('./TerminalTwin.vue'),
}
