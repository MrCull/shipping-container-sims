#!/usr/bin/env node
/**
 * The test half of `pnpm run verify`, after `verify:checks`:
 *
 *   node scripts/verify-tests.mjs [--all] [base]
 *
 * Unit tests: those the changed paths need (`unit-select.mjs --run [base]`), or every one with `--all`. Then, when
 * smoke-select picks the `weight` group for the same paths, the render budget smoke (draw calls and triangles at fixed
 * cameras, about half a minute): it is the one browser test a change to the 3D view often breaks unseen
 * (#509). Then the browser tests the branch adds or changes (`changedSmokeTests`): #659 pushed a new one nobody had run.
 * Both run after a failed unit test too, so that one run names all. The other selected groups are only named, with the command that runs them. No browser: a warning, not a failure.
 *
 * Test: node --test scripts/test-verify-tests.mjs
 */
import { chromium } from '@playwright/test'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { loadSelectionInputs, selectGroups } from './smoke-select.mjs'
import { changedFiles, resolveBase } from './unit-select.mjs'

/**
 * What to do about the smoke groups a change selects: run the render budget or not, and the lines to print. Pure.
 * @param {string[]} groups
 * @param {boolean} hasBrowser
 */
export function smokePlan(groups, hasBrowser) {
  const command = (names) => `pnpm run test:smoke --grep "${names.map((g) => `@${g}`).join('|')}" --trace off`
  const others = groups.filter((g) => g !== 'weight')
  const weight = groups.includes('weight')
  const lines = []
  if (weight && !hasBrowser) lines.push(`WARNING: no Chromium here, so the render budget was not checked; CI will. With a browser: ${command(['weight'])}`)
  if (others.length) lines.push(`Smoke groups this change also selects, left to CI: ${others.join(', ')}. To run them here: ${command(others)}`)
  return { run: weight && hasBrowser, lines }
}

/** More changed browser tests than this are left to CI: a helper or a whole spec was reworked. */
export const MAX_CHANGED_SMOKE = 8

/**
 * The line of each `test(` in a smoke spec that the changed lines fall in. A test runs up to the next one; a change above the
 * first (imports, helpers) means every test. Pure.
 * @param {string} source the spec as it is now
 * @param {number[] | 'all'} changed line numbers from 1
 */
export function changedSmokeTests(source, changed) {
  const starts = source.split('\n').flatMap((line, i) => (/^\s*test\(/.test(line) ? [i + 1] : []))
  if (changed === 'all' || changed.some((n) => n < starts[0])) return starts
  return starts.filter((start, i) => changed.some((n) => n >= start && n < (starts[i + 1] ?? Infinity)))
}

/** The new-side line numbers of a `git diff -U0`; lines that were only removed count as the line they stood after. */
export function changedLines(diff) {
  return [...diff.matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm)].flatMap(([, from, count = '1']) => Array.from({ length: Math.max(1, +count) }, (_, i) => +from + i))
}

/** `<spec>:<line>` for every browser test that differs from `base`; a file git does not know yet counts whole. */
function smokeTestsSince(root, base, files) {
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' })
  return files
    .filter((f) => f.endsWith('.smoke.ts') && existsSync(`${root}${f}`))
    .flatMap((f) => {
      const changed = git('ls-files', '--', f) ? changedLines(git('diff', '-U0', base, '--', f)) : 'all'
      return changedSmokeTests(readFileSync(`${root}${f}`, 'utf8'), changed).map((line) => `${f}:${line}`)
    })
}

/** As playwright.config.ts looks for it. */
const hasBrowser = () => [chromium.executablePath(), process.env.CHROMIUM_PATH, '/opt/pw-browsers/chromium'].some((p) => p && existsSync(p))

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const run = (cmd, args, env = {}) => {
    const { status } = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } })
    if (status !== 0) process.exitCode = status ?? 1
  }
  const args = process.argv.slice(2).filter((a) => a !== '--all')
  if (args.length < process.argv.length - 2) run('pnpm', ['test'])
  else run(process.execPath, ['scripts/unit-select.mjs', '--run', ...args])

  let files, base
  try {
    base = resolveBase(root, args[0]).sha
    files = changedFiles(root, base)
  } catch (e) {
    console.error(`verify: ${e.message}`)
    process.exit(2)
  }
  const { groups } = selectGroups({ labels: [], files, ...loadSelectionInputs(root) })
  const browser = hasBrowser()
  const plan = smokePlan(groups.map((g) => g.group), browser)
  // `verify:checks` has just built both bundles, so the run's servers serve those instead of building them again
  const smoke = (...select) => run('pnpm', ['run', 'test:smoke', ...select, '--trace', 'off'], { SMOKE_BUILD_PREBUILT: '1', SMOKE_PROD_PREBUILT: '1', SMOKE_PROD_DIR: 'dist' })
  if (plan.run) smoke('--project=dev', '--grep', '@weight')
  const changed = smokeTestsSince(root, base, files)
  if (changed.length && browser && changed.length <= MAX_CHANGED_SMOKE) smoke('--pass-with-no-tests', ...changed)
  else if (changed.length) console.log(`WARNING: ${changed.length} new or changed browser tests were not run here (${browser ? `more than ${MAX_CHANGED_SMOKE}` : 'no Chromium'}); run the ones you wrote before you push: pnpm run test:smoke ${changed.join(' ')} --trace off`)
  for (const line of plan.lines) console.log(line)
  if (process.exitCode) console.error('verify: FAILED, see above')
}
