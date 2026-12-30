/**
 * `tt:window --hold`: a process that keeps the dev server, the browser and the loaded pages, so that only the first picture
 * of a scenario and time waits for the run. The first `--hold` command starts it; later ones, from any shell, hand it their
 * command line. It ends on `--release`, or by itself after 20 idle minutes.
 */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { launch, startVite } from './browser'
import { loadPage, OUT_DIR, photograph, stillLoaded, type TwinPage } from './windowPages'
import { planWindow } from './windowPlan'

const STATE = join(OUT_DIR, '.held.json')
const IDLE_MS = 20 * 60_000
const SIM_DIR = join('src', 'sims', 'terminal-twin')

interface Held {
  port: number
  token: string
}

export interface Taken {
  files: string[]
  errors: string[]
}

/**
 * A stamp of the code that made the run: any `.ts` of the sim but its tests, command line and texts. When it changes, the
 * held pages are loaded again. Components, styles and texts are left out: Vite swaps those in the open page or reloads it,
 * and `stillLoaded` sees a reload.
 */
function codeStamp(dir = SIM_DIR): string {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((f) => f.isFile() && f.name.endsWith('.ts'))
    .map((f) => join(f.parentPath, f.name))
    .filter((f) => !/[\\/]terminal-twin[\\/](tests|cli|i18n)[\\/]/.test(f))
    .map((f) => `${f}:${statSync(f).mtimeMs}`)
    .sort()
    .join('\n')
}

/** The holder itself. */
export async function hold(): Promise<void> {
  mkdirSync(OUT_DIR, { recursive: true })
  const vite = await startVite()
  const browser = await launch(true)
  const token = randomUUID()
  const pages = new Map<string, TwinPage>()
  let stamp = codeStamp()
  let idle: NodeJS.Timeout

  async function end(started = true): Promise<void> {
    if (started) rmSync(STATE, { force: true })
    await browser.close()
    await vite.stop()
    process.exit(0)
  }

  async function take(argv: string[]): Promise<Taken> {
    const shot = planWindow(argv)
    const now = codeStamp()
    if (now !== stamp) {
      for (const { page } of pages.values()) await page.close()
      pages.clear()
      stamp = now
    }
    const inUse = new Set<string>()
    const taken = await Promise.all(
      shot.sizes.map(async (size) => {
        // the HUD lays itself out for the width only, so a page serves any height
        let key = JSON.stringify([shot.scenario, shot.time, size.viewport.width, shot.scale])
        while (inUse.has(key)) key += '+'
        inUse.add(key)
        let held = pages.get(key)
        // an edit saved just before this command: give Vite time to reach the page
        if (held) await held.page.waitForTimeout(700)
        if (held && !(await stillLoaded(held))) {
          await held.page.close()
          held = undefined
        }
        held ??= await loadPage(browser, vite.base, shot, size)
        pages.set(key, held)
        const files = await photograph(held, shot, size)
        return { files, errors: held.errors.splice(0) }
      }),
    )
    return { files: taken.flatMap((t) => t.files), errors: taken.flatMap((t) => t.errors) }
  }

  // one command at a time: two would open their windows in the same page
  let queue: Promise<unknown> = Promise.resolve()
  const server = createServer((req, res) => {
    if (req.headers.authorization !== token) return void res.writeHead(403).end()
    clearTimeout(idle)
    let body = ''
    req.on('data', (chunk) => (body += String(chunk)))
    req.on('end', () => {
      if (req.url === '/release') return void res.end('{}', () => void end())
      queue = queue.then(async () => {
        try {
          res.end(JSON.stringify(await take(JSON.parse(body) as string[])))
        } catch (e) {
          res.writeHead(500).end(String((e as Error).message))
        }
        clearTimeout(idle)
        idle = setTimeout(() => void end(), IDLE_MS)
      })
    })
  })
  server.requestTimeout = 0
  server.listen(0, '127.0.0.1', () => {
    try {
      writeFileSync(STATE, JSON.stringify({ port: (server.address() as AddressInfo).port, token } satisfies Held), { mode: 0o600, flag: 'wx' })
    } catch {
      return void end(false) // two first commands at once: the other one's holder serves both
    }
    idle = setTimeout(() => void end(), IDLE_MS)
  })
}

async function ask(path: string, body: unknown): Promise<Response | null> {
  if (!existsSync(STATE)) return null
  const { port, token } = JSON.parse(readFileSync(STATE, 'utf8')) as Held
  try {
    return await fetch(`http://127.0.0.1:${port}${path}`, { method: 'POST', headers: { authorization: token }, body: JSON.stringify(body) })
  } catch (e) {
    if ((e as { cause?: { code?: string } }).cause?.code !== 'ECONNREFUSED') throw e
    rmSync(STATE, { force: true }) // its process is gone
    return null
  }
}

/** Has the holder take the pictures of this command line, starting it first when there is none. */
export async function takeHeld(argv: string[]): Promise<Taken> {
  let answer = await ask('/take', argv)
  if (!answer) {
    mkdirSync(OUT_DIR, { recursive: true })
    const child = spawn(process.execPath, [...process.execArgv, process.argv[1]!, '--serve'], { detached: true, stdio: 'ignore' })
    child.unref()
    for (const deadline = Date.now() + 90_000; !existsSync(STATE) && Date.now() < deadline; ) await new Promise((r) => setTimeout(r, 250))
    answer = await ask('/take', argv)
  }
  if (!answer) throw new Error('The page holder did not start')
  if (!answer.ok) throw new Error(await answer.text())
  return (await answer.json()) as Taken
}

/** Ends the holder. False when there was none. */
export const release = async (): Promise<boolean> => (await ask('/release', null)) !== null
