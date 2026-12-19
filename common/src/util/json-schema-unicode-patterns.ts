/**
 * A `pattern` with a Unicode property escape (`\p{…}`, `\P{…}`) is valid
 * ECMAScript but not Python or RE2, and providers that validate tool schemas
 * refuse the whole request over it. Dropping it only loosens the schema the
 * model sees: the tool's owner still checks the arguments when the call lands.
 *
 * Used by the SDK's BYOK requests, which go straight to the user's provider.
 */
const UNICODE_PROPERTY_ESCAPE = /\\[pP]\{/

/** Keywords whose values are data, not schemas: a `pattern` inside them is a
 *  value the tool defines, never a constraint, so it is left alone. */
const SCHEMA_VALUE_KEYWORDS = new Set(['const', 'default', 'enum', 'examples'])

/**
 * The schema without Unicode-property `pattern`s; the same object when it has
 * none. A subtree shared by several parents is walked once: walking it as a
 * tree re-walks it at every path to it, exponential in how deep such refs nest.
 */
export function withoutUnicodePropertyPatterns(schema: unknown): unknown {
  return strip(schema, new WeakMap())
}

function strip(schema: unknown, seen: WeakMap<object, unknown>): unknown {
  if (schema === null || typeof schema !== 'object') return schema
  const known = seen.get(schema)
  if (known !== undefined) return known
  const result = Array.isArray(schema)
    ? stripArray(schema, seen)
    : stripRecord(schema as Record<string, unknown>, seen)
  seen.set(schema, result)
  return result
}

function stripArray(schema: unknown[], seen: WeakMap<object, unknown>): unknown {
  let changed = false
  const out = schema.map((item) => {
    const next = strip(item, seen)
    changed ||= next !== item
    return next
  })
  return changed ? out : schema
}

function stripRecord(
  schema: Record<string, unknown>,
  seen: WeakMap<object, unknown>,
): unknown {
  let changed = false
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(schema)) {
    if (
      key === 'pattern' &&
      typeof value === 'string' &&
      UNICODE_PROPERTY_ESCAPE.test(value)
    ) {
      changed = true
      continue
    }
    const next = SCHEMA_VALUE_KEYWORDS.has(key) ? value : strip(value, seen)
    changed ||= next !== value
    out[key] = next
  }
  return changed ? out : schema
}
