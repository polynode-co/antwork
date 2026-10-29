/**
 * The browser side of first-workspace provisioning: one request per account,
 * however many times `/workspace/new` mounts and however many tabs reach it.
 *
 * On 2026-10-29 a dev email-link signup got two workspaces 120 ms apart. The
 * tab that asked for the link and the tab the link opened both picked up the
 * sign-in (Firebase shares it across tabs), both went `/login` → `/home` →
 * `/workspace/new` with an empty workspace list, and each page's `useRef`
 * guard only knew about its own mount. The server now makes the provision
 * idempotent (`lib/workspace-provisioning.ts`); this keeps the browser from
 * asking twice in the first place:
 *
 * - within a tab, the in-flight (and then the successful) result is kept per
 *   account at module level, which a remount does not reset;
 * - across tabs, the request runs under a Web Lock named for the account, so a
 *   second tab waits for the first and then gets its workspace back adopted.
 */

export type ProvisionOutcome =
  | { ok: true; workspaceId: string }
  | { ok: false; status: number; error?: string; code?: string }

/** The subset of `navigator.locks` used here, so a test can pass its own. */
export interface LockManagerLike {
  request<T>(name: string, callback: () => Promise<T>): Promise<T>
}

const inFlight = new Map<string, Promise<ProvisionOutcome>>()

export const provisionLockName = (userId: string) => `antwork:provision-workspace:${userId}`

function browserLocks(): LockManagerLike | undefined {
  if (typeof navigator === 'undefined') return undefined
  return (navigator as Navigator & { locks?: LockManagerLike }).locks
}

/**
 * Runs `send` once per account. A caller arriving while it runs, or after it
 * succeeded, gets the same outcome. A failure (refusal or throw) is forgotten,
 * so the page's retry really retries.
 */
export function provisionFirstWorkspaceOnce(
  userId: string,
  send: () => Promise<ProvisionOutcome>,
  locks: LockManagerLike | undefined = browserLocks()
): Promise<ProvisionOutcome> {
  const existing = inFlight.get(userId)
  if (existing) return existing

  const run = (locks ? locks.request(provisionLockName(userId), send) : send()).then(
    (outcome) => {
      if (!outcome.ok) inFlight.delete(userId)
      return outcome
    },
    (error: unknown) => {
      inFlight.delete(userId)
      throw error
    }
  )
  inFlight.set(userId, run)
  return run
}

/** Tests only: forget every remembered outcome. */
export function resetProvisionFirstWorkspace(): void {
  inFlight.clear()
}
