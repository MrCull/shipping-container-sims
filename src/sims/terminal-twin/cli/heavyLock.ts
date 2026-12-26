/**
 * The machine-wide heavy lock of `scripts/bg.sh run --heavy` and `scripts/proof-runner.sh`, taken from Node: a flock on
 * `<git common dir>/bg-heavy.lock`, its holder named in `bg-heavy.holder`. Node has no flock call, so a `flock` child
 * locks a descriptor this process passes it: the lock belongs to the shared open file description and stays held
 * after the child exits, until `release()` closes the descriptor (or this process dies, which frees it too).
 * Without a `flock` binary (Git Bash on Windows) it takes bg.sh's fallback instead: the directory `bg-heavy.d`, made
 * atomically, holding the owner's native pid; a dead owner counts as free.
 */
import { execFileSync, spawn } from 'node:child_process'
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'

export interface HeavyLock {
  /** False when the lock was skipped (`BG_HEAVY_HELD=1`) or this is not a git checkout. */
  taken: boolean
  release(): void
}

export interface HeavyLockOptions {
  /** Lock path without extension (default `<git common dir>/bg-heavy`). */
  base?: string
  /** Holder line, as bg.sh writes `log <file>` and proof-runner `proof-runner <dir>`. */
  holder: string
  env?: NodeJS.ProcessEnv
  /** Called once when another job holds the lock and this one waits. */
  onWait?: (message: string) => void
}

export function heavyLockBase(): string | null {
  try {
    const dir = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    return dir ? `${dir}/bg-heavy` : null
  } catch {
    return null
  }
}

function flockChild(fd: number, nonBlocking: boolean): Promise<number | null> {
  return new Promise((resolve) => {
    const child = spawn('flock', [...(nonBlocking ? ['-n'] : []), '3'], { stdio: ['ignore', 'ignore', 'ignore', fd] })
    child.on('error', () => resolve(null))
    child.on('exit', (code) => resolve(code))
  })
}

function readTrimmed(path: string): string {
  try {
    return readFileSync(path, 'utf8').trim()
  } catch {
    return ''
  }
}

const waitMessage = (base: string) => `waiting for heavy lock held by ${readTrimmed(`${base}.holder`) || 'unknown'}`

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM' // running, but another user's
  }
}

/** The lock without `flock`, the same directory as the mkdir branch of `scripts/bg.sh`. */
async function acquireDirLock(base: string, options: HeavyLockOptions): Promise<HeavyLock> {
  const dir = `${base}.d`
  let said = false
  for (;;) {
    try {
      mkdirSync(dir)
      break
    } catch (error) {
      // EPERM: Windows, while the last holder's directory is still being deleted.
      if (!['EEXIST', 'EPERM'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
    }
    const owner = Number(readTrimmed(`${dir}/pid`))
    if (owner && !isAlive(owner)) {
      rmSync(dir, { recursive: true, force: true })
      continue
    }
    if (!said) options.onWait?.(waitMessage(base))
    said = true
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  writeFileSync(`${dir}/pid`, `${process.pid}\n`)
  writeFileSync(`${base}.holder`, `${options.holder}\n`)
  let held = true
  return {
    taken: true,
    release() {
      if (held) rmSync(dir, { recursive: true, force: true })
      held = false
    },
  }
}

const NOT_TAKEN: HeavyLock = { taken: false, release: () => {} }

export async function acquireHeavyLock(options: HeavyLockOptions): Promise<HeavyLock> {
  const env = options.env ?? process.env
  // Under scripts/bg.sh run --heavy the enclosing job already holds the lock: taking it again would wait forever.
  if (env.BG_HEAVY_HELD === '1') return NOT_TAKEN
  const base = options.base ?? heavyLockBase()
  if (!base) return NOT_TAKEN
  const fd = openSync(`${base}.lock`, 'a')
  const code = await flockChild(fd, true)
  if (code === null) {
    closeSync(fd)
    return acquireDirLock(base, options)
  }
  if (code !== 0) {
    options.onWait?.(waitMessage(base))
    await flockChild(fd, false)
  }
  writeFileSync(`${base}.holder`, `${options.holder}\n`)
  let open = true
  return {
    taken: true,
    release() {
      if (open) closeSync(fd)
      open = false
    },
  }
}
