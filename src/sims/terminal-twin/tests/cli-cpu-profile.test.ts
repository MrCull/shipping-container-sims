/** `pnpm run tt:cpu`: the functions that take the computer's time, for the bare engine and through the worker's host. */
import { describe, expect, it } from 'vitest'
import { runCpuProfileCli, selfTimes } from '../cli/cpuProfileCli'

async function cli(...args: string[]) {
  const out: string[] = []
  return { exitCode: await runCpuProfileCli(args, (line) => out.push(line)), text: out.join('\n') }
}

describe('tt:cpu', () => {
  it('adds up self time per function, longest first, without idle time', () => {
    const node = (id: number, functionName: string, url: string) => ({ id, callFrame: { functionName, scriptId: '1', url, lineNumber: id, columnNumber: 0 } })
    const rows = selfTimes({
      nodes: [node(1, 'step', 'file:///r/src/sims/terminal-twin/engine/simulation.ts?x=1'), node(2, '(idle)', ''), node(3, 'react', 'file:///r/a.ts')],
      startTime: 0,
      endTime: 100_000,
      samples: [1, 2, 3, 1],
      timeDeltas: [10_000, 50_000, 10_000, 20_000],
    })
    expect(rows.map((r) => [r.name, r.ms, r.share])).toEqual([['step', 30, 0.75], ['react', 10, 0.25]])
    expect(rows[0]!.file).toBe('engine/simulation.ts')
  })

  it.each([[[]], [['--host']]])('profiles a stretch of a run %j', async (mode) => {
    const r = await cli('asc-1sts-10-boxes-1block', ...mode, '--from', '100', '--for', '200', '--step', '50', '--top', '5')
    expect(r.exitCode, r.text).toBe(0)
    expect(r.text).toContain(`${mode.length ? 'worker host' : 'bare engine'}, sim time 100 to 300 s`)
    expect(r.text).toContain('(4 requests')
  })

  it('refuses an unknown scenario, a bad number and a start after the end', async () => {
    for (const args of [['no such'], ['asc-1sts-10-boxes-1block', '--for', 'x'], ['asc-1sts-10-boxes-1block', '--from', '9999999']]) expect((await cli(...args)).exitCode, args.join(' ')).toBe(2)
  })
})
