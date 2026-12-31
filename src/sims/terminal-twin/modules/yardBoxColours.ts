/** How the yard pages colour a box: by what is in its way, its height, its time in the yard or its type. One table for the drawing and its key. */
import { t } from '../i18n/messages'
import { BOX_KINDS, type YardBox } from './yardBlocks'

export const BOX_COLOURS = ['dig', 'height', 'age', 'kind', 'leaves'] as const
export type BoxColour = (typeof BOX_COLOURS)[number]

const DAY_S = 86_400
/** Days in the yard at which the next step starts. */
const AGE_STEPS = [1, 3, 5, 7]

/** The `.box-*` colour (`skin.css`) of a box. */
export function boxClass(by: BoxColour, b: Pick<YardBox, 'inWay' | 'tier' | 'sinceS' | 'kind' | 'leavesBy' | 'trainId'>, nowS: number, nextTrainId: string | null = null): string {
  switch (by) {
    case 'dig':
      return b.inWay === null ? 'rest' : b.inWay === 0 ? 'clear' : `dig-${Math.min(4, b.inWay)}`
    case 'height':
      return `step-${Math.min(5, b.tier)}`
    case 'age':
      return `step-${1 + AGE_STEPS.filter((d) => nowS - b.sinceS >= d * DAY_S).length}`
    case 'kind':
      return b.kind
    case 'leaves':
      return b.leavesBy === 'train' && b.trainId !== nextTrainId ? 'by-later' : `by-${b.leavesBy}`
  }
}

/** The key: every colour of a colouring with its meaning, in order. */
export function boxKey(by: BoxColour, tiers: number, trains = false): { colour: string; label: string }[] {
  switch (by) {
    case 'dig':
      return [
        { colour: 'clear', label: t('info.yard.key.clear') },
        ...([1, 2, 3, 4] as const).map((n) => ({ colour: `dig-${n}`, label: t(`info.yard.key.dig${n}`) })),
        { colour: 'rest', label: t('info.yard.key.rest') },
      ]
    case 'height':
      return Array.from({ length: Math.min(5, tiers) }, (_, i) => ({ colour: `step-${i + 1}`, label: t('info.yard.key.high', { n: i + 1 }) }))
    case 'age':
      return ([1, 2, 3, 4, 5] as const).map((n) => ({ colour: `step-${n}`, label: t(`info.yard.key.age${n}`) }))
    case 'kind':
      return BOX_KINDS.map((k) => ({ colour: k, label: t(`info.yard.kind.${k}`) }))
    case 'leaves':
      return (['ship', 'train', 'later', 'truck', 'none'] as const).filter((k) => trains || (k !== 'train' && k !== 'later')).map((k) => ({ colour: `by-${k}`, label: k === 'train' || k === 'later' ? t(`info.yard.key.${k}`) : t(`carrierKind.${k}`) }))
  }
}

export const daysInYard = (b: Pick<YardBox, 'sinceS'>, nowS: number): number => (nowS - b.sinceS) / DAY_S
