/** Small automated: a made-up terminal that runs fast, the quick start. Pure. */
import { generateVessels } from '../../scenario/vesselGenerator'
import { SHUTTLE_YARD } from '../shuttleYard'
import type { CatalogueTerminal, OperatingDay, TerminalLayout } from '../types'

export const SMALL_PRESET_NAME = 'Small automated'

const LAYOUT: TerminalLayout = {
  ...SHUTTLE_YARD,
  quayM: 400,
  stsFirst: 1,
  sts: 3,
  blocks: 6,
  bays: 30,
  tiers: 4,
  shuttles: 8,
  gate: { inLanes: 2, outLanes: 2 },
}

const NORMAL_DAY: OperatingDay = {
  seed: 7,
  startClockS: 8 * 3600,
  ships: (movesScale = 0.1) =>
    generateVessels({
      count: 3,
      startS: 0,
      intervalS: 4 * 3600,
      jitterS: 600,
      seed: 5,
      movesScale,
      sizeMix: { feedermax: 2, panamax: 2, feeder: 1 },
      flowMix: { import: 30, export: 30, transshipment: 40 },
    }),
  truckScale: 0.4,
  yardStart: { mode: 'prefilled', targetPct: 60 },
}

export const SMALL: CatalogueTerminal = {
  id: 'small',
  name: 'terminal.small.name',
  place: 'terminal.small.place',
  quickStart: true,
  versions: [
    {
      id: 'today',
      label: 'terminal.version.today',
      startDate: '2026-01-05',
      layout: LAYOUT,
      scenarios: [
        {
          day: 'normal-day',
          preset: SMALL_PRESET_NAME,
          description: '400 m quay, 3 STS, 6 blocks, 8 SHC: a small automated terminal',
          copy: { name: 'preset.small.name', tagline: 'preset.small.tagline', description: 'preset.small.description', watch: 'preset.small.watch' },
          operating: NORMAL_DAY,
        },
      ],
    },
  ],
}
