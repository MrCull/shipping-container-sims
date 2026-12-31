/**
 * Saves a diff once for the reviewers of `/code-review`, in parts that each fit in one tool result, one area per part.
 * Without it every reviewer prints the whole diff again and gets it cut off (retro of 31 December 2026).
 *
 *   node scripts/review-diff.mjs <range> <empty folder>     e.g. origin/main...HEAD /tmp/review-613
 *
 * Writes `01-<area>.diff`, `02-...` and `index.md` (the parts, their files, the binary files), and prints the index.
 * Test: node --test scripts/test-review-diff.mjs
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** Most characters in a part. A shell result is cut at 30,000. */
export const MAX_PART = 28_000

/** The diff of each file: `{ path, text, binary }`. Pure. */
export function splitFiles(diff) {
  return diff
    .split(/(?<![^\n])(?=diff --git )/) // not ^ with m, which also matches after a bare carriage return
    .filter((t) => t.startsWith('diff --git '))
    .map((text) => ({
      // a deleted file has no new name; a rename without changes and a binary file have no ---/+++ lines
      path: text.match(/^\+\+\+ "?b\/(.+?)"?\t?$/m)?.[1] ?? text.match(/^--- "?a\/(.+?)"?\t?$/m)?.[1] ?? text.match(/^diff --git "?a\/.+ "?b\/(.+?)"?$/m)?.[1] ?? '?',
      text,
      binary: /^(Binary files .* differ|GIT binary patch)$/m.test(text),
    }))
}

/** The folder a file is reviewed with: the first folder inside a sim, else the first two folders. Pure. */
export function areaOf(path) {
  const folders = path.split('/').slice(0, -1)
  if (folders[0] === 'src' && folders[1] === 'sims') return folders.slice(2, 4).join('-') || 'sims'
  return folders.slice(0, 2).join('-').replace(/^\./, '') || 'root'
}

/** Cuts a text at line ends into pieces of at most `max` characters; a longer line is cut inside. Pure. */
export function cut(text, max) {
  const pieces = []
  let rest = text
  while (rest.length > max) {
    const end = rest.lastIndexOf('\n', max - 1) + 1 || max
    pieces.push(rest.slice(0, end))
    rest = rest.slice(end)
  }
  if (rest) pieces.push(rest)
  return pieces
}

/** The parts of a review: `{ area, files, text }`, each file whole where it fits. Pure. */
export function reviewParts(files, max = MAX_PART) {
  const areas = new Map()
  for (const f of files.filter((x) => !x.binary)) areas.set(areaOf(f.path), [...(areas.get(areaOf(f.path)) ?? []), f])
  const parts = []
  for (const [area, members] of areas) {
    let open = null
    for (const f of members) {
      const head = (i, n) => (n > 1 ? `# ${f.path}, piece ${i + 1} of ${n}\n` : '')
      const pieces = f.text.length > max ? cut(f.text, max - f.path.length - 40) : [f.text]
      pieces.forEach((piece, i) => {
        const text = head(i, pieces.length) + piece
        const name = pieces.length > 1 ? `${f.path} (${i + 1} of ${pieces.length})` : f.path
        if (open && open.text.length + text.length <= max) {
          open.text += text
          open.files.push(name)
        } else parts.push((open = { area, files: [name], text }))
      })
    }
  }
  return parts
}

/** `index.md`. Pure. */
export function indexOf(range, names, parts, binaries) {
  const lines = [`# Diff ${range}`, '', ...parts.flatMap((p, i) => [`- \`${names[i]}\` (${p.text.length} characters)`, ...p.files.map((f) => `  - ${f}`)])]
  if (binaries.length) lines.push('', 'Binary files, not in a part:', '', ...binaries.map((f) => `- ${f}`))
  return `${lines.join('\n')}\n`
}

function main([range, dir]) {
  if (!range || !dir) {
    console.error('Usage: node scripts/review-diff.mjs <range> <empty folder>')
    return 2
  }
  mkdirSync(dir, { recursive: true })
  if (readdirSync(dir).length) {
    console.error(`${dir} is not empty: parts of an older diff would be read as this one. Name another folder.`)
    return 2
  }
  const git = spawnSync('git', ['-c', 'core.quotePath=false', 'diff', '--no-color', '--no-ext-diff', '--no-relative', '--src-prefix=a/', '--dst-prefix=b/', range, '--'], { encoding: 'utf8', maxBuffer: 1 << 28 })
  if (git.status !== 0) {
    console.error(git.stderr || git.error?.message)
    return 2
  }
  const files = splitFiles(git.stdout)
  if (!files.length) {
    console.error(`${range}: nothing changed`)
    return 1
  }
  const parts = reviewParts(files)
  const names = parts.map((p, i) => `${String(i + 1).padStart(2, '0')}-${p.area}.diff`)
  parts.forEach((p, i) => writeFileSync(join(dir, names[i]), p.text))
  const index = indexOf(range, names, parts, files.filter((f) => f.binary).map((f) => f.path))
  writeFileSync(join(dir, 'index.md'), index)
  console.log(index)
  return 0
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = main(process.argv.slice(2))
