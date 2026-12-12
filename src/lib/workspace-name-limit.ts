/**
 * The longest workspace name any surface accepts.
 *
 * One number for the create modal, the in-place rename, the identity modal,
 * the auto-naming from a first account, and the two server routes that create
 * a workspace (the browser's and the agent service's). The browser fields cap
 * input with `maxLength`, but `POST /api/workspaces` used to take any length,
 * so a direct API call could store a name no field could display or edit.
 *
 * No server-only imports: the browser components read it too.
 */
export const WORKSPACE_NAME_MAX_LENGTH = 60;

/** The 400 body for a name over the limit, or null when it fits. */
export function workspaceNameTooLong(name: string | null): { error: string; code: string } | null {
  if (name === null || name.length <= WORKSPACE_NAME_MAX_LENGTH) return null;
  return {
    error: `Workspace name must be ${WORKSPACE_NAME_MAX_LENGTH} characters or fewer`,
    code: 'workspace_name_too_long',
  };
}

/** The name a first workspace gets when nobody chose one (`workspace-provisioning.ts`). */
export const DEFAULT_WORKSPACE_NAME = 'My brand';

/** Names nobody chose: the current default and the one it replaced. */
export const PLACEHOLDER_WORKSPACE_NAMES: readonly string[] = [DEFAULT_WORKSPACE_NAME, 'My Workspace'];

export function isPlaceholderWorkspaceName(name: unknown): boolean {
  return typeof name === 'string' && PLACEHOLDER_WORKSPACE_NAMES.includes(name.trim());
}
