/**
 * Which files the Terminal Twin 3D scene is built from: everything `modules/sceneRenderer.ts` (builds the scene),
 * `modules/sceneDriver.ts` (poses it) and `terminals/looks.ts` (fetches the scenery, which the renderer is handed) import,
 * directly or through other files. `merge-pr.mjs` asks it whether a changed module can change what is drawn; the sound modules the driver also calls (`modules/sound*.ts`) and the terminals' texts (`terminals/<id>/texts.ts`) are left out. `composables/useTwinScene.ts` is no use as an entry point: it imports the store,
 * and the store imports the data module of every window.
 *
 * `import type` lines are passed over (they leave nothing at run time); any other import counts, also one in a comment
 * or an `import { type X }`. Test: node --test scripts/test-scene-graph.mjs
 */
import { spawnSync } from 'node:child_process'
import { posix } from 'node:path'

const SIM = 'src/sims/terminal-twin/'
const ENTRIES = ['modules/sceneRenderer.ts', 'modules/sceneDriver.ts', 'terminals/looks.ts'].map((f) => SIM + f)
/** Heard, not seen: a rarer gull call once sent two green PRs through CI again. */
const SOUND = /\/modules\/sound[A-Z]\w*\.ts$/
/** Names and descriptions, reached through the message catalogue. */
const TEXTS = /\/terminals\/[\w-]+\/texts\.ts$/
const IMPORT = /\b(?:import|export)\s+(type\s+)?(?:[^'"`;]*?\bfrom\s*)?['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]/g

/**
 * The paths reached from `entries`. `sources` maps a repo path to its text.
 * @param {Map<string, string>} sources
 */
export function sceneFiles(sources, entries = ENTRIES) {
  const missing = entries.filter((f) => !sources.has(f))
  if (missing.length) throw new Error(`scene-graph: no ${missing.join(', ')}: name the new entry point in scripts/scene-graph.mjs`)
  const seen = new Set(entries)
  for (const file of seen) {
    for (const [, typeOnly, from, lazy] of sources.get(file).matchAll(IMPORT)) {
      const path = from ?? lazy
      if (typeOnly || !/^(\.|@\/)/.test(path)) continue
      const at = path.startsWith('@/') ? `src/${path.slice(2)}` : posix.join(posix.dirname(file), path)
      const hit = [at, `${at}.ts`, `${at}/index.ts`].find((p) => sources.has(p))
      if (hit && !SOUND.test(hit) && !TEXTS.test(hit)) seen.add(hit) // a Set visits what is added while it is walked
    }
  }
  return seen
}

/** The text of every TypeScript file under src/ at a commit, read in two git calls. */
export function sourcesAt(ref) {
  const git = (args, input) => {
    const r = spawnSync('git', args, { input, maxBuffer: 1 << 28 })
    if (r.error) throw r.error
    if (r.status !== 0) throw new Error(r.stderr.toString().trim() || `git ${args[0]} failed`)
    return r.stdout
  }
  const paths = git(['ls-tree', '-r', '--name-only', '--full-tree', ref, 'src/']).toString().split('\n').filter((p) => p.endsWith('.ts'))
  const out = git(['cat-file', '--batch'], paths.map((p) => `${ref}:${p}\n`).join(''))
  const sources = new Map()
  let at = 0
  for (const path of paths) {
    // "<sha> blob <bytes>\n<content>\n" each
    const head = out.indexOf(10, at)
    const size = Number(out.toString('utf8', at, head).split(' ')[2])
    sources.set(path, out.toString('utf8', head + 1, head + 1 + size))
    at = head + size + 2
  }
  return sources
}
