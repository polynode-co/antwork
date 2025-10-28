import { useMemo } from 'react';
import { Workspace, WorkspaceRole } from '@/types/database';

export function useWorkspaceRole(workspace: Workspace | null, userId: string | undefined): {
  role: WorkspaceRole;
  isOwner: boolean;
  isAdmin: boolean;
  isMember: boolean;
  canInviteMembers: boolean;
  canManageMembers: boolean;
  canManageWorkspace: boolean;
} {
  return useMemo(() => {
    if (!workspace || !userId) {
      return {
        role: 'member',
        isOwner: false,
        isAdmin: false,
        isMember: false,
        canInviteMembers: false,
        canManageMembers: false,
        canManageWorkspace: false,
      };
    }

    // Determine user's role
    let role: WorkspaceRole = 'member';
    if (workspace.ownerId === userId) {
      role = 'owner';
    } else {
      const memberDetail = workspace.memberDetails?.find((m) => m.userId === userId);
      role = memberDetail?.role || 'member';
    }

    const isOwner = role === 'owner';
    const isAdmin = role === 'admin';
    const isMember = role === 'member';

    return {
      role,
      isOwner,
      isAdmin,
      isMember,
      // Permissions
      canInviteMembers: isOwner || isAdmin,
      canManageMembers: isOwner || isAdmin,
      canManageWorkspace: isOwner,
    };
  }, [workspace, userId]);
}

