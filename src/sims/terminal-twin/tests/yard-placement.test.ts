/**
 * #563: the TTI presets place their blocks as at the real terminal (`yard.placement`), 31 m apart. What only works because it was
 * made to at that distance: waiting spots for SHCs, the trucks' way into and out of a stall, fences and light masts.
 */
import { describe, expect, it } from 'vitest'
import { landsideGraphOf, landsideRoute, laneGraphOf, railLayoutOf } from '../engine'
import { infrastructurePlacements, landsideMastSpots, railMastSpots } from '../modules/infrastructureLayout'
import { SceneModel } from '../modules/sceneModel'
import { DEFAULT_ASC_KINEMATICS } from '../scenario/builder'
import { composeScenario } from '../scenario/compose'
import { deriveBlockXs } from '../scenario/layout'
import { PEAK_DAY_PRESET_NAME, presets, SMALL_PRESET_NAME, TTI_PRESET_NAME } from '../terminals/presets'
import { QUEUE_REACH_M } from '../terminals/shuttleYard'
import type { ScenarioConfig } from '../scenario/types'
import { validateScenario } from '../scenario/validate'
import { atBlockEnds } from './blockEnds'

/** Half an ASC over its decks (m): `asc.meta.json`. */
const ASC_HALF_WIDTH_M = 14.6
const xsOf = (c: ScenarioConfig): number[] => c.yard!.blocks.map((b) => b.x)

/** The setup dialog's edit: this many blocks, positions derived. */
function withBlocks(config: ScenarioConfig, count: number): ScenarioConfig {
  const { bays = 20, tiers = 5, wtpPads, transferStalls = 5 } = config.yard!.blocks[0]
  return composeScenario(config, {
    yard: { blocks: Array.from({ length: count }, () => ({ bays, tiers, wtpPads, transferStalls })), asc: DEFAULT_ASC_KINEMATICS },
    overrides: { derive: true },
  })
}

describe('block positions', () => {
  it('leaves blocks without a placement centred on the quay', () => {
    expect(xsOf(presets[SMALL_PRESET_NAME]())).toEqual([100, 140, 180, 220, 260, 300])
    expect(deriveBlockXs(850, 16)[0]).toBe(125)
  })

  it('keeps the first block and the distance when the dialog changes the block count', () => {
    const tti = presets[TTI_PRESET_NAME]()
    expect(xsOf(withBlocks(tti, 4))).toEqual([150, 181, 212, 243])
    expect(xsOf(withBlocks(tti, 22)).at(-1)).toBe(801)
    expect(validateScenario(withBlocks(tti, 22)).errors).toEqual([])
  })

  it('refuses a yard that runs past the end of the quay', () => {
    const errors = validateScenario(withBlocks(presets[TTI_PRESET_NAME](), 24)).errors
    expect(errors).toEqual([{ key: 'setup.check.blockOffQuay', params: { n: 24 } }])
  })
})

describe.each([TTI_PRESET_NAME, PEAK_DAY_PRESET_NAME])('%s', (name) => {
  const config = presets[name]()
  const lanes = laneGraphOf(config)
  const roads = landsideGraphOf(config)

  it('has 16 blocks 31 m apart from 150 m along the quay', () => {
    expect(xsOf(config)).toEqual(Array.from({ length: 16 }, (_, i) => 150 + 31 * i))
    expect(validateScenario(config).errors).toEqual([])
  })

  it('gives every block a waiting spot in the gap beside it, and no crane or block one out of reach', () => {
    const at = new Map([...config.sts.map((s) => [s.id, s.gantryX] as const), ...config.yard!.blocks.map((b) => [b.id, b.x] as const)])
    const pads = lanes.pads.map((p) => p.x)
    const spots: number[] = []
    for (const area of lanes.queueAreas) {
      const xs = area.nodes.map((n) => lanes.nodes[n].x)
      // the wanted place lies beside the crane or the block's pads, up to 16 m from its centre
      for (const x of xs) expect(Math.abs(x - at.get(area.ownerId)!), area.id).toBeLessThanOrEqual(QUEUE_REACH_M + 16)
      if (area.kind === 'block') expect(Math.abs(xs[0] - at.get(area.ownerId)!), area.id).toBeLessThan(31)
      spots.push(...xs)
    }
    // an SHC is 5.4 m wide over its walkways: one that waits touches neither a pad's column nor another that waits
    spots.forEach((x, i) => {
      for (const other of [...pads, ...spots.slice(i + 1)]) expect(Math.abs(x - other)).toBeGreaterThan(5.4)
    })
  })

  it("takes a truck out of its stall by its own block's link, not the neighbour's beside it", () => {
    const roads = landsideGraphOf(atBlockEnds(config))
    for (const s of roads.stalls) {
      const path = landsideRoute(roads, roads.stallNode[s.id], roads.outLanes[0].kioskNode).map((id) => roads.nodes[id])
      const offLane = path[path.findIndex((n, i) => i > 1 && n.kind !== 'lane') - 1]
      expect(offLane.x, s.id).toBe(roads.lanes.find((l) => l.blockId === s.blockId)!.outX)
    }
  })

  it('stands no fence or light mast in the way of a yard crane, and one fence between two blocks', () => {
    const model = new SceneModel(config)
    const placed = infrastructurePlacements({ config, landside: roads, pads: lanes.pads, blocks: model.blockList })
    const fences = [...new Set(placed.filter((p) => p.key === 'yard-fence').map((p) => p.x))]
    expect(fences).toHaveLength(17)
    // the masts between the blocks; those along the truck road, at the gate and behind the tracks stand beyond the cranes' rails
    const onRoad = new Set([...landsideMastSpots(roads), ...railMastSpots(railLayoutOf(config)!, roads)].map(([x, z]) => `${x},${z}`))
    const firstBayZ = model.blockList[0].firstBayZ
    const masts = placed.filter((p) => p.key === 'yard-mast' && p.z > firstBayZ && !onRoad.has(`${p.x},${p.z}`)).map((p) => p.x)
    expect(masts.length).toBeGreaterThan(0)
    for (const b of config.yard!.blocks) for (const x of [...fences, ...masts]) expect(Math.abs(x - b.x), `${b.id}, ${x}`).toBeGreaterThan(ASC_HALF_WIDTH_M)
  })
})
