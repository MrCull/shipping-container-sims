#!/usr/bin/env node
/**
 * One hash over the code that CI's lint, build and tests read, so a run can tell that this very code already passed
 * (.github/workflows/pr-checks.yml keeps a cache entry per hash that passed). A commit that changes only Markdown leaves
 * the hash as it was; a merge of a moved `main` changes it, since CI checks out the merge commit.
 *
 *   node scripts/checked-code.mjs [--with <text>] [--github-output FILE]
 *
 * Counts every tracked file of HEAD but Markdown, and the Markdown files a unit test reads (UNIT_READ_DOCS).
 * `--with` is hashed too: the browser tests pass the groups they run. Prints `hash=<hex>`, or appends it to FILE.
 *
 * Test: node --test scripts/test-checked-code.mjs
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { UNIT_READ_DOCS } from './unit-select.mjs'

/**
 * @param {string} tree the output of `git ls-tree -r -z`: `<mode> <type> <id>\t<path>`, NUL-separated
 * @param {string} [extra]
 */
export function codeHash(tree, extra = '') {
  const code = tree.split('\0').filter((entry) => {
    const path = entry.slice(entry.indexOf('\t') + 1)
    return entry && (!path.endsWith('.md') || Object.hasOwn(UNIT_READ_DOCS, path))
  })
  return createHash('sha256').update(JSON.stringify([code, extra])).digest('hex').slice(0, 40)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2)
  const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
  const tree = execFileSync('git', ['ls-tree', '-r', '-z', '--full-tree', 'HEAD'], { encoding: 'utf8', maxBuffer: 1 << 26 })
  const line = `hash=${codeHash(tree, opt('--with'))}`
  console.log(line)
  const out = opt('--github-output')
  if (out) appendFileSync(out, `${line}\n`)
}
