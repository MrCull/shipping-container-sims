/** TTI Algeciras: its versions and their days. Pure; the scenery (`scenery.ts`) is loaded by `../looks.ts`. */
import type { CatalogueTerminal } from '../types'
import { PEAK_DAY_PRESET_NAME, TTI_2028_PEAK_DAY_PRESET_NAME, TTI_2028_PRESET_NAME, TTI_PRESET_NAME } from './constants'
import { TTI_2028_NORMAL_DAY, TTI_2028_PEAK_DAY, TTI_NORMAL_DAY, TTI_PEAK_DAY } from './days'
import { TTI_LAYOUT_2028 } from './layout.2028'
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
    {
      id: '2028',
      label: 'terminal.version.2028',
      // [V] fully working in the third quarter of 2028: the first Monday after it
      startDate: '2028-10-02',
      planned: true,
      assumed: ['terminal.tti2028.assumed.quay', 'terminal.tti2028.assumed.blocks', 'terminal.tti2028.assumed.cranes', 'terminal.tti2028.assumed.shuttles', 'terminal.tti2028.assumed.trucks', 'terminal.tti2028.assumed.exit', 'terminal.tti2028.assumed.traffic', 'terminal.tti2028.assumed.trains'],
      layout: TTI_LAYOUT_2028,
      scenarios: [
        {
          day: 'normal-day',
          preset: TTI_2028_PRESET_NAME,
          description:
            'Planned terminal (phase B1): 850 m quay, 10 STS (101-110), 22 blocks x 2 ASC x 8 rows x 45 bays x 5 tiers, 29 SHC, trucks served at the block ends, gate 3 in at the north / 3 out at the south; ships, trucks, trains and starting yard of the baseline, 10 tractors run the trains\' boxes',
          copy: { name: 'preset.tti2028.name', tagline: 'preset.tti2028.tagline', description: 'preset.tti2028.description', watch: 'preset.tti2028.watch' },
          operating: TTI_2028_NORMAL_DAY,
        },
        {
          day: 'peak-day',
          preset: TTI_2028_PEAK_DAY_PRESET_NAME,
          description: 'Planned terminal (phase B1) with the ships, trucks, trains and starting yard of today\'s peak day',
          copy: { name: 'preset.tti2028Peak.name', tagline: 'preset.tti2028Peak.tagline', description: 'preset.tti2028Peak.description', watch: 'preset.tti2028Peak.watch' },
          operating: TTI_2028_PEAK_DAY,
        },
      ],
    },
  ],
}
