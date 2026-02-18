'use client'

import { useState, useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { useAuth } from '@/components/auth/auth-context';
import { useWorkspace } from '@/contexts/workspace-context';
import { InviteMemberDialog } from '@/components/workspace/invite-member-dialog';
import { TeamMembersTable } from '@/components/workspace/team-members-table';
import { PendingInvitations } from '@/components/workspace/pending-invitations';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Users, UserPlus } from 'lucide-react';
import { WorkspaceRole } from '@/types/database';

interface TeamTabProps {
  workspaceId: string;
}

export function TeamTab({ workspaceId }: TeamTabProps) {
  const t = useTranslations('team');
  const tTabs = useTranslations('team.tabs');

  const { user } = useAuth();
  const { currentWorkspace } = useWorkspace();
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [userRole, setUserRole] = useState<WorkspaceRole>('member');

  useEffect(() => {
    if (currentWorkspace && user) {
      if (currentWorkspace.ownerId === user.uid) {
        setUserRole('owner');
      } else {
        const memberDetail = currentWorkspace.memberDetails?.find(
          (m) => m.userId === user.uid
        );
        setUserRole(memberDetail?.role || 'member');
      }
    }
  }, [currentWorkspace, user]);

  const handleRefresh = () => {
    setRefreshTrigger((prev) => prev + 1);
  };

  if (!currentWorkspace || !user) {
    return (
      <div className="flex items-center justify-center h-full">
        <p className="text-sm text-gray-500 dark:text-palette-cream/70">{t('loading')}</p>
      </div>
    );
  }

  const canManageTeam = userRole === 'owner' || userRole === 'admin';

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Header with invite button */}
      {canManageTeam && (
        <div className="flex justify-end">
          <InviteMemberDialog workspaceId={workspaceId} onInviteSent={handleRefresh} />
        </div>
      )}

      {/* Tabs */}
      <Tabs defaultValue="members" className="w-full">
        <TabsList className="bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10 rounded-lg p-1 h-auto shadow-sm">
          <TabsTrigger
            value="members"
            className="flex items-center gap-2 px-4 py-2.5 data-[state=active]:bg-gray-200 dark:data-[state=active]:bg-muted data-[state=active]:text-gray-900 dark:data-[state=active]:text-palette-cream data-[state=active]:font-semibold transition-all duration-200"
          >
            <Users className="h-4 w-4" />
            {tTabs('members')}
          </TabsTrigger>
          {canManageTeam && (
            <TabsTrigger
              value="invitations"
              className="flex items-center gap-2 px-4 py-2.5 data-[state=active]:bg-gray-200 dark:data-[state=active]:bg-muted data-[state=active]:text-gray-900 dark:data-[state=active]:text-palette-cream data-[state=active]:font-semibold transition-all duration-200"
            >
              <UserPlus className="h-4 w-4" />
              {tTabs('pendingInvitations')}
            </TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="members" className="mt-6">
          <TeamMembersTable
            workspaceId={workspaceId}
            currentUserId={user.uid}
            currentUserRole={userRole}
            refreshTrigger={refreshTrigger}
          />
        </TabsContent>

        {canManageTeam && (
          <TabsContent value="invitations" className="mt-6">
            <PendingInvitations workspaceId={workspaceId} refreshTrigger={refreshTrigger} />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
