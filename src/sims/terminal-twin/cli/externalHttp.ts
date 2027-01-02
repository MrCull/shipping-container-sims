/**
 * The HTTP side of `tt:external record` (#666): one POST per call to a service on this machine. No retry, no redirect, no
 * proxy, and a fresh connection each time, so a connection that the service closed meanwhile is never mistaken for a failure.
 */
import { request } from 'node:http'
import { DISPATCH_PATH } from '../external/contract'
import type { Clock, Transport } from '../external/recorder'

/** More than any valid answer needs; a service that streams without end is cut off. */
export const MAX_REPLY_BYTES = 64 * 1024

export const wallClock: Clock = {
  now: () => performance.now(),
  after(ms, fn) {
    const timer = setTimeout(fn, ms)
    return () => clearTimeout(timer)
  },
}

/** The address to post to. Throws for anything but plain HTTP to this machine. */
export function dispatchUrl(text: string): URL {
  let url: URL
  try {
    url = new URL(text)
  } catch {
    throw new Error(`Bad --url "${text}"`)
  }
  if (url.username || url.password) throw new Error('--url must not hold a user name or password')
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) throw new Error('--url must be http:// on this machine: 127.0.0.1, localhost or [::1]')
  if ((url.pathname !== '/' && url.pathname !== DISPATCH_PATH) || url.search || url.hash) throw new Error(`--url takes only the address and port; the path is always ${DISPATCH_PATH}`)
  url.pathname = DISPATCH_PATH
  return url
}

export function httpTransport(url: URL): Transport {
  return (envelope, on) => {
    const body = Buffer.from(JSON.stringify(envelope))
    const req = request(url, { method: 'POST', agent: false, headers: { 'content-type': 'application/json', accept: 'application/json', 'content-length': body.length } }, (res) => {
      const chunks: Buffer[] = []
      let size = 0
      res.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > MAX_REPLY_BYTES) {
          on.failure('body-too-large', `the answer is longer than ${MAX_REPLY_BYTES} bytes`)
          req.destroy()
        } else chunks.push(chunk)
      })
      res.on('end', () => {
        if (size <= MAX_REPLY_BYTES) on.reply({ status: res.statusCode ?? 0, contentType: res.headers['content-type'] ?? null, body: Buffer.concat(chunks).toString('utf8') })
      })
      res.on('error', () => on.failure('connection-failed', 'the connection broke during the answer'))
    })
    // the system's own text holds the address: only its code goes into the file
    req.on('error', (err: NodeJS.ErrnoException) => on.failure('connection-failed', err.code ?? 'no connection'))
    req.end(body)
    return () => req.destroy()
  }
}
