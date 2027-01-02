/** `tt:study` (#663, #664, #665): the three studies from the command line, and what it saves. */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { runStudyCli } from '../cli/studyCli'
import { evaluateForecasts } from '../study/forecast/evaluate'
import { exampleShiftFile } from '../study/forecast/example'

const dir = mkdtempSync(join(tmpdir(), 'tt-study-'))
const run = (line: string): { code: number; out: string } => {
  const lines: string[] = []
  const code = runStudyCli(line.split(' ').filter(Boolean), (l) => lines.push(l))
  return { code, out: lines.join('\n') }
}
const saved = (name: string): string => join(dir, name)

describe('tt:study', () => {
  it('cranes: every plan with its verdict, over several seeds', () => {
    const { code, out } = run(`cranes --fixture crane-split-4sts --vessel V001 --seeds 1,2 --json ${saved('c.json')}`)
    expect(code).toBe(0)
    expect(out).toContain('improvement')
    expect(out).toContain('Over all seeds')
    expect(JSON.parse(readFileSync(saved('c.json'), 'utf8'))).toMatchObject({ kind: 'crane-seeds', studies: [{ seed: 1 }, { seed: 2 }] })
  })

  it('outage: saved and made again with the same hashes', () => {
    const first = run(`outage --fixture asc-2asc-block-conflict --asc B01-ASC1 --at 1200 --json ${saved('o.json')}`)
    expect(first.code).toBe(0)
    const again = run(`outage --replay ${saved('o.json')}`)
    const hashes = (s: string) => s.split('\n').find((l) => l.startsWith('Hashes'))
    expect(hashes(again.out)).toBe(hashes(first.out))
    expect(run('outage --preset Small --asc B01-ASC1 --at 1').code).toBe(2)
    expect(run('outage --fixture landside-morning-peak --asc B01-ASC1 --at 10')).toMatchObject({ code: 1, out: expect.stringContaining('random-trucks') })
  })

  it('forecast: the example file, and a mistake in it', () => {
    expect(run(`forecast --write-example ${saved('s.json')}`).code).toBe(0)
    expect(JSON.parse(readFileSync(saved('s.json'), 'utf8'))).toEqual(JSON.parse(JSON.stringify(exampleShiftFile())))
    const { code, out } = run(`forecast --shifts ${saved('s.json')} --json ${saved('r.json')}`)
    expect(code).toBe(0)
    expect(out).toContain('synthetic outcomes')
    const { report, data } = JSON.parse(readFileSync(saved('r.json'), 'utf8'))
    expect(evaluateForecasts(data)).toEqual(report)
    writeFileSync(saved('bad.json'), JSON.stringify({ ...exampleShiftFile(), timeZone: 'Nowhere' }))
    expect(run(`forecast --shifts ${saved('bad.json')}`)).toMatchObject({ code: 1, out: expect.stringContaining('timeZone') })
  })

  it('wrong use gets the usage text', () => {
    for (const line of ['', 'weather', 'cranes --fixture crane-split-4sts', 'cranes --at 3', 'outage --fixture crane-split-4sts --asc X', 'outage --fixture crane-split-4sts --asc X --at soon', 'forecast --fixture crane-split-4sts --days 1,2', 'cranes --nonsense']) {
      const { code, out } = run(line)
      expect([line, code]).toEqual([line, 2])
      expect(out).toContain('Usage')
    }
    expect(run('--help').code).toBe(0)
  })
})
