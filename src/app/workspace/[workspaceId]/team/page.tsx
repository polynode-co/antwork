"use client"

import { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import { useAuth } from '@/components/auth/auth-context';
import { useWorkspace } from '@/contexts/workspace-context';
import { InviteMemberDialog } from '@/components/workspace/invite-member-dialog';
import { TeamMembersTable } from '@/components/workspace/team-members-table';
import { PendingInvitations } from '@/components/workspace/pending-invitations';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Users, UserPlus } from 'lucide-react';
import { WorkspaceRole } from '@/types/database';

export default function TeamPage() {
  const params = useParams();
  const workspaceId = params.workspaceId as string;
  const { user } = useAuth();
  const { currentWorkspace } = useWorkspace();
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [userRole, setUserRole] = useState<WorkspaceRole>('member');

  useEffect(() => {
    if (currentWorkspace && user) {
      // Determine user's role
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
        <p className="text-sm text-gray-500">Loading...</p>
      </div>
    );
  }

  // Check if user has permission to view team page
  const canManageTeam = userRole === 'owner' || userRole === 'admin';

  return (
    <div className="flex flex-col gap-6 p-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Team Members</h1>
          <p className="text-gray-500">
            Manage team members and invitations for {currentWorkspace.name}
          </p>
        </div>
        {canManageTeam && (
          <InviteMemberDialog workspaceId={workspaceId} onInviteSent={handleRefresh} />
        )}
      </div>

      <Tabs defaultValue="members" className="w-full">
        <TabsList className="bg-white border border-gray-200">
          <TabsTrigger value="members" className="flex items-center gap-2">
            <Users className="h-4 w-4" />
            Members
          </TabsTrigger>
          {canManageTeam && (
            <TabsTrigger value="invitations" className="flex items-center gap-2">
              <UserPlus className="h-4 w-4" />
              Pending Invitations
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

