/**
 * V11-01: every equipment kind (STS, SHC, ASC, truck, vessel, train ...) registers in one module (`modules/equipmentKinds/`) and the
 * renderer, dev API, picking, labels and inspector iterate the registry. This test checks the registry and fails on a
 * half-registered kind, so the author learns it from the test run, not from a later merge.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { EQUIPMENT_KINDS, kindOfEntity, registrationProblems, type EquipmentKindDef } from '../modules/equipmentKinds'
import { entityBounds } from '../modules/picking'
import { entityKind } from '../modules/entityInspector'
import { SceneModel } from '../modules/sceneModel'
import { fixtures } from '../scenario/fixtures'
import { emptyDelta } from './delta'
import { createEngineHost } from '../worker/engineHost'
import type { Delta, WorkerRequest } from '../worker/protocol'

const shcConfig = fixtures['shc-1sts-2shc-1wtp']
const truckConfig = fixtures['dual-truck-transaction']
const hatchConfig = fixtures['hatch-cover-cycle']
const TIME_S = 400

/** A model after the engine has run for a while: a vessel alongside, an STS, SHCs and ASCs at work. */
async function modelAfterRun(): Promise<SceneModel> {
  const host = createEngineHost()
  const model = new SceneModel(shcConfig, shcConfig.seed)
  let rid = 0
  const call = async (req: WorkerRequest) => {
    const reply = await host.handle({ ...req, rid: ++rid })
    if (!reply.ok) throw new Error(reply.error)
    return reply.delta as Delta
  }
  model.apply(await call({ op: 'load', config: shcConfig, seed: shcConfig.seed }))
  model.apply(await call({ op: 'run', condition: { time: TIME_S } }))
  return model
}

/** A landside model with one truck in the gate queue. */
function modelWithTruck(): SceneModel {
  const model = new SceneModel(truckConfig)
  model.apply(emptyDelta({ entities: [{ kind: 'truck', id: 'T1', t: 0, status: 'queued' }] }))
  return model
}

/** The train of the fixture stands at its place, with a stacker at work. */
function modelWithTrain(): SceneModel {
  const model = new SceneModel(fixtures['train-in-and-out'])
  model.apply(
    emptyDelta({
      entities: [
        { kind: 'train', id: 'TRAIN1', t: 0, status: 'working' },
        { kind: 'stacker', id: 'RS1', t: 0, status: 'idle' },
      ],
      motion: [{ entityId: 'TRAIN1', segments: [{ entityId: 'TRAIN1', axis: 'x', from: 500, to: 0, t0: 0, t1: 100, vPeak: 5, accel: 0.1, decel: 0.1 }] }],
    }),
  )
  return model
}

const catalogue = readFileSync(new URL('../i18n/messages.ts', import.meta.url), 'utf8')

describe('equipment-kind registry', () => {
  it('registers all kinds once each', () => {
    const names = EQUIPMENT_KINDS.map((k) => k.kind)
    expect(new Set(names).size).toBe(names.length)
    expect([...names].sort()).toEqual(['asc', 'hatch', 'shc', 'stacker', 'sts', 'train', 'truck', 'vessel'])
  })

  for (const def of EQUIPMENT_KINDS) {
    describe(def.kind, () => {
      it('is fully registered', () => {
        expect(registrationProblems(def)).toEqual([])
      })

      it('has an inspector catalogue entry', () => {
        expect(catalogue).toContain(`'inspector.kind.${def.kind}'`)
      })

      it('is found by id, has bounds, and scene state for the dev API', async () => {
        const model = def.kind === 'train' || def.kind === 'stacker' ? modelWithTrain() : def.kind === 'truck' ? modelWithTruck() : def.kind === 'hatch' ? new SceneModel(hatchConfig) : await modelAfterRun()
        const ids = def.ids(model)
        expect(ids.length).toBeGreaterThan(0)
        const id = ids[0]!
        expect(kindOfEntity(model, id)).toBe(def.kind)
        expect(entityKind(model, id)).toBe(def.kind)
        // a hatch panel lies on its hatch only while its vessel is alongside
        const t = def.kind === 'hatch' ? 0 : TIME_S
        if (def.kind === 'hatch') model.apply(emptyDelta({ entities: [{ kind: 'vessel', id: 'V001', t: 0, status: 'berthed', berthX: 50 }] }))
        expect(entityBounds(model, id, t)).not.toBeNull()
        expect(def.sceneState(model, id, t)).toHaveProperty('status')
        expect(def.sceneKey).not.toBe(def.rigKey)
      })
    })
  }

  it('fails on a half-registered kind', () => {
    const half = { ...EQUIPMENT_KINDS[0]!, bounds: undefined, createRenderer: undefined, describe: undefined } as unknown as EquipmentKindDef
    const problems = registrationProblems(half).join(' ')
    expect(problems).toMatch(/bounds/)
    expect(problems).toMatch(/createRenderer/)
    expect(problems).toMatch(/describe/)
  })
})
