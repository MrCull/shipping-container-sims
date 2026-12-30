/**
 * `pnpm run tt:window <label> --open <testid>`: loads a scenario, runs it to a time, opens a window (panel, dialog) and
 * photographs the page, once per theme and size. Output: `.screenshots/windows/<label>.png` (git-ignored), or
 * `<label>-<theme>-<w>x<h>.png` each when there are several. For the 3D scene alone: `tt:looks`.
 *
 *   pnpm run tt:window bookings --open tt-gatehouse-button
 *   pnpm run tt:window slots --open tt-gatehouse-button,tt-gate-view-slots
 *                         `data-testid`s clicked in this order: the button that opens the window, then tabs in it
 *   pnpm run tt:window bays --select V001 --open tt-open-bay-viewer --theme light,dark --size 1440x900,390x844
 *                         a window opened from the inspector of a machine, ship or box; four pictures
 *   pnpm run tt:window crane --select STS107 --open tt-open-info --time 28800 --hold
 *                         keeps the page: the next picture of that scenario, time and width takes seconds, not the run again
 *   pnpm run tt:window crane --select STS107 --open tt-open-info --before origin/main
 *                         `crane.png` of the working tree and `crane-before.png` of that commit
 *   --select <id>         entity to select before the clicks
 *   --open <steps>        `<testid>` is clicked, `<testid>=<option>` picks an option in a list
 *   --hover <testid>      puts the pointer there, for a tooltip
 *   --crop <testid>       photographs only that part, such as the window without the scene round it
 *   --scenario <name>     preset or test fixture (default "TTI Algeciras, peak day")
 *   --time <seconds>      sim time to run to (default 10800)
 *   --size <w>x<h>[,...]  viewport (default 1440x900); a tall one shows more of a window that scrolls
 *   --theme light|dark    default light; `light,dark` for both
 *   --scale <n>           pixels per CSS pixel: 1 (default) for your own checks, 2 for a picture a person will see
 *   --hold                see above. Edits always show in the next picture: a style, or a component that Vite can swap in the
 *                         open page, at once; anything else after a new run. A choice made in a window (a tab, a colour)
 *                         stays made, so give every step each time. `pnpm run tt:window --release` ends it; it ends by itself after 20 idle minutes
 *   --before <ref>        a commit, a branch or `pr/<number>`, from its own temporary worktree
 *   --base <url>          a running DEV server (it needs `window.__tt`), else one is started
 *
 * Software WebGL, one drawn frame a picture, British English with metric units. Exit 1 on a page error or a step that cannot
 * be done, 2 on a usage error.
 */
import type { Browser } from '@playwright/test'
import { launch, startVite } from './browser'
import { UsageError } from './looksPlan'
import { addWorktree, removeWorktrees, resolveRef, worktreeRoot } from './refWorktree'
import { hold, release, takeHeld, type Taken } from './windowHold'
import { loadPage, photograph } from './windowPages'
import { beforeShot, planWindow, type WindowShot } from './windowPlan'

const USAGE =
  'Usage: pnpm run tt:window <label> [--select id] [--open <testid>[=option][,...]] [--hover testid] [--crop testid] [--scenario name] [--time seconds] [--size WxH[,WxH...]] [--theme light|dark|light,dark] [--scale n] [--hold | --base url] [--before ref]\n       pnpm run tt:window --release'

/** Every picture of `shot` from one dev server, a page per size. */
async function take(shot: WindowShot, base: string | undefined, cwd?: string): Promise<Taken> {
  const server = base ? { base, stop: async () => {} } : await startVite('dev', cwd)
  let browser: Browser | null = null
  try {
    const running = (browser = await launch(true))
    const taken = await Promise.all(
      shot.sizes.map(async (size) => {
        const loaded = await loadPage(running, server.base, shot, size)
        return { files: await photograph(loaded, shot, size), errors: loaded.errors }
      }),
    )
    return { files: taken.flatMap((t) => t.files), errors: taken.flatMap((t) => t.errors) }
  } finally {
    await browser?.close()
    await server.stop()
  }
}

/** The same pictures of another commit. */
async function takeBefore(shot: WindowShot, ref: string): Promise<Taken> {
  const commit = resolveRef(ref)
  const root = worktreeRoot()
  try {
    return await take(beforeShot(shot), undefined, addWorktree(commit, root, 'before'))
  } finally {
    removeWorktrees(root, ['before'])
  }
}

async function main(argv: string[]): Promise<number> {
  if (argv.length === 1 && argv[0] === '--serve') {
    await hold()
    return 0
  }
  if (argv.length === 1 && argv[0] === '--release') {
    console.log((await release()) ? 'Released.' : 'Nothing was held.')
    return 0
  }
  const shot = planWindow(argv)
  const runs = await Promise.allSettled([shot.hold ? takeHeld(argv) : take(shot, shot.base), ...(shot.before ? [takeBefore(shot, shot.before)] : [])])
  let failed = false
  for (const run of runs) {
    if (run.status === 'rejected') throw run.reason
    for (const file of run.value.files) console.log(file)
    for (const e of run.value.errors) console.error(`page error: ${e}`)
    failed ||= run.value.errors.length > 0
  }
  return failed ? 1 : 0
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code
  },
  (err: unknown) => {
    const usage = err instanceof UsageError || String((err as { code?: unknown }).code).startsWith('ERR_PARSE_ARGS')
    console.error(usage ? `${(err as Error).message}\n${USAGE}` : err)
    process.exitCode = usage ? 2 : 1
  },
)
