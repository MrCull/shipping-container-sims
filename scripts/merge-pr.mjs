/**
 * Squash-merge a pull request with a commit message that keeps the repo's trailer rule (AGENTS.md, "Commit trailers").
 * GitHub's own squash message adds `Co-authored-by` for every commit author who is not the merger, so a plain
 * `gh pr merge --squash` breaks the rule on main, where it cannot be mended.
 *
 *   node scripts/merge-pr.mjs <number> [--dry-run] [--fixes-main] [--wait [minutes]]
 *
 * Refuses unless the PR is open, not a draft, free of conflicts and green: the lint/test and browser smoke jobs must have
 * passed, and nothing else may have failed but the Azure preview deploy. Also refuses a PR that was tested against an older
 * engine or an older drawing cost than main now has (`staleReason`), and any PR while `main` is red, except the one that mends
 * it (`--fixes-main`). Waits up to two minutes when all that is missing is a small job still at work, such as the title and
 * body check after an edit; never for a gate, unless asked to: `--wait` (8 minutes, or as many as given; a cloud session's
 * command ends at 10) goes on until every job is green or one has failed. Merges only the head commit it checked. Exit 0 merged (or dry run), 1 refused or failed, 2 usage.
 */
import { spawnSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { ENGINE, engineVersionOf } from './check-doc-engine-version.mjs'
import { sceneFiles, sourcesAt } from './scene-graph.mjs'
import { loadSelectionInputs, selectGroups } from './smoke-select.mjs'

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

/** A REST commit message in the shape `squashMessage` reads. */
export function splitMessage(message) {
  const [messageHeadline, ...rest] = message.split(/\r?\n/)
  return { messageHeadline, messageBody: rest.join('\n').trim() }
}

/** The jobs every merge needs green, whatever branch protection requires. */
export const GATES = ['Lint, build and test', 'Browser smoke tests (Terminal Twin)']
/** Jobs that may fail or still run: the Azure preview, which no merge waits for. */
export const OPTIONAL = ['Build and Deploy Job']

/**
 * Why the PR must not be merged now, or null. `pr` is REST's pull request, `checks` the check runs of its head commit.
 * A name can appear once per run: the newest counts. A cancelled job is passed over (a newer run replaced it), except a gate.
 */
export function refusal(pr, checks) {
  if (pr.state !== 'open') return `it is ${pr.merged ? 'merged' : pr.state}`
  if (pr.draft) return 'it is a draft'
  // `unstable` is mergeable with a check that is not green; the checks below say whether that one matters.
  if (!['clean', 'unstable', 'has_hooks'].includes(pr.mergeable_state)) {
    const missing = pr.mergeable_state === 'blocked' ? notGreen(checks) : []
    if (missing.length) return `not green: ${missing.join(', ')}${worthWaiting(checks) ? '; none has failed: run this again with --wait' : ''}`
    return `GitHub says ${pr.mergeable_state} (dirty: a conflict, blocked: a required check or review is missing)`
  }
  const red = notGreen(checks)
  return red.length ? `not green: ${red.join(', ')}` : null
}

/** The newest run of each job, by name. */
function newestRuns(checks) {
  const newest = new Map()
  for (const c of checks) if (!newest.has(c.name) || c.id > newest.get(c.name).id) newest.set(c.name, c)
  return newest
}

/** Whether both gates passed and nothing failed, but another job is still queued or running: worth a short wait. */
export function onlySmallJobsRunning(checks) {
  const newest = newestRuns(checks)
  const others = [...newest.values()].filter((c) => !GATES.includes(c.name) && !OPTIONAL.includes(c.name))
  const running = others.filter((c) => c.status !== 'completed')
  return running.length > 0 && notGreen(checks.filter((c) => !running.includes(newest.get(c.name)))).length === 0
}

/**
 * The jobs that stop a merge: name, how each stands, and whether it has failed. One that has not can still turn green:
 * it runs, it has yet to start, or it is a gate of an earlier run whose jobs are running again (GitHub adds the new
 * gate only once those have ended).
 */
function unsettled(checks) {
  const newest = newestRuns(checks)
  const names = [...new Set([...GATES, ...newest.keys()])].filter((name) => !OPTIONAL.includes(name))
  const lastStarted = Math.max(0, ...names.filter((name) => !GATES.includes(name) && newest.get(name).status !== 'completed').map((name) => newest.get(name).id))
  return names.flatMap((name) => {
    const gate = GATES.includes(name)
    const { id, conclusion, status = 'no run' } = newest.get(name) ?? {}
    if ((gate ? ['success'] : ['success', 'skipped', 'neutral', 'cancelled']).includes(conclusion)) return []
    const failed = Boolean(conclusion) && !(gate && (conclusion === 'cancelled' || lastStarted > id))
    return [{ name, stands: conclusion ?? status, failed }]
  })
}

/** Whether some job is missing or still at work and none has failed, so that waiting can make the PR green. */
export function worthWaiting(checks) {
  const jobs = unsettled(checks)
  return jobs.length > 0 && !jobs.some((j) => j.failed)
}

/** The jobs that stop a merge, each as "name (conclusion)". */
export const notGreen = (checks) => unsettled(checks).map((j) => `${j.name} (${j.stands})`)

/**
 * Why a green PR must be synced with main first, or null. Two cases, each of which its own green checks cannot see:
 * - main has a newer engine (`newerEngine`: ENGINE_VERSION moved, or main changed a golden file) and the PR changes that
 *   sim, so its checks ran against the old one: main went red twice that way (#474, #485).
 * - both changed what is drawn at the same terminal: each fits the triangle budget alone, together they may not.
 * `prFiles` and `mainFiles` hold the paths changed since the PR and main parted; `scene` the files the 3D scene is built
 * from (`scripts/scene-graph.mjs`), on either side. `mergeFacts` reads the last two from git.
 * @param {string[]} prFiles
 * @param {string[]} mainFiles
 * @param {{ newerEngine: boolean, scene: Set<string> }} facts
 */
export function staleReason(prFiles, mainFiles, { newerEngine, scene }) {
  const engineMoved = newerEngine || mainFiles.some((f) => f.startsWith(TWIN) && f.endsWith('.golden.json'))
  const why =
    engineMoved && prFiles.some((f) => f.startsWith(TWIN))
      ? 'main has a newer terminal-twin engine than this PR was tested with'
      : drawnTogether(drawnFiles(prFiles, scene), drawnFiles(mainFiles, scene))
        ? 'main has changed what is drawn since this PR was tested, and so does this PR (one triangle budget for both)'
        : null
  return why && `${why}: run scripts/sync-main.sh on its branch, push, and wait for CI`
}

/** The one sim with an engine version, goldens and a render budget. */
const TWIN = 'src/sims/terminal-twin/'
const selection = loadSelectionInputs(fileURLToPath(new URL('..', import.meta.url)))

/**
 * The paths among these that can change what is drawn. Narrower than what CI tests: of the paths that select the render budget
 * test (group `weight` in scripts/smoke-map.txt), a file in modules/ or terminals/ counts only when the scene uses it, and the engine not at all
 * (one that behaves differently has a new ENGINE_VERSION).
 */
function drawnFiles(files, scene) {
  const asksScene = (f) => ['modules/', 'terminals/'].some((dir) => f.startsWith(TWIN + dir))
  return files
    .filter((f) => !f.startsWith(`${TWIN}engine/`) && (!asksScene(f) || scene.has(f)))
    .filter((f) => selectGroups({ labels: [], files: [f], ...selection }).groups.some((g) => g.group === 'weight'))
}

/** The terminal whose folder holds a path, or undefined for a file that every terminal shares. */
const terminalOf = (f) => /\/terminal-twin\/terminals\/([^/]+)\//.exec(f)?.[1]

/** Whether one scene can hold a file of each list: any two, except files of two different terminals (#612 waited for a new CI run over #613). */
function drawnTogether(a, b) {
  const others = b.map(terminalOf)
  return a.map(terminalOf).some((x) => others.some((y) => !x || !y || x === y))
}

/** What `staleReason` needs besides the changed paths, for commits this clone has: the PR's head, its base branch's tip and where they parted. */
export function mergeFacts({ head, base, parted }) {
  const version = (ref) => engineVersionOf(git(['show', `${ref}:${ENGINE}`]))
  return { newerEngine: version(parted) !== version(base), scene: new Set([...sceneFiles(sourcesAt(head)), ...sceneFiles(sourcesAt(base))]) }
}

function git(args) {
  const r = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 26 })
  if (r.error) throw r.error
  if (r.status !== 0) throw new Error(r.stderr.trim() || `git ${args[0]} failed`)
  return r.stdout
}

/**
 * What the CI runs of main say: the last one that finished, and whether a newer one is still going. `runs` are REST's
 * workflow runs of pushes to main; a cancelled run says nothing.
 */
export function mainState(runs) {
  const newest = [...runs].sort((a, b) => b.id - a.id).filter((r) => r.conclusion !== 'cancelled')
  const last = newest.find((r) => r.status === 'completed')
  return { red: Boolean(last) && last.conclusion !== 'success', last, running: newest[0] !== last && newest.length > 0 }
}

/** The `NEAR TIMEOUT` lines (`slow-unit-tests.mjs`) among the annotations of a CI run: tests that passed, but fail on a slower machine. */
export function nearTimeouts(annotations) {
  return [...new Set(annotations.map((a) => a.message).filter((m) => m?.startsWith('NEAR TIMEOUT: ')))]
}

/** The same for the unit test jobs among these check runs. They warn and never stop a merge, nor does failing to read them. */
function readNearTimeouts(checks) {
  try {
    const jobs = [...newestRuns(checks).values()].filter((c) => c.name.startsWith('Unit tests') && c.output?.annotations_count > 0)
    return nearTimeouts(jobs.flatMap((c) => api(`check-runs/${c.id}/annotations?per_page=100`)))
  } catch (e) {
    console.warn(`merge-pr: NEAR TIMEOUT lines not read: ${e.message}`)
    return []
  }
}

/** One line on main's CI. */
export function describeMain({ red, last, running }) {
  if (!last) return 'main: no finished CI run'
  const newer = running ? ' (a newer run is still going)' : ''
  return `main: ${red ? 'RED' : 'green'} at ${last.head_sha.slice(0, 7)}${red ? `, ${last.html_url}` : ''}${newer}`
}

export const readMain = () => mainState(api('actions/workflows/pr-checks.yml/runs?branch=main&event=push&per_page=20').workflow_runs)

/** REST through `gh api`: `gh pr` uses GraphQL, which cloud sessions refuse. gh fills in {owner} and {repo}. */
export function api(path, { method = 'GET', body } = {}) {
  const args = ['api', '-X', method, `repos/{owner}/{repo}/${path}`, ...(body ? ['--input', '-'] : [])]
  const r = spawnSync('gh', args, { encoding: 'utf8', input: body && JSON.stringify(body), maxBuffer: 1 << 26 })
  if (r.error) throw r.error
  if (r.status !== 0) throw new Error(r.stderr.trim() || `gh api ${path} failed`)
  return JSON.parse(r.stdout)
}

/** Every page of a list; `pick` takes the array out of a page. */
export function pages(path, pick = (page) => page) {
  const out = []
  for (let page = 1; ; page++) {
    const items = pick(api(`${path}?per_page=100&page=${page}`))
    out.push(...items)
    if (items.length < 100) return out
  }
}

/** The PR, asked again while GitHub is still working out whether it merges (`unknown`). */
export async function pullRequest(number) {
  for (let left = 5; ; left--) {
    const pr = api(`pulls/${number}`)
    if (pr.state !== 'open' || pr.mergeable_state !== 'unknown' || left === 0) return pr
    await sleep(3000)
  }
}

/**
 * The PR's own commits. `pulls/<n>/commits` and `pr.base.sha` can lag behind a sync with main, and then count the PRs that
 * came in with it as this one's (#506 listed #502), so compare with the base branch as it is now.
 */
export function ownCommits(pr, list = pages) {
  return list(`compare/${pr.base.ref}...${pr.head.sha}`, (page) => page.commits).map(({ commit }) => splitMessage(commit.message))
}

/** `staleReason` for a PR, its commits fetched first: a cloud session's clone is shallow. */
function staleNow(pr) {
  const compare = (range) => api(`compare/${range}`)
  const own = compare(`${pr.base.ref}...${pr.head.sha}`)
  const main = compare(`${pr.head.sha}...${pr.base.ref}`)
  const commits = { head: pr.head.sha, base: own.base_commit.sha, parted: own.merge_base_commit.sha }
  git(['fetch', '-q', '--no-tags', 'origin', `pull/${pr.number}/head`, commits.base, commits.parted])
  const names = (c) => (c.files ?? []).map((f) => f.filename)
  return staleReason(names(own), names(main), mergeFacts(commits))
}

/**
 * The PR and the check runs of its head, read again every 10 s: for two minutes while only a small job is still at work, or
 * with `minutes` for that long while any job is. GitHub may call a PR blocked for a moment after its last job passed, so
 * then `minutes` allows six more looks.
 */
async function settled(number, minutes) {
  const deadline = Date.now() + (minutes ?? 2) * 60_000
  let looks = minutes ? 6 : 0
  let said = ''
  for (;;) {
    const pr = await pullRequest(number)
    const checks = pages(`commits/${pr.head.sha}/check-runs`, (page) => page.check_runs)
    const late = pr.mergeable_state === 'blocked' && notGreen(checks).length === 0 && looks-- > 0
    const wait = minutes ? pr.mergeable_state !== 'dirty' && (late || worthWaiting(checks)) : onlySmallJobsRunning(checks)
    if (pr.state !== 'open' || !wait || Date.now() >= deadline) return { pr, checks }
    const line = `Waiting for ${late ? 'GitHub to see that every job passed' : notGreen(checks).join(', ')}`
    if (line !== said) console.log((said = line))
    await sleep(10_000)
  }
}

const USAGE = 'Usage: node scripts/merge-pr.mjs <number> [--dry-run] [--fixes-main] [--wait [minutes]]'

/** The PR's number and how long `--wait` may take (minutes; undefined without it), or null for anything else than `USAGE`. */
export function readArgs([number, ...options]) {
  const at = options.indexOf('--wait')
  const given = at >= 0 && /^\d+$/.test(options[at + 1] ?? '')
  const flags = options.filter((_, i) => !(given && i === at + 1))
  if (!/^\d+$/.test(number ?? '') || !flags.every((f) => ['--dry-run', '--fixes-main', '--wait'].includes(f))) return null
  return { number, minutes: at < 0 ? undefined : given ? Number(options[at + 1]) : 8 }
}

async function main(argv) {
  const args = readArgs(argv)
  if (!args) {
    console.error(USAGE)
    return 2
  }
  const { number, minutes } = args
  const { pr, checks } = await settled(number, minutes)
  const { subject, body } = squashMessage({ number: pr.number, title: pr.title, commits: ownCommits(pr) })
  console.log(`${subject}\n\n${body}\n`)
  const main = readMain()
  console.log(describeMain(main))
  const why = refusal(pr, checks) ?? staleNow(pr) ?? (main.red && !argv.includes('--fixes-main') ? 'main is red: mend it first, or pass --fixes-main when this PR does' : null)
  if (why) {
    console.error(`merge-pr: refused: #${number}: ${why}`)
    return 1
  }
  const slow = readNearTimeouts(checks)
  if (slow.length) slow.push('These tests fail next on a slower machine: make them cheaper, or file an issue (docs/agents/tooling.md, NEAR TIMEOUT).')
  if (argv.includes('--dry-run')) {
    if (slow.length) console.warn(slow.join('\n'))
    return 0
  }
  const merged = api(`pulls/${number}/merge`, {
    method: 'PUT',
    body: { merge_method: 'squash', sha: pr.head.sha, commit_title: subject, commit_message: body },
  })
  console.log(`Merged as ${merged.sha}.`)
  const { message } = api(`commits/${merged.sha}`).commit
  if (/^co-authored-by:/im.test(message)) console.warn('merge-pr: GitHub added a Co-authored-by trailer anyway; tell the owner.')
  if (slow.length) console.warn(slow.join('\n'))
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
