import { markPickerSessionSpent } from '@/lib/connections/pending-picker'

/**
 * What to tell the user when the picker's accounts read answers 404.
 *
 * A 404 means the `oauth_sessions` document is gone: a select already spent
 * it, or its ten minutes ran out. No retry on it can work, so it is marked
 * spent here, the same as a 404 from the select route.
 *
 * Whether to say "connect again" depends on the workspace, not the session. On
 * prd 2026-11-29 a LinkedIn connect finished, and the address it came back to
 * (`?select=linkedin&sessionId=…`) was opened again 14 hours later in a new
 * browser session, where the sessionStorage spent list is empty. The picker
 * opened onto the 404 and said "Please connect again" about an account that
 * was connected. When the platform already has an account in this workspace
 * the connect it came from worked, so the picker closes without a word.
 */
export type GonePickerSession = 'already_connected' | 'expired'

export async function resolveGonePickerSession({
  platform,
  sessionId,
  readAccounts,
}: {
  platform: string
  sessionId: string
  /** The workspace's connected accounts. */
  readAccounts: () => Promise<ReadonlyArray<{ platform?: unknown }>>
}): Promise<GonePickerSession> {
  markPickerSessionSpent(sessionId)
  try {
    const accounts = await readAccounts()
    return accounts.some((account) => account.platform === platform) ? 'already_connected' : 'expired'
  } catch {
    // error-reporting: log-only — the read only decides which message to show; without it the expired-link message is still true.
    return 'expired'
  }
}
