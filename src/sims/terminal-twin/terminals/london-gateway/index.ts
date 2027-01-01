/** London Gateway: its versions and their days. Pure; the scenery is loaded by `../looks.ts`. */
import type { CatalogueTerminal } from '../types'
import { LG_NORMAL_DAY, LG_PEAK_DAY } from './days'
import { LG_LAYOUT_TODAY } from './layout.today'

export const LONDON_GATEWAY: CatalogueTerminal = {
  id: 'london-gateway',
  name: 'terminal.londonGateway.name',
  place: 'terminal.londonGateway.place',
  versions: [
    {
      id: 'today',
      label: 'terminal.version.today',
      startDate: '2026-01-05',
      simplified: [
        'terminal.londonGateway.simplified.trains', 'terminal.londonGateway.simplified.road', 'terminal.londonGateway.simplified.reefers',
        'terminal.londonGateway.simplified.cranes', 'terminal.londonGateway.simplified.gap',
      ],
      assumed: [
        'terminal.londonGateway.assumed.ships', 'terminal.londonGateway.assumed.transshipment', 'terminal.londonGateway.assumed.trucks',
        'terminal.londonGateway.assumed.gate', 'terminal.londonGateway.assumed.yard', 'terminal.londonGateway.assumed.quayArea',
        'terminal.londonGateway.assumed.trains', 'terminal.londonGateway.assumed.surroundings',
      ],
      layout: LG_LAYOUT_TODAY,
      scenarios: [
        {
          day: 'normal-day',
          preset: 'London Gateway, normal day',
          description: '1,690 m quay, 16 STS, 39 blocks x 2 ASC x 10 rows x 30 to 49 bays x 5 tiers, 60 SHC, trucks at the block ends, gate 6 in / 6 out in the west; 4 ships, about 4,500 boxes (assumed calls); 11 trains a day under 5 rail gantries, with cassettes',
          copy: { name: 'preset.londonGateway.name', tagline: 'preset.londonGateway.tagline', description: 'preset.londonGateway.description', watch: 'preset.londonGateway.watch' },
          operating: LG_NORMAL_DAY,
        },
        {
          day: 'peak-day',
          preset: 'London Gateway, peak day',
          description: 'London Gateway layout; 5 ships within an hour, about 8,800 boxes, 1.4 times the usual trucks (all assumed); 11 trains a day',
          copy: { name: 'preset.londonGatewayPeak.name', tagline: 'preset.londonGatewayPeak.tagline', description: 'preset.londonGatewayPeak.description', watch: 'preset.londonGatewayPeak.watch' },
          operating: LG_PEAK_DAY,
        },
      ],
    },
  ],
}
