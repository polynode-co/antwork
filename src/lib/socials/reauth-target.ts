import type { Firestore } from 'firebase-admin/firestore';

/**
 * Resolve the `social_accounts` doc a re-authentication is targeting.
 *
 * Re-auth must UPDATE the existing doc (preserving its id) rather than create a
 * new one: posts reference the social-account **doc id** (`posts.accountId`), so
 * a fresh doc orphans every post bound to that account. Some platforms — notably
 * LinkedIn — return a *different* app-scoped account id on reauth, so matching by
 * `accountId` alone fails and a duplicate is created. The `reauthAccountId`
 * carried through the OAuth state (set by the per-account reconnect flow) is the
 * reliable signal for "update THIS doc".
 *
 * Returns the validated target doc id + its stored `accountType`, or `null` when
 * there is no reauth in progress or the id doesn't belong to this workspace /
 * platform. Membership is the caller's check: the connect state was minted only
 * after `resolveConnectPrincipal` confirmed it, and any member may reconnect an
 * account the workspace owner pays for. `userId` is kept for the signature.
 */
export interface ReauthTargetDoc {
  id: string;
  accountType: string | null;
  /** The platform's id, handle and name as stored: who the reconnect is for. */
  accountId?: string;
  accountHandle?: string;
  accountName?: string;
}

export async function resolveReauthTargetDoc(
  db: Firestore,
  opts: { reauthAccountId?: string | null; workspaceId: string; userId: string; platform: string }
): Promise<ReauthTargetDoc | null> {
  const { reauthAccountId, workspaceId, platform } = opts;
  if (!reauthAccountId) return null;

  const snap = await db.collection('social_accounts').doc(String(reauthAccountId)).get();
  const data = snap.exists ? snap.data() : undefined;
  if (
    data &&
    data.workspaceId === workspaceId &&
    data.platform === platform
  ) {
    const text = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : undefined);
    return {
      id: snap.id,
      accountType: (data.accountType as string) ?? null,
      accountId: text(data.accountId),
      accountHandle: text(data.accountHandle),
      accountName: text(data.accountName),
    };
  }
  return null;
}

/** The stored handle without its `@`, or the account name. */
export function reauthTargetHandle(target: Pick<ReauthTargetDoc, 'accountHandle' | 'accountName'>): string {
  return (target.accountHandle || target.accountName || '').replace(/^@/, '').trim();
}

/**
 * Whether the account a provider answered a reconnect with is the one being
 * reconnected (#3523): the same provider id, or the same handle (case and `@`
 * ignored) for a provider whose id can change for the same account. Pass no
 * `handle` where the provider's name is not unique (TikTok's display name), so
 * only the id counts.
 *
 * The callbacks used to update whichever doc matched the returned id, else the
 * target. A reconnect answered as another account then refreshed that one and
 * said "connected", or wrote the other account's id and token onto the target,
 * so the target's posts went out on it.
 */
export function isReconnectTarget(
  target: Pick<ReauthTargetDoc, 'accountId' | 'accountHandle'>,
  returned: { id: string; handle?: string | null },
): boolean {
  // Emptied after its access was revoked (`youtube-data/delete-channel-data.ts`):
  // nothing says which channel it was, so whichever comes back is the one.
  if (target.accountId === '' && !target.accountHandle) return true;
  if (target.accountId && target.accountId === String(returned.id)) return true;
  const bare = (h: string | null | undefined) => (h ?? '').replace(/^@/, '').trim().toLowerCase();
  const handle = bare(returned.handle);
  return !!handle && bare(target.accountHandle) === handle;
}

/**
 * Connections, when a reconnect came back signed in as someone else (#3520).
 *
 * Session-bound providers (Instagram above all) hand back whichever account
 * the browser is logged into. Writing that account and saying "connected"
 * left the one being reconnected broken while the page reported success, so
 * the person pressed Reconnect again and again. Nothing is written; the page
 * names both accounts and offers the same reconnect with the login screen
 * shown (`accountId` is the doc to reconnect).
 */
export function reconnectWrongAccountUrl(input: {
  workspaceId: string;
  platform: string;
  target: ReauthTargetDoc;
  signedInAs: readonly string[];
}): string {
  const params = new URLSearchParams({
    error: 'reconnect_wrong_account',
    platform: input.platform,
    accountId: input.target.id,
    needs: reauthTargetHandle(input.target),
    signedInAs: input.signedInAs
      .slice(0, 3)
      .map((h) => `@${h.replace(/^@/, '')}`)
      .join(', '),
  });
  return `${process.env.APP_URL}/workspace/${input.workspaceId}/connections?${params}`;
}
