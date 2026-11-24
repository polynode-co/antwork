/**
 * Reading the signed-in user's profile when Firestore is not reachable yet.
 *
 * On 2026-09-25 a brand-new Google signup was bounced to /login twice. The
 * account was fine. Firestore's WebChannel had not connected, so after its
 * ~10s online-state timeout the SDK declared the client offline and `getDoc`
 * rejected with "Failed to get document because the client is offline." The
 * auth handler treated that like any other failure and cleared the user, and
 * AuthGuard sends a user-less visitor to /login. The second attempt in the same
 * tab failed in 170ms: once the SDK has marked itself offline, a cache-less
 * `getDoc` rejects immediately instead of waiting. A magic link opened in a new
 * tab, with a fresh Firestore instance, and worked.
 *
 * The SDK keeps retrying the connection in the background, so a later read can
 * succeed without anything else changing. These helpers give it that chance.
 */

/** Firestore failures that say "not reachable right now", not "refused". */
const TRANSIENT_CODES = new Set(['unavailable', 'deadline-exceeded'])

export function isTransientFirestoreError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const code = (error as { code?: unknown }).code
  if (typeof code === 'string') {
    const bare = code.includes('/') ? code.slice(code.indexOf('/') + 1) : code
    if (TRANSIENT_CODES.has(bare)) return true
  }
  const message = (error as { message?: unknown }).message
  return typeof message === 'string' && message.includes('client is offline')
}

/**
 * Pause between attempts. About 15s of waiting on top of the SDK's own first
 * 10s, which is long enough for a flaky connection to settle and short enough
 * that a genuinely offline user is told so within half a minute.
 */
export const PROFILE_READ_RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 8_000]

/**
 * Run `read`, retrying only while it fails transiently.
 *
 * A non-transient failure (permission-denied, a bug of ours) is rethrown at
 * once: retrying cannot fix it and would only delay the report. When the
 * retries run out, the last transient error is rethrown so the caller can show
 * a retry screen instead of signing the user out.
 */
/**
 * Which transient failure it was, for the `client_flow_failed` event: the bare
 * Firestore code, or `client_offline` for the SDK's "client is offline"
 * rejection, which carries `unavailable` too but means the channel never
 * connected rather than that a request errored. Null when there is no code.
 */
export function transientFailureCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null
  const message = (error as { message?: unknown }).message
  if (typeof message === 'string' && message.includes('client is offline')) return 'client_offline'
  const code = (error as { code?: unknown }).code
  if (typeof code !== 'string' || code === '') return null
  return code.includes('/') ? code.slice(code.indexOf('/') + 1) : code
}

/**
 * `readWithRetry`, then one last read after `reconnect` when every retry failed
 * transiently.
 *
 * Retrying alone cannot rescue a tab whose Firestore channel never connected:
 * the SDK waits out its own reconnect backoff, so all five reads reject the
 * same way. That is the `auth.load_profile / unavailable` shape (#3302): a
 * full page load, online, the event exactly 25 seconds later (the SDK's 10s
 * plus our 15s of retries), several tabs of one browser at once. The retry
 * screen's button already fixed it by cycling the network; this does the same
 * once, before the screen is shown.
 */
export async function readWithRecovery<T>(
  read: () => Promise<T>,
  reconnect: () => Promise<void>,
  options?: Parameters<typeof readWithRetry>[1],
): Promise<T> {
  try {
    return await readWithRetry(read, options)
  } catch (error) {
    // error-reporting: log-only — a non-transient failure is rethrown for the
    // caller to report; a transient one gets one read on a fresh channel.
    if (!isTransientFirestoreError(error)) throw error
    try {
      await reconnect()
    } catch {
      // error-reporting: log-only — best effort; the read below decides.
    }
    return read()
  }
}

export async function readWithRetry<T>(
  read: () => Promise<T>,
  {
    delaysMs = PROFILE_READ_RETRY_DELAYS_MS,
    sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  }: { delaysMs?: number[]; sleep?: (ms: number) => Promise<void> } = {},
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await read()
    } catch (error) {
      // error-reporting: log-only — a transient read is retried and anything
      // else is rethrown to the caller, which owns the reporting decision.
      if (!isTransientFirestoreError(error) || attempt >= delaysMs.length) throw error
      await sleep(delaysMs[attempt])
    }
  }
}
