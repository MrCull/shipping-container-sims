/**
 * Streaming 53-bit string hash (cyrb53-style) for the event-log hash. The
 * running state is two uint32s stored in SimState, so the hash survives
 * snapshot/restore and is identical in Node and browsers.
 */

export type HashState = [number, number]

export const HASH_SEED: HashState = [0xdeadbeef, 0x41c6ce57]

const encoder = new TextEncoder()
let bytes = new Uint8Array(1 << 16)

/**
 * Takes in the text's character codes. A text of plain ASCII (every event so far) is read from a byte buffer: V8 reads a
 * string that was sliced or added together two to three times slower, character by character (#618).
 */
export function hashUpdate(state: HashState, text: string): HashState {
  const n = text.length
  if (n > bytes.length) bytes = new Uint8Array(n * 2)
  // `| 0`: whole numbers from the first round on, or V8 may run the loop on floats at half the speed
  let h1 = state[0] | 0
  let h2 = state[1] | 0
  const { read, written } = encoder.encodeInto(text, bytes)
  // one byte per character, all of them: only then is each byte the character's code
  if (read === n && written === n) {
    const buf = bytes
    for (let i = 0; i < n; i++) {
      const ch = buf[i]
      h1 = Math.imul(h1 ^ ch, 2654435761)
      h2 = Math.imul(h2 ^ ch, 1597334677)
    }
  } else {
    // the same loop over character codes: keep the two in step
    for (let i = 0; i < n; i++) {
      const ch = text.charCodeAt(i)
      h1 = Math.imul(h1 ^ ch, 2654435761)
      h2 = Math.imul(h2 ^ ch, 1597334677)
    }
  }
  return [h1 >>> 0, h2 >>> 0]
}

export function hashDigest(state: HashState): string {
  let [h1, h2] = state
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507)
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507)
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  const value = 4294967296 * (2097151 & h2) + (h1 >>> 0)
  return value.toString(16).padStart(14, '0')
}
