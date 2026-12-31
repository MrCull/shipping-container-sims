/**
 * Layered arrival stow in the browser views (#447): with `vesselPlanning.arrivalStow: 'layered'` set explicitly, the bay
 * view and the 3D hull draw the same boxes, every worked hold bay shows its ROB layer under its discharge in both, and
 * ROB keeps its own colour, apart from the discharge and load colours.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildBayView, bayOrder, type BayViewData } from '../modules/bayView'
import { bayViewDataAt } from '../modules/bayViewScene'
import { SceneModel } from '../modules/sceneModel'
import { ROB_HEX, robColourOf } from '../modules/colourBy'
import { presets } from '../terminals/presets'
import { parseVesselSlotId } from '../scenario/vesselClasses'
import type { ScenarioConfig } from '../scenario/types'
import { createEngineHost } from '../worker/engineHost'
import type { Delta, WorkerRequest } from '../worker/protocol'

const base = presets['TTI Algeciras baseline']()
const config: ScenarioConfig = { ...base, vesselPlanning: { ...base.vesselPlanning, arrivalStow: 'layered' } }
const ENGINE_S = 900

interface Cell {
  bay: number
  row: number
  tier: number
  half: string
  rob: boolean
}
const stackOf = (c: Cell) => `${c.bay}:${c.row}:${c.half}`
const keyOf = (c: Cell) => `${stackOf(c)}:${c.tier}:${c.rob ? 'rob' : 'box'}`

/** Hold and deck cells of the bay view that hold a box on board, ROB marked. */
function bayViewCells(data: BayViewData): Cell[] {
  const out: Cell[] = []
  for (const bay of bayOrder(data.sizeClass))
    for (const s of buildBayView(data, bay, { colourMode: 'status', robDisplay: 'grey' }).sections)
      for (const t of s.tiers)
        for (const p of t.positions)
          for (const c of p.cells)
            if (c.status === 'planned-discharge' || c.status === 'rob') out.push({ bay, row: p.row, tier: t.tier, half: String(c.half), rob: c.status === 'rob' })
  return out
}

/** Boxes the 3D scene draws on the vessel at `t`: worked cargo by custody, plus the ROB mesh's boxes. */
function sceneCells(model: SceneModel, vesselId: string, t: number): Cell[] {
  const out: Cell[] = []
  for (const id of model.containerIds) {
    const c = model.custodyAt(id, t)
    if (c?.kind !== 'vesselSlot') continue
    const s = parseVesselSlotId(c.id)
    if (s.vesselId === vesselId) out.push({ bay: s.bay, row: s.row, tier: s.tier, half: String(s.half), rob: false })
  }
  for (const b of model.robBoxesOf(vesselId)) out.push({ bay: b.bay, row: b.row, tier: b.tier, half: String(b.half), rob: true })
  return out
}

/** Bays with both ROB and discharge, and every stack whose discharge sits at or below a ROB box of the same stack. */
function layering(cells: Cell[]): { layeredBays: Set<number>; robBays: Set<number>; dischargeBays: Set<number>; robAboveDischarge: string[] } {
  const robTop = new Map<string, number>()
  for (const c of cells) if (c.rob) robTop.set(stackOf(c), Math.max(robTop.get(stackOf(c)) ?? -1, c.tier))
  const robBays = new Set(cells.filter((c) => c.rob).map((c) => c.bay))
  const dischargeBays = new Set(cells.filter((c) => !c.rob).map((c) => c.bay))
  const robAboveDischarge = cells.filter((c) => !c.rob && c.tier <= (robTop.get(stackOf(c)) ?? -1)).map(keyOf)
  return { layeredBays: new Set([...dischargeBays].filter((b) => robBays.has(b))), robBays, dischargeBays, robAboveDischarge }
}

async function run(): Promise<{ model: SceneModel; data: Record<string, BayViewData> }> {
  const host = createEngineHost()
  const model = new SceneModel(config, config.seed)
  let rid = 0
  const call = async (req: WorkerRequest): Promise<{ delta: Delta; result: unknown }> => {
    const reply = await host.handle({ ...req, rid: ++rid })
    if (!reply.ok) throw new Error(reply.error)
    model.apply(reply.delta)
    return reply
  }
  await call({ op: 'load', config, seed: config.seed })
  await call({ op: 'advance', to: ENGINE_S })
  const data: Record<string, BayViewData> = {}
  for (const v of config.vessels) data[v.id] = (await call({ op: 'query', kind: 'bayView', id: v.id })).result as BayViewData
  return { model, data }
}

describe('layered arrival stow in the bay view and the 3D hull (#447)', async () => {
  const { model, data } = await run()
  const ids = config.vessels.map((v) => v.id)

  it('the two views draw the same boxes, ROB included', () => {
    for (const id of ids) {
      const scene = sceneCells(model, id, ENGINE_S).map(keyOf).sort()
      expect(bayViewCells(bayViewDataAt(data[id], model, ENGINE_S)).map(keyOf).sort(), id).toEqual(scene)
    }
  })

  it('every bay with discharge shows its ROB layer under the discharge, in both views', () => {
    let layered = 0
    for (const id of ids) {
      for (const cells of [bayViewCells(bayViewDataAt(data[id], model, ENGINE_S)), sceneCells(model, id, ENGINE_S)]) {
        const l = layering(cells)
        expect([...l.dischargeBays].filter((b) => !l.robBays.has(b)), `${id}: discharge bays without ROB`).toEqual([])
        expect(l.robAboveDischarge, id).toEqual([])
        layered += l.layeredBays.size
      }
    }
    expect(layered).toBeGreaterThan(0)
  })

  it('a worked layered bay is not called a remain-on-board bay (no ROB-bay note or strip state)', () => {
    let worked = 0
    for (const id of ids) {
      const d = data[id]
      const workedBays = new Set(d.slots.map((s) => s.bay))
      for (const bay of bayOrder(d.sizeClass)) {
        const v = buildBayView(d, bay, { colourMode: 'status', robDisplay: 'grey' })
        const hasWork = v.sections.some((sec) => sec.tiers.some((t) => t.positions.some((p) => p.cells.some((c) => workedBays.has(bay) && c.status !== 'rob' && c.status !== 'empty'))))
        if (!hasWork) continue
        worked++
        expect(v.rob, `${id} bay ${bay}`).toBe(false)
        expect(v.strip.find((e) => e.bay === bay)?.state, `${id} bay ${bay}`).not.toBe('rob')
      }
    }
    expect(worked).toBeGreaterThan(0)
  })

  it('ROB is drawn in its own token colour, apart from discharge and load, in both views', () => {
    const skin = readFileSync(resolve(__dirname, '../skin.css'), 'utf8')
    const token = (name: string) => new RegExp(`${name}:\\s*(#[0-9a-f]{6})`, 'i').exec(skin)?.[1]?.toLowerCase()
    expect(token('--tt-data-rob')).toBe(ROB_HEX)
    expect([token('--tt-data-discharge'), token('--tt-data-load')]).not.toContain(ROB_HEX)
    // 3D: the ROB mesh paints the ROB grey under the default display
    expect(robColourOf('grey', 'default', { line: 'MSC', full: true }, 0, { ports: [] }).hex).toBe(ROB_HEX)
    // bay view: ROB cells carry the ROB status (drawn with --tt-data-rob), never a discharge or load status
    const id = ids[0]
    const rob = bayViewCells(bayViewDataAt(data[id], model, ENGINE_S)).filter((c) => c.rob)
    expect(rob.length).toBeGreaterThan(0)
  })
})
