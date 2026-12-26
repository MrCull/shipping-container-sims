/**
 * Squash-merge a pull request with a commit message that keeps the repo's trailer rule (AGENTS.md, "Commit trailers").
 * GitHub's own squash message adds `Co-authored-by` for every commit author who is not the merger, so a plain
 * `gh pr merge --squash` breaks the rule on main, where it cannot be mended.
 *
 *   node scripts/merge-pr.mjs <number> [--dry-run]
 *
 * Refuses unless the PR is open, not a draft and GitHub calls it CLEAN (mergeable, required checks passed), and merges
 * only the head commit it checked. REST only (`gh api`): Claude cloud sessions refuse GraphQL, so `gh pr` fails there. Exit 0 merged (or dry run), 1 refused or failed, 2 usage.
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

/** A REST pull request and its commits in the shape `squashMessage` and `refusal` read. */
export function fromRest(pr, commits) {
  return {
    number: pr.number,
    title: pr.title,
    state: pr.merged ? 'MERGED' : pr.state.toUpperCase(),
    isDraft: pr.draft,
    mergeStateStatus: pr.mergeable_state.toUpperCase(),
    headRefOid: pr.head.sha,
    commits: commits.map(({ commit: { message } }) => {
      const [messageHeadline, ...rest] = message.split(/\r?\n/)
      return { messageHeadline, messageBody: rest.join('\n').trim() }
    }),
  }
}

function gh(args, input) {
  const r = spawnSync('gh', args, { encoding: 'utf8', input, maxBuffer: 1 << 26 })
  if (r.error) throw r.error
  if (r.status !== 0) throw new Error(r.stderr.trim() || `gh ${args[0]} ${args[1]} failed`)
  return r.stdout
}

const api = (path, args = [], input) => JSON.parse(gh(['api', `repos/{owner}/{repo}/${path}`, ...args], input))

/** The PR, asked again while GitHub is still working out whether it can be merged (`unknown`). */
async function readPr(number) {
  let pr = api(`pulls/${number}`)
  for (let i = 0; i < 5 && pr.state === 'open' && pr.mergeable_state === 'unknown'; i++) {
    await new Promise((r) => setTimeout(r, 2000))
    pr = api(`pulls/${number}`)
  }
  const commits = []
  for (let page = 1; commits.length < pr.commits; page++) {
    const more = api(`pulls/${number}/commits?per_page=100&page=${page}`)
    if (more.length === 0) throw new Error(`GitHub lists only ${commits.length} of ${pr.commits} commits`)
    commits.push(...more)
  }
  return fromRest(pr, commits)
}

async function main(argv) {
  const number = argv.find((a) => /^\d+$/.test(a))
  if (!number) {
    console.error('Usage: node scripts/merge-pr.mjs <number> [--dry-run]')
    return 2
  }
  const pr = await readPr(number)
  const { subject, body } = squashMessage(pr)
  console.log(`${subject}\n\n${body}\n`)
  const why = refusal(pr)
  if (why) {
    console.error(`merge-pr: refused: #${number}: ${why}`)
    return 1
  }
  if (argv.includes('--dry-run')) return 0
  const merge = { merge_method: 'squash', sha: pr.headRefOid, commit_title: subject, commit_message: body }
  const { sha } = api(`pulls/${number}/merge`, ['-X', 'PUT', '--input', '-'], JSON.stringify(merge))
  console.log(`Merged as ${sha}.`)
  const { message } = api(`commits/${sha}`).commit
  if (/^co-authored-by:/im.test(message)) console.warn('merge-pr: GitHub added a Co-authored-by trailer anyway; tell the owner.')
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = await main(process.argv.slice(2))
  } catch (e) {
    console.error(`merge-pr: ${e.message}`)
    process.exitCode = 1
  }
}
