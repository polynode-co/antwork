/**
 * Who may do what in a workspace: the pure half, with no database, so a route
 * that already read the workspace document and the browser can both use it.
 * `lib/workspace-access.ts` reads the document and the owner's plan around it.
 *
 * Three roles. The owner (`ownerId`) pays and holds every power. Anyone else
 * in `members` is an admin or an editor, read off `memberRoles[uid]`; a
 * missing entry is an editor. Admins invite, set roles, change settings,
 * manage client links and approvals, and disconnect accounts. Editors write,
 * edit and send posts. What moves the owner's money or ends the workspace
 * (removing a member, deleting it) stays the owner's, in those routes.
 *
 * Roles only bite when the owner's plan has the Agency `roles` feature
 * (`rolesOn`). On every other plan each member keeps the powers from before
 * roles: everything, except disconnecting an account, which stays with the
 * owner who pays for it.
 */

export type WorkspaceRole = 'owner' | 'admin' | 'editor';
/** A role a member can be given. The owner is never assigned, only inferred. */
export type MemberRole = Exclude<WorkspaceRole, 'owner'>;

export type WorkspaceAction =
  | 'invite'
  | 'set_role'
  | 'edit_settings'
  | 'manage_client_links'
  | 'disconnect_account'
  | 'manage_approvals'
  | 'approve_post'
  | 'edit_post'
  | 'send_post';

const EDITOR_ACTIONS: ReadonlySet<WorkspaceAction> = new Set<WorkspaceAction>(['edit_post', 'send_post']);

export function isMemberRole(value: unknown): value is MemberRole {
  return value === 'admin' || value === 'editor';
}

/**
 * Whether `role` may take `action`. `rolesOn` is whether the workspace owner
 * has the Agency `roles` feature: without it every member may do everything
 * but disconnect, the rule from before roles existed.
 */
export function can(role: WorkspaceRole | null, action: WorkspaceAction, rolesOn: boolean): boolean {
  if (!role) return false;
  if (role === 'owner') return true;
  if (!rolesOn) return action !== 'disconnect_account';
  return role === 'admin' || EDITOR_ACTIONS.has(action);
}

/**
 * The role `uid` holds in the workspace `data` describes, or null when they
 * are not in it or the workspace is deleted. For a document the caller
 * already read; `workspaceRole` reads it.
 */
export function roleIn(data: Record<string, unknown> | undefined, uid: string | undefined): WorkspaceRole | null {
  if (!data || !uid || data.isActive === false || data.deletedAt) return null;
  if (data.ownerId === uid) return 'owner';
  if (!Array.isArray(data.members) || !data.members.includes(uid)) return null;
  const roles = data.memberRoles as Record<string, unknown> | undefined;
  return roles?.[uid] === 'admin' ? 'admin' : 'editor';
}
