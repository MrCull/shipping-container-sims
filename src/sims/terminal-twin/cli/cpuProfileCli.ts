/**
 * Which code takes the computer's time in a run (logic; `cpuProfile.ts` is the process entry point):
 *
 *   pnpm run tt:cpu <preset|fixture> [--host] [--from 3120] [--for 600] [--step 10] [--top 25] [--save run.cpuprofile]
 *
 * Runs to `--from`, then profiles the next `--for` sim seconds in requests of `--step` seconds, and prints the speed (sim
 * seconds per wall second, ms per request) and the functions with the most self time. `--host` goes through the engine
 * worker's host (`worker/engineHost.ts`), as the browser does: it shows what each request costs on top of the engine.
 * Not to be confused with `tt:profile`, which says how the simulated machines spend their time.
 *
 * Exit codes: 0 ok, 1 the run failed, 2 usage error.
 */
import { writeFileSync } from 'node:fs'
import { Session, type Profiler } from 'node:inspector/promises'
import { parseArgs } from 'node:util'
import { createSimulation } from '../engine'
import { fixtures } from '../scenario/fixtures'
import type { ScenarioConfig } from '../scenario/types'
import { presets } from '../terminals/presets'
import { createEngineHost } from '../worker/engineHost'
import type { WorkerRequest } from '../worker/protocol'

export const CPU_PROFILE_USAGE = `Usage: pnpm run tt:cpu <preset|fixture> [options]

  --host           Go through the engine worker's host, as the browser does (default: the bare engine)
  --from <s>       Start the profile at this sim time (default 3120: ships at work)
  --for <s>        Profile this many sim seconds (default 600)
  --step <s>       Sim seconds per request (default 10)
  --top <n>        Functions to print (default 25)
  --save <file>    Also write the .cpuprofile (opens in Chrome DevTools)`

export interface SelfTime {
  name: string
  file: string
  ms: number
  share: number
}

/** Self time per function, longest first; the time in which nothing ran is left out. Pure. */
export function selfTimes(profile: Profiler.Profile): SelfTime[] {
  const nodes = new Map(profile.nodes.map((n) => [n.id, n.callFrame]))
  const byFunction = new Map<string, SelfTime>()
  let total = 0
  profile.samples?.forEach((id, i) => {
    const frame = nodes.get(id)!
    if (frame.functionName === '(idle)' || frame.functionName === '(program)') return
    const ms = (profile.timeDeltas?.[i] ?? 0) / 1000
    const file = frame.url.replace(/\?.*$/, '').replace(/^.*\/(terminal-twin|node_modules)\//, '')
    const key = `${frame.functionName}|${file}|${frame.lineNumber}`
    const entry = byFunction.get(key) ?? { name: frame.functionName || '(anonymous)', file, ms: 0, share: 0 }
    entry.ms += ms
    total += ms
    byFunction.set(key, entry)
  })
  return [...byFunction.values()].map((e) => ({ ...e, share: total ? e.ms / total : 0 })).sort((a, b) => b.ms - a.ms)
}

/** Advances a run to a sim time and returns the time it got to: less when the run has ended. */
type Advance = (to: number) => Promise<number>

async function engineRun(config: ScenarioConfig): Promise<Advance> {
  const sim = createSimulation(config)
  return async (to) => {
    sim.runUntil({ time: to })
    if (sim.firstError) throw new Error(sim.firstError.message)
    return sim.now
  }
}

async function hostRun(config: ScenarioConfig): Promise<Advance> {
  const host = createEngineHost()
  let rid = 0
  const call = async (req: WorkerRequest) => {
    const reply = await host.handle({ ...req, rid: rid++ })
    if (!reply.ok) throw new Error(reply.error)
    if (reply.info.firstError) throw new Error(reply.info.firstError)
    return reply.info.now
  }
  await call({ op: 'load', config, seed: config.seed })
  return (to) => call({ op: 'advance', to })
}

class UsageError extends Error {}

function scenarioNamed(name: string | undefined): ScenarioConfig {
  if (name !== undefined && Object.hasOwn(presets, name)) return presets[name]!()
  if (name !== undefined && Object.hasOwn(fixtures, name)) return fixtures[name]!
  throw new UsageError(`Name a preset (${Object.keys(presets).join('; ')}) or a fixture (${Object.keys(fixtures).join(', ')})`)
}

function numberOf(option: string, text: string, min: number): number {
  const n = Number(text)
  if (!Number.isFinite(n) || n < min || text.trim() === '') throw new UsageError(`bad --${option} "${text}"`)
  return n
}

export async function runCpuProfileCli(argv: string[], print: (line: string) => void = console.log): Promise<number> {
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        host: { type: 'boolean', default: false },
        from: { type: 'string', default: '3120' },
        for: { type: 'string', default: '600' },
        step: { type: 'string', default: '10' },
        top: { type: 'string', default: '25' },
        save: { type: 'string' },
      },
    })
    const config = scenarioNamed(positionals[0])
    const from = numberOf('from', values.from, 0)
    const span = numberOf('for', values.for, 1)
    const step = numberOf('step', values.step, 0.1)
    const top = numberOf('top', values.top, 1)

    const advance = await (values.host ? hostRun(config) : engineRun(config))
    if (from > 0 && (await advance(from)) < from) throw new UsageError(`${config.name} ends before --from ${from}`)

    const session = new Session()
    session.connect()
    await session.post('Profiler.enable')
    await session.post('Profiler.start')
    const started = performance.now()
    let now = from
    let requests = 0
    for (let to = from; to < from + span; ) {
      to = Math.min(to + step, from + span)
      now = await advance(to)
      requests++
      if (now < to) break // the run has ended
    }
    const wallMs = performance.now() - started
    const { profile } = await session.post('Profiler.stop')
    session.disconnect()

    print(`${config.name}, ${values.host ? 'worker host' : 'bare engine'}, sim time ${from} to ${Math.round(now)} s`)
    print(`Speed: x${Math.round((now - from) / (wallMs / 1000))} (${requests} requests, ${(wallMs / requests).toFixed(1)} ms each; the profiler slows it a little)`)
    print('')
    print('  self ms   share  function')
    for (const e of selfTimes(profile).slice(0, top)) print(`${e.ms.toFixed(0).padStart(9)}${`${(e.share * 100).toFixed(1)} %`.padStart(8)}  ${e.name}  ${e.file}`)
    if (values.save) writeFileSync(values.save, JSON.stringify(profile))
    return 0
  } catch (err) {
    print(`Error: ${(err as Error).message}`)
    if (!(err instanceof UsageError) && !(err as { code?: string }).code?.startsWith('ERR_PARSE_ARGS')) return 1
    print(CPU_PROFILE_USAGE)
    return 2
  }
}
