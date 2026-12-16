/**
 * `docs/decision-points.md` restates facts the engine owns: the contract versions and, per decision point, the default
 * strategy and the registered strategy names. This test keeps the two in step, so an engine change that bumps a
 * version or adds a strategy fails here until the doc says so.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DECISION_CONTRACT_VERSIONS, strategies, type DecisionPointId } from '../engine'

const doc = readFileSync(new URL('../docs/decision-points.md', import.meta.url), 'utf8')
const decisionPoints = Object.keys(DECISION_CONTRACT_VERSIONS) as DecisionPointId[]

/** The first table row naming `dp` in its first cell: the decision point table comes before the params table. */
function tableRow(dp: DecisionPointId): string | undefined {
  return doc.split('\n').find((line) => line.startsWith(`| \`${dp}\` `))
}

describe('docs/decision-points.md matches the engine', () => {
  it('names exactly the decision points whose contract version is not 1', () => {
    const sentence = /`DECISION_CONTRACT_VERSIONS`\s*\(([^)]*)\)/.exec(doc)?.[1]
    expect(sentence, 'the `DECISION_CONTRACT_VERSIONS` (...) summary is missing').toBeDefined()
    const named = [...(sentence ?? '').matchAll(/`(\w+)`/g)].map((m) => m[1]).sort()
    const notOne = decisionPoints.filter((dp) => DECISION_CONTRACT_VERSIONS[dp] !== 1).sort()
    expect(named).toEqual(notOne)
    for (const dp of notOne) expect(sentence, `${dp} is version ${DECISION_CONTRACT_VERSIONS[dp]}`).toContain(String(DECISION_CONTRACT_VERSIONS[dp]))
  })

  it.each(decisionPoints)('%s: a table row with the default in bold and every registered strategy', (dp) => {
    const row = tableRow(dp)
    expect(row, `no table row starts with \`${dp}\``).toBeDefined()
    const entry = strategies[dp]
    expect(row).toContain(`**\`${entry.default}\`**`)
    for (const name of Object.keys(entry.strategies)) expect(row, `strategy ${name} is not in the row`).toContain(`\`${name}\``)
  })
})
