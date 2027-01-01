#!/usr/bin/env node
/**
 * The test half of `pnpm run verify`, after `verify:checks`:
 *
 *   node scripts/verify-tests.mjs [--all] [base]
 *
 * Unit tests: those the changed paths need (`unit-select.mjs --run [base]`), or every one with `--all`. Then, when
 * smoke-select picks the `weight` group for the same paths, the render budget smoke (draw calls and triangles at fixed
 * cameras, about half a minute): it is the one browser test a change to the 3D view often breaks unseen
 * (#509). It runs after a failed unit test too, so that one run names both. The other selected groups are only named, with the command that runs them. No browser: a warning, not a failure.
 *
 * Test: node --test scripts/test-verify-tests.mjs
 */
import { chromium } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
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

  let files
  try {
    files = changedFiles(root, resolveBase(root, args[0]).sha)
  } catch (e) {
    console.error(`verify: ${e.message}`)
    process.exit(2)
  }
  const { groups } = selectGroups({ labels: [], files, ...loadSelectionInputs(root) })
  const plan = smokePlan(groups.map((g) => g.group), hasBrowser())
  // `verify:checks` has just built both bundles, so the run's servers serve those instead of building them again
  if (plan.run) run('pnpm', ['run', 'test:smoke', '--project=dev', '--grep', '@weight', '--trace', 'off'], { SMOKE_BUILD_PREBUILT: '1', SMOKE_PROD_PREBUILT: '1', SMOKE_PROD_DIR: 'dist' })
  for (const line of plan.lines) console.log(line)
  if (process.exitCode) console.error('verify: FAILED, see above')
}
