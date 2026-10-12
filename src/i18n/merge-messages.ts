/** Plain helpers shared by the server picker and the client provider. */

export type Messages = { [key: string]: unknown }

function isPlainObject(value: unknown): value is Messages {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The subset of `catalog` at the dotted `paths`, nested as in the catalog. */
export function pickMessages(catalog: Messages, paths: readonly string[]): Messages {
  let out: Messages = {}
  for (const path of paths) {
    const parts = path.split('.')
    let value: unknown = catalog
    for (const part of parts) value = isPlainObject(value) ? value[part] : undefined
    if (value === undefined) continue // the guard test asserts every path exists
    let leaf: unknown = value
    for (let i = parts.length - 1; i >= 0; i--) leaf = { [parts[i]]: leaf }
    out = mergeMessages(out, leaf as Messages)
  }
  return out
}

/** Deep merge, `extra` wins. Never mutates either argument. */
export function mergeMessages(base: Messages, extra: Messages): Messages {
  const out: Messages = { ...base }
  for (const [key, value] of Object.entries(extra)) {
    const existing = out[key]
    out[key] = isPlainObject(existing) && isPlainObject(value) ? mergeMessages(existing, value) : value
  }
  return out
}
