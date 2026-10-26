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
export async function resolveReauthTargetDoc(
  db: Firestore,
  opts: { reauthAccountId?: string | null; workspaceId: string; userId: string; platform: string }
): Promise<{ id: string; accountType: string | null } | null> {
  const { reauthAccountId, workspaceId, platform } = opts;
  if (!reauthAccountId) return null;

  const snap = await db.collection('social_accounts').doc(String(reauthAccountId)).get();
  const data = snap.exists ? snap.data() : undefined;
  if (
    data &&
    data.workspaceId === workspaceId &&
    data.platform === platform
  ) {
    return { id: snap.id, accountType: (data.accountType as string) ?? null };
  }
  return null;
}
