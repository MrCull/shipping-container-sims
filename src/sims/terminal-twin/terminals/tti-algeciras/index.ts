/** TTI Algeciras: its versions and their days. Pure; the scenery (`scenery.ts`) is loaded by `../looks.ts`. */
import type { CatalogueTerminal } from '../types'
import { PEAK_DAY_PRESET_NAME, TTI_PRESET_NAME } from './constants'
import { TTI_NORMAL_DAY, TTI_PEAK_DAY } from './days'
import { TTI_LAYOUT_TODAY } from './layout.today'

export const TTI_ALGECIRAS: CatalogueTerminal = {
  id: 'tti-algeciras',
  name: 'terminal.tti.name',
  place: 'terminal.tti.place',
  versions: [
    {
      id: 'today',
      label: 'terminal.version.today',
      startDate: '2026-01-05',
      layout: TTI_LAYOUT_TODAY,
      scenarios: [
        {
          day: 'normal-day',
          preset: TTI_PRESET_NAME,
          description:
            '850 m quay, 8 STS (101-108), 16 blocks x 2 ASC x 8 rows x 45 bays x 5 tiers (bay count derived from 28,647 TEU: an assumption), 23 SHC (5 of them serve the trucks beside the gate), gate 3 in / 3 out + OOG, ~85% transshipment',
          copy: { name: 'preset.baseline.name', tagline: 'preset.baseline.tagline', description: 'preset.baseline.description', watch: 'preset.baseline.watch' },
          operating: TTI_NORMAL_DAY,
        },
        {
          day: 'peak-day',
          preset: PEAK_DAY_PRESET_NAME,
          description:
            'TTI layout; 5 vessels arrive within 40 minutes; heavy truck peak (about 3x the default profile); Asia-Mediterranean port rotation and ~89% transshipment (all unverified assumptions)',
          copy: { name: 'preset.peakDay.name', tagline: 'preset.peakDay.tagline', description: 'preset.peakDay.description', watch: 'preset.peakDay.watch' },
          operating: TTI_PEAK_DAY,
        },
      ],
    },
    { id: '2028', label: 'terminal.version.2028', scenarios: [] },
  ],
}
