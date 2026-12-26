/**
 * Squash-merge a pull request with a commit message that keeps the repo's trailer rule (AGENTS.md, "Commit trailers").
 * GitHub's own squash message adds `Co-authored-by` for every commit author who is not the merger, so a plain
 * `gh pr merge --squash` breaks the rule on main, where it cannot be mended.
 *
 *   node scripts/merge-pr.mjs <number> [--dry-run]
 *
 * Refuses unless the PR is open, not a draft and GitHub calls it CLEAN (mergeable, required checks passed), and merges
 * only the head commit it checked. Exit 0 merged (or dry run), 1 refused or failed, 2 usage.
 */
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

/** The squash message: the PR title with its number, then each commit's text (merges of main left out) without `Co-authored-by`, session links once at the end. */
export function squashMessage({ number, title, commits }) {
  const sessions = new Set()
  const own = commits.filter((c) => !/^Merge (remote-tracking )?branch /.test(c.messageHeadline))
  const parts = own.map(({ messageHeadline, messageBody }) => {
    const body = messageBody
      .split(/\r?\n/)
      .filter((line) => {
        if (/^claude-session:/i.test(line)) sessions.add(line.trim())
        return !/^(co-authored-by|claude-session):/i.test(line)
      })
      .join('\n')
      .trim()
    return own.length === 1 ? body : [`* ${messageHeadline}`, body].filter(Boolean).join('\n\n')
  })
  return { subject: `${title} (#${number})`, body: [...parts, [...sessions].join('\n')].filter(Boolean).join('\n\n') }
}

/** Why the PR must not be merged now, or null. */
export function refusal({ state, isDraft, mergeStateStatus }) {
  if (state !== 'OPEN') return `it is ${state.toLowerCase()}`
  if (isDraft) return 'it is a draft'
  if (mergeStateStatus !== 'CLEAN') return `GitHub says ${mergeStateStatus}, not CLEAN (checks running or failed, or a conflict)`
  return null
}

function gh(args, input) {
  const r = spawnSync('gh', args, { encoding: 'utf8', input, maxBuffer: 1 << 26 })
  if (r.error) throw r.error
  if (r.status !== 0) throw new Error(r.stderr.trim() || `gh ${args[0]} ${args[1]} failed`)
  return r.stdout
}

function main(argv) {
  const number = argv.find((a) => /^\d+$/.test(a))
  if (!number) {
    console.error('Usage: node scripts/merge-pr.mjs <number> [--dry-run]')
    return 2
  }
  const pr = JSON.parse(gh(['pr', 'view', number, '--json', 'number,title,state,isDraft,mergeStateStatus,headRefOid,commits']))
  const { subject, body } = squashMessage(pr)
  console.log(`${subject}\n\n${body}\n`)
  const why = refusal(pr)
  if (why) {
    console.error(`merge-pr: refused: #${number}: ${why}`)
    return 1
  }
  if (argv.includes('--dry-run')) return 0
  gh(['pr', 'merge', number, '--squash', '--match-head-commit', pr.headRefOid, '--subject', subject, '--body-file', '-'], body)
  const { mergeCommit } = JSON.parse(gh(['pr', 'view', number, '--json', 'mergeCommit']))
  const message = JSON.parse(gh(['api', `repos/{owner}/{repo}/commits/${mergeCommit.oid}`])).commit.message
  console.log(`Merged as ${mergeCommit.oid}.`)
  if (/^co-authored-by:/im.test(message)) console.warn('merge-pr: GitHub added a Co-authored-by trailer anyway; tell the owner.')
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (e) {
    console.error(`merge-pr: ${e.message}`)
    process.exitCode = 1
  }
}
