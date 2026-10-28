import { getAdminDb } from '@/lib/firebase-admin';
import { roleIn } from '@/lib/workspace-roles';

/**
 * Which workspace a request acts on.
 *
 * The MCP server solved this with a resolution ladder (`_resolve_wid`) because
 * making a model thread a workspace ID through every call was a steady
 * source of tool-call noise. The same argument holds for a developer
 * with one workspace, so the same first two rungs are offered here: an explicit
 * ID, else the owner's only workspace, else refuse and say so.
 *
 * What is deliberately NOT offered is the third rung, a persisted default. A
 * server-side caller has no session for a default to belong to, and a default
 * that silently changes which account a post lands on is a bad failure for an
 * automated system.
 */

export type WorkspaceResolution =
  | { ok: true; workspaceId: string }
  | { ok: false; code: 'workspace_not_found' | 'workspace_required'; message: string };

interface WorkspaceRow {
  id: string;
  data: Record<string, unknown>;
}

function usable(row: WorkspaceRow): boolean {
  return row.data.isActive !== false && !row.data.deletedAt;
}

/**
 * The owner or a member of the live workspace `data` describes: `roleIn`, the
 * test `isWorkspaceMember` makes, for a document the caller already read. An
 * API key belongs to a person, so it reaches every workspace that person
 * belongs to. A deleted workspace belongs to nobody.
 */
export function belongsTo(data: Record<string, unknown> | undefined, uid: string): boolean {
  return roleIn(data, uid) !== null;
}

export async function resolveWorkspace(
  ownerId: string,
  explicit?: unknown,
): Promise<WorkspaceResolution> {
  const adminDb = getAdminDb();

  if (typeof explicit === 'string' && explicit) {
    const snap = await adminDb.collection('workspaces').doc(explicit).get();
    const data = snap.exists ? (snap.data() as Record<string, unknown>) : undefined;

    // A workspace someone else owns answers exactly as one that does not
    // exist. The alternative confirms the ID to whoever guessed it.
    if (!data || !belongsTo(data, ownerId) || !usable({ id: explicit, data })) {
      return {
        ok: false,
        code: 'workspace_not_found',
        message: `No workspace \`${explicit}\` on this account.`,
      };
    }
    return { ok: true, workspaceId: explicit };
  }

  // Filtered in memory rather than with a second `where`, which would need a
  // composite index for a query returning a handful of rows.
  const snap = await adminDb.collection('workspaces').where('members', 'array-contains', ownerId).get();
  const rows = snap.docs
    .map(d => ({ id: d.id, data: d.data() as Record<string, unknown> }))
    .filter(usable);

  if (rows.length === 1) return { ok: true, workspaceId: rows[0].id };

  return {
    ok: false,
    code: 'workspace_required',
    message:
      rows.length === 0
        ? 'This account has no workspace. Create one before posting.'
        : `This account has ${rows.length} workspaces, so \`workspaceId\` is required.`,
  };
}

/** Every usable workspace the caller owns or belongs to, oldest first: the order they were made in. */
export async function listWorkspaces(ownerId: string): Promise<Array<{ id: string; data: Record<string, unknown> }>> {
  const snap = await getAdminDb().collection('workspaces').where('members', 'array-contains', ownerId).get();
  const millis = (v: unknown) => (v as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
  return snap.docs
    .map((d) => ({ id: d.id, data: d.data() as Record<string, unknown> }))
    .filter(usable)
    .sort((a, b) => millis(a.data.createdAt) - millis(b.data.createdAt) || a.id.localeCompare(b.id));
}
