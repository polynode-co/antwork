import { FieldValue } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { memberWorkspacesForAgent } from '@/lib/workspaces/agent-workspace-reads';

/**
 * The account-wide default workspace: `users/<uid>.defaultWorkspaceId`, the
 * workspace MCP tools act in when a call names none, and
 * `defaultWorkspaceSwitchedAt`, which every workspace-scoped MCP result stamps
 * as `activeWorkspace.switchedAt` so the model notices a switch made from
 * another session.
 *
 * The one writer of both fields. MCP `set_default_workspace` and the agent's
 * auto-promotion (`resolve_workspace_id` in `agent-service/app/mcp/context.py`:
 * the first workspace a multi-workspace user names becomes the default) reach
 * it through the internal `user/[userId]/default-workspace` route; until
 * 2026-10-24 both wrote the user document from Python. The web reads neither
 * field (its sidebar switcher is per tab) and the REST API names a workspace
 * per request; the workspace delete route only clears a default that pointed
 * at the deleted workspace.
 */

export type SetDefaultWorkspaceResult =
  | { ok: true; cleared: true }
  | { ok: true; cleared: false; changed: true; workspaceId: string; name: string }
  /** `onlyIfUnset` on an account that already had a default: that one, untouched. */
  | { ok: true; cleared: false; changed: false; workspaceId: string }
  | { ok: false; code: 'workspace_not_found' };

/**
 * Point the account's default at `workspaceId`, or clear it when null.
 * The workspace must be one the user is a member of (the list
 * `list_workspaces` shows). `onlyIfUnset` leaves an existing default alone:
 * the auto-promotion must never override a choice the user made.
 */
export async function setDefaultWorkspace(
  userId: string,
  workspaceId: string | null,
  { onlyIfUnset = false }: { onlyIfUnset?: boolean } = {}
): Promise<SetDefaultWorkspaceResult> {
  const userRef = getAdminDb().collection('users').doc(userId);

  if (!workspaceId) {
    await userRef.set(
      {
        defaultWorkspaceId: FieldValue.delete(),
        defaultWorkspaceSwitchedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
    return { ok: true, cleared: true };
  }

  const workspace = (await memberWorkspacesForAgent(userId)).find((w) => w.id === workspaceId);
  if (!workspace) return { ok: false, code: 'workspace_not_found' };
  const name = typeof workspace.name === 'string' ? workspace.name : '';

  if (onlyIfUnset) {
    const current = (await userRef.get()).data()?.defaultWorkspaceId;
    if (typeof current === 'string' && current) {
      return { ok: true, cleared: false, changed: false, workspaceId: current };
    }
  }

  await userRef.set(
    {
      defaultWorkspaceId: workspaceId,
      // Bumped on every set, even to the same workspace: the stamp is what
      // tells the model "the workspace you are acting in was just chosen".
      defaultWorkspaceSwitchedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
  return { ok: true, cleared: false, changed: true, workspaceId, name };
}
