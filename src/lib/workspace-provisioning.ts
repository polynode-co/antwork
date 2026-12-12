import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { checkNewSignup, SignupHeldError } from '@/lib/signup-gate';
import { ownerTeamLimits, WorkspaceLimitError } from '@/lib/billing/team-limits';
import { stampSignupTrial } from '@/lib/billing/plans-trial';

/**
 * Workspace creation. One implementation, three callers.
 *
 * `POST /api/workspaces` serves the browser, `POST /api/v1/workspaces` the
 * REST API and `POST /api/internal/user/[userId]/workspace` the agent service
 * (MCP `create_workspace` and the first workspace at the OAuth token exchange),
 * and all land here (the routes check the name with `workspaceNameTooLong`).
 * There used to be a second write (`create_workspace` in
 * `agent-service/app/firestore/workspace.py`), and until 2026-10-24 the agent
 * also checked the name and pre-checked a workspace allowance against an
 * internal quota route; each agreed with this one only for as long as somebody
 * remembered to change both.
 */

// The name a first workspace gets when nobody chose one. Kept with the name
// limit, which has no server-only imports, so the browser can read it too.
import { DEFAULT_WORKSPACE_NAME } from '@/lib/workspace-name-limit';
export { DEFAULT_WORKSPACE_NAME };

export interface CreateWorkspaceInput {
  userId: string;
  /** Omitted means `DEFAULT_WORKSPACE_NAME`. Trimmed; empty counts as omitted. */
  name?: string | null;
  /** Raw user input; normalised to a full URL here, dropped if unparseable. */
  website?: string | null;
  settings?: Record<string, unknown> | null;
  /**
   * The onboarding path, and what makes it idempotent: an account that already
   * owns an active workspace gets that one back instead of a second.
   *
   * It matters because two entry points race — `/workspace/new` decides to call
   * from the browser's workspace list, which lags the server, and the OAuth
   * token exchange provisions from the other side for a user who may never open
   * the app at all. Without the guard a brand-new account silently ends up with
   * two workspaces, and `_resolve_wid` on the MCP side then refuses every call
   * as ambiguous.
   */
  provision?: boolean;
  /** The caller's IP for the signup gate's velocity check; null on the agent's path, which has none. */
  ip?: string | null;
}

export interface CreateWorkspaceResult {
  workspaceId: string;
  name: string;
  /** True when `provision` found an existing workspace and returned it. */
  adopted?: boolean;
}

/**
 * Normalised here rather than trusted from the caller: `website` is read back by
 * the MCP side for drafting context, so a bare hostname and a fully-qualified
 * URL must not become two different stored shapes.
 */
function normalizeWebsite(raw: string): string | undefined {
  const candidate = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.hostname.includes('.') && parsed.hostname.length > 2) {
      return parsed.toString();
    }
  } catch {
    // error-reporting: log-only — an unparseable website is simply dropped; it
    // is optional, and refusing the whole workspace over it is worse.
  }
  return undefined;
}

/**
 * Throws `SignupHeldError` when the signup gate holds a brand-new account (see
 * `lib/signup-gate.ts`). Runs after the adopt check, so an account that
 * already owns a workspace is never re-checked on the provision path.
 *
 * Throws `WorkspaceLimitError` when the owner already has as many workspaces
 * as their plan allows (Free under the plans model: 1). Checked here, once,
 * for every surface, and after the adopt check, so the provision path that
 * returns an existing workspace is never refused. Existing workspaces above
 * the limit are kept; only new ones are refused.
 */
export async function createWorkspaceForUser(
  input: CreateWorkspaceInput
): Promise<CreateWorkspaceResult> {
  const adminDb = getAdminDb();
  const { userId } = input;
  const name = input.name?.trim() || DEFAULT_WORKSPACE_NAME;
  const website = input.website?.trim() ? normalizeWebsite(input.website.trim()) : undefined;

  if (input.provision === true) {
    // Every sign-up path provisions its first workspace here, so this is where
    // the sign-up trial gets its date and its `trial_started`. Before the adopt
    // check, so an account that already has a workspace but was never stamped
    // (an MCP-first sign-up from before this) is caught on its next exchange.
    await stampSignupTrial(userId);

    // The cheap answer for the common case: they already have one. Not the
    // guarantee, which is the transaction at the bottom.
    const adopted = joinedWorkspace(
      await adminDb.collection('workspaces').where('members', 'array-contains', userId).get(),
      name
    );
    if (adopted) return adopted;
  }

  const { workspaceLimit } = await ownerTeamLimits(userId);
  if (workspaceLimit !== null) {
    const owned = await adminDb.collection('workspaces').where('ownerId', '==', userId).get();
    const active = owned.docs.filter((d) => d.get('isActive') !== false && !d.get('deletedAt')).length;
    if (active >= workspaceLimit) throw new WorkspaceLimitError(workspaceLimit);
  }

  const gate = await checkNewSignup(userId, input.ip ?? null);
  if (gate.held) throw new SignupHeldError(gate.reason);

  const now = Timestamp.now();
  const data = {
    name,
    ...(website ? { website } : {}),
    ownerId: userId,
    // The membership record: Firestore rules and every workspace query read
    // `members`. Starts as the owner; invites add to it.
    members: [userId],
    isActive: true,
    // Monotonic counter bumped by updateWorkspace; surfaced in MCP responses
    // so host-memory caches invalidate on brand edits.
    brandVersion: 1,
    createdAt: now,
    updatedAt: now,
    settings: {
      socialMediaConnections: { x: false, linkedin: false, facebook: false, threads: false },
      ...(input.settings && typeof input.settings === 'object' ? input.settings : {}),
    },
  };

  if (input.provision !== true) {
    const workspaceRef = await adminDb.collection('workspaces').add(data);
    return { workspaceId: workspaceRef.id, name };
  }

  // The check above and the write here are two steps, and two provisioning
  // calls for one account can both pass the check before either writes. That
  // is not hypothetical: on 2026-10-29 a dev email-link signup got two "My
  // brand" workspaces 120 ms apart, because the tab that asked for the link and
  // the tab the link opened both picked up the sign-in, both found no
  // workspace, and both landed on /workspace/new. The OAuth token exchange
  // races the browser the same way.
  //
  // So the decision and the write happen in one transaction that reads and
  // writes the account's row in `PROVISION_LOCKS`. Two of them touching the
  // same row cannot both commit: the loser is retried, and on the retry the
  // query sees the winner's workspace and returns it. The row is only a lock;
  // its contents are a note for whoever reads it, and a later provision (all
  // workspaces deleted) simply overwrites it.
  const lockRef = adminDb.collection(PROVISION_LOCKS).doc(userId);
  return adminDb.runTransaction(async (tx) => {
    await tx.get(lockRef);
    const adopted = joinedWorkspace(
      await tx.get(adminDb.collection('workspaces').where('members', 'array-contains', userId)),
      name
    );
    if (adopted) return adopted;

    const workspaceRef = adminDb.collection('workspaces').doc();
    tx.create(workspaceRef, data);
    tx.set(lockRef, { workspaceId: workspaceRef.id, provisionedAt: now });
    return { workspaceId: workspaceRef.id, name };
  });
}

/**
 * One row per account, written by the provision path only, so that two
 * provisioning calls for one account serialise (see the transaction above).
 */
export const PROVISION_LOCKS = 'workspace_provisioning';

/**
 * Any workspace they belong to, not only one they own: someone who joined
 * through an invite already has a workspace, and making them a second, empty
 * one of their own sends them somewhere other than where they were invited.
 * Filtered in memory: a person has a handful of workspaces, and `members` +
 * `isActive` would need a composite index.
 */
function joinedWorkspace(
  snapshot: { docs: Array<{ id: string; get: (field: string) => unknown }> },
  fallbackName: string
): CreateWorkspaceResult | null {
  const doc = snapshot.docs.find((d) => d.get('isActive') !== false);
  if (!doc) return null;
  return { workspaceId: doc.id, name: (doc.get('name') as string | undefined) ?? fallbackName, adopted: true };
}
