/**
 * What joins the type pages on the all equipment page (`modules/infoEquipment.ts`): who waits for whom, and work done per
 * machine. The type pages' own figures have their own tests.
 */
import { describe, expect, it } from 'vitest'
import type { EquipmentData } from '../modules/infoEquipment'
import { waitingCranes, workDone, yardCause } from '../modules/infoEquipment'
import { equipmentTypes } from '../modules/infoEquipmentText'
import { fixtures } from '../scenario/fixtures'
import { createEngineHost } from '../worker/engineHost'
import type { WorkerRequest } from '../worker/protocol'

async function start(name: keyof typeof fixtures & string, untilS: number) {
  const host = createEngineHost()
  let rid = 0
  const ask = async (req: WorkerRequest): Promise<unknown> => {
    const reply = await host.handle({ ...req, rid: ++rid })
    if (!reply.ok) throw new Error(reply.error)
    return reply.result
  }
  await ask({ op: 'load', config: fixtures[name], seed: fixtures[name].seed ?? 1 })
  await ask({ op: 'advance', to: untilS })
  return { ask, at: async (at: number) => (await ask({ op: 'query', kind: 'equipment', at })) as EquipmentData }
}

const TIMES = Array.from({ length: 60 }, (_, i) => 60 + i * 60)

describe('all equipment', () => {
  it('is the type pages\' own data, at the time on show and not the engine\'s', async () => {
    const { ask, at } = await start('vessel-ordering-pod-weight', 6000)
    const data = await at(2000)
    expect(data.quay).toEqual(await ask({ op: 'query', kind: 'quayCranes', at: 2000 }))
    expect(data.shuttles).toEqual(await ask({ op: 'query', kind: 'shuttles', at: 2000 }))
    expect(data.yard).toEqual(await ask({ op: 'query', kind: 'yardCranes', at: 2000 }))
    expect(data).toEqual(await (await start('vessel-ordering-pod-weight', 2000)).at(2000))
    for (const type of equipmentTypes(data)) expect(type.states.reduce((n, s) => n + s.now, 0)).toBe(type.machines.length)
  })

  it('names the yard crane a waiting quay crane depends on', async () => {
    const { at } = await start('vessel-ordering-pod-weight', 3700)
    const seen = new Set<string>()
    for (const t of TIMES) {
      const { quay, yard } = await at(t)
      for (const { box, waitS } of waitingCranes(quay!)) {
        expect(waitS).toBeGreaterThanOrEqual(0)
        const cause = box && yardCause(box, yard!)
        if (!cause) continue
        seen.add(cause.doing)
        expect(cause.crane.blockId).toBe(box!.holderId)
        if (cause.doing === 'dig') expect(cause.crane.now.task).toBe('dig')
      }
    }
    expect(seen).toContain('fetch')
  })

  it('takes the average hour over the machines that had work in it', async () => {
    const data = await (await start('shc-queue-chained', 3700)).at(3600)
    const shuttles = workDone(data).find((w) => w.kind === 'shc')!
    const busy = data.shuttles!.shuttles.filter((s) => s.hourly[s.hourly.length - 1] !== null)
    expect(busy.length).toBeLessThan(data.shuttles!.shuttles.length)
    expect(shuttles.each).toBeCloseTo(shuttles.total / busy.length, 9)
  })

  it('has null for a type the scenario does not have', async () => {
    const data = await (await start('crane-split-4sts', 600)).at(600)
    expect([data.quay === null, data.shuttles, data.yard]).toEqual([false, null, null])
    expect(workDone(data).map((w) => w.kind)).toEqual(['sts'])
  })
})
