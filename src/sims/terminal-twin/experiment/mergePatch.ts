/** JSON Merge Patch (RFC 7396) on a scenario, shared by `tt:run --patch` and experiment configs' `patch`. */

export const isPlainObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

/** JSON Merge Patch (RFC 7396): objects merge key by key, `null` deletes, anything else replaces. */
export function mergePatch(target: unknown, patch: unknown): unknown {
  if (!isPlainObject(patch)) return patch
  const out: Record<string, unknown> = isPlainObject(target) ? { ...target } : {}
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete out[k]
    else out[k] = mergePatch(out[k], v)
  }
  return out
}

/** Quote one word for a POSIX shell (single quotes; a `'` becomes `'\''`). */
export const shellQuote = (word: string) => `'${word.replace(/'/g, `'\\''`)}'`
