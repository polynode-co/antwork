/**
 * Who gets special treatment, by email or Firebase UID: internal accounts,
 * the dev allowlist, platform testers and the accounts given gated scopes.
 *
 * The lists name real people, so they live outside the code, in
 * the infrastructure repo's `access_lists`.
 * Terraform hands them to the app build as `NEXT_PUBLIC_ACCESS_LISTS`:
 * base64-encoded JSON, so it survives the Cloud Build substitution and the
 * shell. `NEXT_PUBLIC_` because the browser needs them too (analytics opt-out,
 * the dev allowlist, gated platforms); they ship in the bundle either way.
 *
 * Locally, `.env` holds the same variable (`npm run access-lists:encode`).
 * Missing or unreadable means every list is empty; `config.ts` turns an empty
 * dev allowlist into "nobody" rather than "everybody".
 */

export interface AccessLists {
  /** Analytics treats these as internal (besides any @polynode.co address). */
  internalEmails: readonly string[]
  /** Who may sign in to the real dev project. */
  devAllowedUsers: readonly string[]
  /** Who may see and connect a gated platform, by email. */
  gatedTesterEmails: readonly string[]
  /** Asked for the gated scopes (and allowed gated platforms). */
  scopeReviewUids: readonly string[]
  /** Always sent to Facebook Unified Login. */
  facebookUnifiedTesterUids: readonly string[]
  /** Always sent to Instagram Unified Login. */
  instagramUnifiedTesterUids: readonly string[]
  /** May still connect a platform held as "coming soon". */
  connectIntentUids: readonly string[]
}

const KEYS: (keyof AccessLists)[] = [
  'internalEmails',
  'devAllowedUsers',
  'gatedTesterEmails',
  'scopeReviewUids',
  'facebookUnifiedTesterUids',
  'instagramUnifiedTesterUids',
  'connectIntentUids',
]

const EMAIL_KEYS = new Set<keyof AccessLists>(['internalEmails', 'devAllowedUsers', 'gatedTesterEmails'])

function decodeBase64(value: string): string {
  if (typeof atob === 'function') {
    const bytes = Uint8Array.from(atob(value), (c) => c.charCodeAt(0))
    return new TextDecoder().decode(bytes)
  }
  return Buffer.from(value, 'base64').toString('utf8')
}

/** Parse the encoded lists. Anything missing or malformed reads as empty. */
export function parseAccessLists(encoded: string | undefined | null): AccessLists {
  let raw: Record<string, unknown> = {}
  if (encoded) {
    try {
      const parsed: unknown = JSON.parse(decodeBase64(encoded.trim()))
      if (parsed && typeof parsed === 'object') raw = parsed as Record<string, unknown>
    } catch {
      // error-reporting: log-only — a malformed variable means empty lists, which config.ts fails closed on
      raw = {}
    }
  }
  const lists = {} as Record<keyof AccessLists, readonly string[]>
  for (const key of KEYS) {
    const value = raw[key]
    const items = Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && v.trim() !== '') : []
    lists[key] = items.map((v) => (EMAIL_KEYS.has(key) ? v.trim().toLowerCase() : v.trim()))
  }
  return lists
}

// A literal `process.env.NEXT_PUBLIC_…` read, so Next inlines it into the browser bundle.
export const ACCESS_LISTS: AccessLists = parseAccessLists(process.env.NEXT_PUBLIC_ACCESS_LISTS)
