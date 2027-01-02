/**
 * Checks a value against the part of JSON Schema that the contract files in `schema/` use (#666). The published schema is
 * the validator itself, so the two cannot drift apart. A keyword this does not know throws, so none is ever passed over.
 */
export interface Schema {
  type?: string | string[]
  const?: unknown
  enum?: unknown[]
  required?: string[]
  properties?: Record<string, Schema>
  additionalProperties?: boolean
  items?: Schema
  minLength?: number
  minimum?: number
  $ref?: string
  $defs?: Record<string, Schema>
  [annotation: string]: unknown
}

const KNOWN = new Set(['type', 'const', 'enum', 'required', 'properties', 'additionalProperties', 'items', 'minLength', 'minimum', '$ref', '$defs', '$schema', 'title', 'description'])

const typeOf = (v: unknown): string => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v)
const has = (o: object, key: string): boolean => Object.prototype.hasOwnProperty.call(o, key)

/** The first thing wrong with `value`, as `<path>: <problem>`, or null. The text names fields, never values. */
export function schemaProblem(root: Schema, value: unknown): string | null {
  const check = (schema: Schema, v: unknown, path: string): string | null => {
    const unknown = Object.keys(schema).find((k) => !KNOWN.has(k))
    if (unknown) throw new Error(`jsonSchema.ts does not know the keyword "${unknown}"`)
    if (schema.$ref) {
      const target = root.$defs?.[schema.$ref.replace('#/$defs/', '')]
      if (!target) throw new Error(`Unknown $ref ${schema.$ref}`)
      return check(target, v, path)
    }
    if (has(schema, 'const') && v !== schema.const) return `${path}: must be ${JSON.stringify(schema.const)}`
    if (schema.enum && !schema.enum.includes(v)) return `${path}: must be one of ${schema.enum.map((x) => JSON.stringify(x)).join(', ')}`
    if (schema.type) {
      const types = Array.isArray(schema.type) ? schema.type : [schema.type]
      const is = typeOf(v)
      const ok = types.some((t) => t === is || (t === 'integer' && Number.isSafeInteger(v)))
      if (!ok || (is === 'number' && !Number.isFinite(v))) return `${path}: must be ${types.join(' or ')}, is ${is}`
    }
    if (schema.minLength !== undefined && typeof v === 'string' && v.length < schema.minLength) return `${path}: must not be empty`
    if (schema.minimum !== undefined && typeof v === 'number' && v < schema.minimum) return `${path}: must be ${schema.minimum} or more`
    if (Array.isArray(v)) {
      if (!schema.items) return null
      for (const [i, item] of v.entries()) {
        const bad = check(schema.items, item, `${path}[${i}]`)
        if (bad) return bad
      }
      return null
    }
    if (typeof v !== 'object' || v === null) return null
    const missing = schema.required?.find((k) => !has(v, k))
    if (missing) return `${path}.${missing}: is missing`
    for (const [key, item] of Object.entries(v)) {
      const own = schema.properties && has(schema.properties, key) ? schema.properties[key] : null
      if (!own) {
        if (schema.additionalProperties === false) return `${path}: has a field the contract does not know`
        continue
      }
      const bad = check(own, item, `${path}.${key}`)
      if (bad) return bad
    }
    return null
  }
  return check(root, value, '$')
}
