// Fail when any tracked text file contains the em dash (U+2014). Binary files are skipped.
// `findEmDashLines(text)` is the detection, shared with scripts/em-dash-bodies.mjs (issue and PR titles and bodies).
// Test: node --test scripts/test-em-dash-bodies.mjs
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const EM_DASH = String.fromCharCode(0x2014)

/** Every line of `text` holding the em dash, as `{ line, text }` with 1-based line numbers. */
export function findEmDashLines(text) {
  const found = []
  String(text ?? '').split(/\r?\n/).forEach((line, i) => {
    if (line.includes(EM_DASH)) found.push({ line: i + 1, text: line })
  })
  return found
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  // git grep lists the candidate files fast; findEmDashLines names the lines.
  const res = spawnSync('git', ['grep', '-I', '-l', '-F', '-e', EM_DASH], { encoding: 'utf8', maxBuffer: 1 << 28 })
  if (res.status === 0) {
    const out = res.stdout.split('\n').filter(Boolean).flatMap((file) =>
      findEmDashLines(readFileSync(file, 'utf8')).map((f) => `${file}:${f.line}:${f.text}`))
    console.error(`Em dash (U+2014) is not allowed in tracked text files. Use a comma, colon, full stop, brackets or "to":\n${out.join('\n')}`)
    process.exit(1)
  }
  if (res.status !== 1) {
    console.error(res.stderr || 'git grep failed')
    process.exit(res.status ?? 1)
  }
}
