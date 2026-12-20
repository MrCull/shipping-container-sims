import type { SimDefinition } from '@/types/sim'
import cardImage from './assets/cover.png?url'

export const definition: SimDefinition = {
  id: 'lock-and-load',
  title: 'Lock & Load',
  tagline: 'Drive a ship-to-shore crane: tame the swing and land the box.',
  description:
    'Lock & Load is a phone-first crane game: hoist and travel a real-looking STS crane, land containers softly in ' +
    'the right cell of the ship and work the twistlocks, against the clock.',
  icon: '🏗️',
  status: 'playable',
  order: 6,
  color: '#ffb21f',
  cardImage,
  tags: ['Arcade', 'Skill', 'Phone'],
  seoKind: 'free crane operator game',
  seoKeywords: ['crane game', 'ship-to-shore crane simulator', 'container crane game', 'skill game'],
  component: () => import('./LockAndLoad.vue'),
}
