/**
 * A "Run to..." jump sends one compacted delta. The engine plans ahead, so a truck still in its stall may already have its
 * exit planned: it must keep the heading (and place) that step by step playback gives it, not lie across the other stalls.
 */
import { expect, it } from 'vitest'
import { SceneModel } from '../modules/sceneModel'
import { fixtures } from '../scenario/fixtures'
import { createEngineHost } from '../worker/engineHost'
import type { WorkerRequest } from '../worker/protocol'

async function player(name: string) {
  const config = fixtures[name]
  const host = createEngineHost()
  const model = new SceneModel(config, config.seed)
  let rid = 0
  const send = async (req: WorkerRequest) => {
    const reply = await host.handle({ ...req, rid: ++rid })
    if (!reply.ok) throw new Error(reply.error)
    model.apply(reply.delta)
  }
  await send({ op: 'load', config, seed: config.seed } as WorkerRequest)
  return { model, send }
}

it.each(['landside-morning-peak', 'truck-holding-overflow'])('trucks stand the same after a jump as after playback: %s', async (name) => {
  const played = await player(name)
  let compared = 0
  for (let t = 2100; t <= 3600; t += 100) {
    await played.send({ op: 'advance', to: t } as WorkerRequest)
    const jumped = await player(name)
    await jumped.send({ op: 'run', condition: { time: t } } as WorkerRequest)
    for (const id of jumped.model.truckIds) {
      const a = jumped.model.truckPose(id, t)
      const b = played.model.truckPose(id, t)
      if (!b.visible || b.travelling) continue
      expect({ id, t, x: a.x, z: a.z }).toEqual({ id, t, x: b.x, z: b.z })
      expect(Math.cos(a.yaw - b.yaw), `${id} at ${t}`).toBeCloseTo(1, 6)
      compared++
    }
  }
  expect(compared).toBeGreaterThan(20)
})
