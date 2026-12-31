#!/usr/bin/env node
/**
 * Merges three versions of the Terminal Twin render budget (tests/browser/renderBudget.budget.ts) and prints the result:
 * each count is main's plus what the branch added to or took from the base, since both changes are drawn after the merge.
 * It is an estimate: CI's browser tests, or a local `verify`, measure the merged scene against it. Of the text, main's is kept, and above the
 * counts the comment lines only the branch has come first. Exits 1 (nothing printed) when a side changed anything else.
 *
 *   node scripts/merge-render-budget.mjs <base> <main> <branch>
 *
 * Test: node --test scripts/test-merge-render-budget.mjs
 */
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const COUNTS = /^(\s*)('?[\w-]+'?): \{ calls: ([\d_]+), triangles: ([\d_]+) \},$/
const OPEN = /^export const RENDER_BUDGETS\b.*\{$/
const num = (s) => Number(s.replace(/_/g, ''))
const fmt = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '_')

/** The file as the text before the budgets, their comment lines, the count per camera, and the text after them. */
function parse(source, name) {
  const lines = source.split('\n')
  const open = lines.findIndex((l) => OPEN.test(l))
  const close = lines.indexOf('}', open)
  if (open < 0 || close < 0) throw new Error(`${name}: no RENDER_BUDGETS`)
  const comments = []
  const counts = new Map()
  for (const line of lines.slice(open + 1, close)) {
    const m = COUNTS.exec(line)
    if (m) counts.set(m[2], { indent: m[1], calls: num(m[3]), triangles: num(m[4]) })
    else if (/^\s*\/\//.test(line) && counts.size === 0) comments.push(line)
    else throw new Error(`${name}: cannot read "${line.trim()}"`)
  }
  return { head: lines.slice(0, open + 1).join('\n'), comments, counts, tail: lines.slice(close).join('\n') }
}

export function mergeRenderBudget(baseSource, mainSource, branchSource) {
  const base = parse(baseSource, 'base')
  const main = parse(mainSource, 'main')
  const branch = parse(branchSource, 'branch')
  if (branch.head !== base.head || branch.tail !== base.tail) throw new Error('branch: changed more than the budgets')
  const cameras = [...main.counts.keys()]
  for (const side of [base, branch])
    if ([...side.counts.keys()].join() !== cameras.join()) throw new Error('the cameras differ')
  const known = new Set([...base.comments, ...main.comments])
  const counts = cameras.map((camera) => {
    const [b, m, p] = [base, main, branch].map((s) => s.counts.get(camera))
    return `${m.indent}${camera}: { calls: ${m.calls + p.calls - b.calls}, triangles: ${fmt(m.triangles + p.triangles - b.triangles)} },`
  })
  return [main.head, ...branch.comments.filter((c) => !known.has(c)), ...main.comments, ...counts, main.tail].join('\n')
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const files = process.argv.slice(2)
  if (files.length !== 3) {
    console.error('usage: merge-render-budget.mjs <base> <main> <branch>')
    process.exit(2)
  }
  try {
    process.stdout.write(mergeRenderBudget(...files.map((f) => readFileSync(f, 'utf8'))))
  } catch (e) {
    console.error(`merge-render-budget: ${e.message}`)
    process.exit(1)
  }
}
