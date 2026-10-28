import { NextResponse } from 'next/server';
import { canInWorkspace, isWorkspaceMember } from '@/lib/workspace-access';
import type { WorkspaceAction } from '@/lib/workspace-roles';

/**
 * The actor check for an internal route the agent calls to change or send a
 * post (`/api/internal/workspace/[workspaceId]/*`).
 *
 * The OIDC token proves the caller is our agent, not who it acts for. The
 * agent resolved the workspace for the signed-in user, but the route is the
 * boundary: it refuses an actor who is not in the workspace, or whose role
 * does not allow `action`. Null when the actor may go ahead.
 *
 * Codes, so the agent relays them as refusals: `invalid_arguments` (no
 * actor), `not_a_member`, `role_forbidden`.
 */
export async function internalActorRefusal(
  actorId: unknown,
  workspaceId: string,
  action: WorkspaceAction
): Promise<NextResponse | null> {
  if (typeof actorId !== 'string' || !actorId) {
    // error-reporting: log-only — a malformed request from the agent, refused with a code.
    return NextResponse.json({ error: 'invalid_arguments', message: 'actorId is required.' }, { status: 400 });
  }
  if (await canInWorkspace(actorId, workspaceId, action)) return null;
  if (!(await isWorkspaceMember(actorId, workspaceId))) {
    // error-reporting: log-only — an actor outside the workspace, refused with a code.
    return NextResponse.json(
      { error: 'not_a_member', message: 'You are not a member of this workspace.' },
      { status: 403 }
    );
  }
  // error-reporting: log-only — a role that does not allow this, refused with a code.
  return NextResponse.json(
    { error: 'role_forbidden', message: "Your role in this workspace does not allow this. Ask the workspace's owner or an admin." },
    { status: 403 }
  );
}
