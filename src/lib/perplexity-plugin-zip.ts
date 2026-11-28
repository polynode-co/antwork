import { PERPLEXITY_PLUGIN_RELEASE_URL } from '@/lib/perplexity-plugin'

/**
 * The Perplexity plugin's upload ZIP for `/downloads/antwork-perplexity-plugin.zip`,
 * fetched from the antwork-skills release (see `perplexity-plugin.ts`). Apart
 * from the constants because `automation-pages.ts`, which a client component
 * imports, needs only those.
 */

/** How long one download is served before the next request fetches it again. */
const TTL_MS = 10 * 60 * 1000
const FETCH_TIMEOUT_MS = 10_000
/** The ZIP is ~100 KB; this only stops a runaway body. */
const MAX_BYTES = 20 * 1024 * 1024

let cached: { bytes: Uint8Array; fetchedAt: number } | null = null

/** Test seam: forget the cached copy. */
export function resetPerplexityPluginCache(): void {
  cached = null
}

/**
 * The upload ZIP's bytes, fetched from the release and kept for TTL_MS. A
 * failed refresh keeps serving the last good copy; with none, it returns null.
 */
export async function getPerplexityPluginZip(now: number = Date.now()): Promise<Uint8Array | null> {
  if (cached && now - cached.fetchedAt < TTL_MS) return cached.bytes
  try {
    const res = await fetch(PERPLEXITY_PLUGIN_RELEASE_URL, {
      redirect: 'follow',
      cache: 'no-store',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
    if (!res.ok) throw new Error(`release asset answered ${res.status}`)
    const bytes = new Uint8Array(await res.arrayBuffer())
    // A ZIP starts with a local file header, "PK\x03\x04".
    if (bytes.length > MAX_BYTES || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
      throw new Error(`release asset is not a ZIP (${bytes.length} bytes)`)
    }
    cached = { bytes, fetchedAt: now }
    return bytes
  } catch (error) {
    // error-reporting: log-only — a third-party fetch (GitHub); the last good
    // copy is served if there is one, and the 502 offers the GitHub import.
    console.warn('[perplexity-plugin] could not fetch the release ZIP', error)
    return cached?.bytes ?? null
  }
}
