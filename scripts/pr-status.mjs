/**
 * Where every open pull request stands, before you say what to merge or start work beside others:
 *
 *   node scripts/pr-status.mjs
 *
 * First main's own CI: do not merge onto a red main, except its fix. Per PR: ready to merge or what stops it (the rules of `merge-pr.mjs`, so a cancelled job never reads as a failure), how
 * far it is behind main, and its conflicts with main. Then each pair of PRs that conflict or change the same files.
 * Reads GitHub over REST (`gh api`) and tries the merges with `git merge-tree`: no branch or file changes. Exit 1 on an error.
 */
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { api, describeMain, mergeFacts, notGreen, pages, pullRequest, readMain, refusal, staleReason } from './merge-pr.mjs'

/** The files git names as conflicted in `git merge-tree --write-tree --name-only` output. */
export function conflictFiles(output) {
  const [, ...lines] = output.split(/\r?\n/)
  const end = lines.indexOf('')
  return end < 0 ? lines : lines.slice(0, end)
}

/** A long list cut to its first few names. */
export const some = (files, max = 4) => (files.length > max ? `${files.slice(0, max).join(', ')} and ${files.length - max} more` : files.join(', '))

/** The report. `prs`: `{ number, title, why, behind, conflicts, files }`; `pairs`: `{ a, b, conflicts }`. */
export function format(prs, pairs) {
  if (prs.length === 0) return 'No open pull requests.'
  const lines = prs.flatMap((p) => [
    `#${p.number} ${p.title}`,
    `  ${p.why ? `not ready: ${p.why}` : 'READY to merge'}`,
    `  ${p.behind ? `${p.behind} behind main` : 'up to date with main'}${p.conflicts.length ? `, conflicts: ${some(p.conflicts)}` : ''}`,
  ])
  for (const { a, b, conflicts } of pairs) {
    const shared = a.files.filter((f) => b.files.includes(f) && !conflicts.includes(f))
    if (conflicts.length) lines.push(`#${a.number} and #${b.number} CONFLICT: ${some(conflicts)}`)
    if (shared.length) lines.push(`#${a.number} and #${b.number} both change: ${some(shared)}`)
  }
  return lines.join('\n')
}

function git(args, ok = [0]) {
  const r = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 26 })
  if (r.error) throw r.error
  if (!ok.includes(r.status)) throw new Error(r.stderr.trim() || `git ${args[0]} failed`)
  return r.stdout
}

/** merge-tree exits 1 on a conflict. */
function conflictsOf(a, b) {
  const r = spawnSync('git', ['merge-tree', '--write-tree', '--name-only', a, b], { encoding: 'utf8', maxBuffer: 1 << 26 })
  if (r.status === 0) return []
  if (r.status !== 1) throw new Error(r.stderr?.trim() || 'git merge-tree failed')
  return conflictFiles(r.stdout)
}

const changed = (range) => git(['diff', '--name-only', range]).split('\n').filter(Boolean)

async function main() {
  console.log(describeMain(readMain()))
  const open = pages('pulls').map((p) => p.number)
  git(['fetch', '-q', 'origin', 'main', ...open.map((n) => `pull/${n}/head`)])
  const base = api('commits/main').sha
  const prs = await Promise.all(
    open.map(async (number) => {
      const pr = await pullRequest(number)
      const head = pr.head.sha
      const files = changed(`${base}...${head}`)
      const conflicts = conflictsOf(base, head)
      const checks = pages(`commits/${head}/check-runs`, (page) => page.check_runs)
      // GitHub only says "blocked" while a required check runs: name the check instead
      const red = notGreen(checks)
      const why = pr.draft ? 'it is a draft' : conflicts.length ? 'it conflicts with main' : red.length ? `not green: ${red.join(', ')}` : (refusal(pr, checks) ?? staleReason(files, changed(`${head}...${base}`), mergeFacts({ head, base, parted: git(['merge-base', base, head]).trim() })))
      return { number, title: pr.title, why, behind: Number(git(['rev-list', '--count', `${head}..${base}`])), conflicts, files, head }
    }),
  )
  const pairs = prs.flatMap((a, i) => prs.slice(i + 1).map((b) => ({ a, b, conflicts: conflictsOf(a.head, b.head) })))
  console.log(format(prs, pairs))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(`pr-status: ${e.message}`)
    process.exitCode = 1
  })
}
