#!/usr/bin/env node
/**
 * The first half of `pnpm run verify` (`verify:checks`): the type check, the repo checks and lint side by side, then the
 * production build and the smoke build (the browser tests' bundle, which leaves parts out and so can fail alone: #633).
 * Each prints its output when it ends, so one run shows every type, repo and lint error; the builds only run when all
 * three pass. Exit 1 when anything failed.
 *
 * Test: node --test scripts/test-verify-checks.mjs
 */
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const JOBS = [
  { name: 'types', command: ['pnpm', 'exec', 'vue-tsc', '-b'] },
  { name: 'repo checks', command: ['pnpm', 'run', 'verify:repo'] },
  { name: 'lint', command: ['pnpm', 'run', 'lint'] },
]
const BUILDS = [
  { name: 'build', command: ['pnpm', 'exec', 'vite', 'build'] },
  { name: 'smoke build', command: ['pnpm', 'run', 'build:smoke', '--logLevel', 'warn'] },
]

/** Runs one job, prints its output in one piece under a line with its result, and answers whether it passed. */
function runJob({ name, command: [cmd, ...args] }, { cwd, print }) {
  return new Promise((done) => {
    const started = Date.now()
    const child = spawn(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32' })
    const chunks = []
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (d) => chunks.push(d))
    child.on('error', (e) => chunks.push(Buffer.from(`${e.message}\n`)))
    child.on('close', (code) => {
      const out = Buffer.concat(chunks).toString().trimEnd()
      print(`${out ? `${out}\n` : ''}${code === 0 ? 'ok  ' : 'FAIL'} ${name} (${Math.round((Date.now() - started) / 1000)} s)`)
      done(code === 0)
    })
  })
}

/** Every job of a stage runs at the same time; the next stage starts only when all passed. Returns the names that failed. */
export async function runStages(stages, { cwd, print = console.log } = {}) {
  for (const jobs of stages) {
    const passed = await Promise.all(jobs.map((job) => runJob(job, { cwd, print })))
    const failed = jobs.filter((_, i) => !passed[i]).map((job) => job.name)
    if (failed.length) return failed
  }
  return []
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const failed = await runStages([JOBS, BUILDS], { cwd: fileURLToPath(new URL('..', import.meta.url)) })
  console.log(failed.length ? `verify:checks: FAILED: ${failed.join(', ')}` : 'verify:checks: ok')
  process.exitCode = failed.length ? 1 : 0
}
