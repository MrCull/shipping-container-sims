/** The `tt:run --patch` argument. The patch itself is `../experiment/mergePatch.ts`, which experiments share, so a replicate's command line reproduces it exactly. */
import { existsSync, readFileSync } from 'node:fs'
import { isPlainObject } from '../experiment/mergePatch'

/** A `--patch` argument: inline JSON (starts with `{`) or a JSON file; throws with a readable message. */
export function readPatchArg(arg: string): Record<string, unknown> {
  const text = arg.trimStart().startsWith('{') ? arg : existsSync(arg) ? readFileSync(arg, 'utf8') : null
  if (text === null) throw new Error(`Bad --patch "${arg}" (a JSON object, or a JSON file that holds one)`)
  let patch: unknown
  try {
    patch = JSON.parse(text)
  } catch (err) {
    throw new Error(`Bad --patch "${arg}": ${(err as Error).message}`, { cause: err })
  }
  if (!isPlainObject(patch)) throw new Error(`Bad --patch "${arg}" (must be a JSON object)`)
  return patch
}
