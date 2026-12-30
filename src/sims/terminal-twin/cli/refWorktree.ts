/** Another commit checked out beside this one, for `tt:frame-bench` and `tt:window --before`: a temporary worktree with its dependencies. */
import { execFileSync, execSync } from 'node:child_process'
import { mkdtempSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { UsageError } from './looksPlan'

const git = (...args: string[]): string => execFileSync('git', args, { encoding: 'utf8' }).trim()

/** The commit of a ref: a commit, a branch or `pr/<number>`. */
export function resolveRef(ref: string): string {
  const pr = /^pr\/(\d+)$/.exec(ref)?.[1]
  if (!pr && !/^[\w][\w./-]*$/.test(ref)) throw new UsageError(`Not a ref: ${ref}`)
  try {
    if (pr) git('fetch', '-q', 'origin', `pull/${pr}/head`)
    return git('rev-parse', '--verify', '--quiet', pr ? 'FETCH_HEAD' : `${ref}^{commit}`)
  } catch {
    throw new UsageError(`No such commit: ${ref}`)
  }
}

/** An empty temporary folder for `addWorktree`. */
export const worktreeRoot = (): string => mkdtempSync(join(tmpdir(), 'tt-ref-'))

/** Checks `commit` out in `<root>/<name>`, installs its dependencies, runs `commands` there and returns the folder. */
export function addWorktree(commit: string, root: string, name: string, commands: readonly string[] = []): string {
  const dir = join(root, name).replaceAll('\\', '/')
  git('-c', 'core.longpaths=true', 'worktree', 'add', '-q', '--detach', dir, commit)
  for (const command of ['pnpm install --frozen-lockfile --prefer-offline', ...commands]) {
    try {
      execSync(command, { cwd: dir, encoding: 'utf8', stdio: 'pipe', maxBuffer: 1 << 26 })
    } catch (e) {
      const { stdout = '', stderr = '' } = e as { stdout?: string; stderr?: string }
      throw new Error(`${command} failed for ${commit}:\n${`${stdout}${stderr}`.slice(-2000)}`, { cause: e })
    }
  }
  return dir
}

/** Removes the worktrees of `names` and then their folder; says which one it had to leave. */
export function removeWorktrees(root: string, names: readonly string[]): void {
  for (const name of names) {
    const dir = join(root, name).replaceAll('\\', '/')
    try {
      execSync(`bash scripts/remove-worktree.sh "${dir}"`, { stdio: 'pipe' })
    } catch {
      console.error(`Left behind, remove it with scripts/remove-worktree.sh: ${dir}`)
    }
  }
  try {
    rmdirSync(root)
  } catch {
    // not empty: a worktree is still in it, named above
  }
}
