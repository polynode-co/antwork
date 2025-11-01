"use client"

import { useState, useEffect } from 'react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { MoreHorizontal, Crown, Shield, User, Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';
import { WorkspaceRole } from '@/types/database';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

interface TeamMember {
  userId: string;
  email: string;
  displayName: string;
  photoURL: string | null;
  role: WorkspaceRole;
  addedAt: string;
  addedBy: string;
}

interface TeamMembersTableProps {
  workspaceId: string;
  currentUserId: string;
  currentUserRole: WorkspaceRole;
  refreshTrigger?: number;
}

export function TeamMembersTable({
  workspaceId,
  currentUserId,
  currentUserRole,
  refreshTrigger,
}: TeamMembersTableProps) {
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [memberToRemove, setMemberToRemove] = useState<TeamMember | null>(null);
  const [removing, setRemoving] = useState(false);

  const fetchMembers = async () => {
    try {
      setLoading(true);
      const { getAuth } = await import('firebase/auth');
      const auth = getAuth();
      const token = await auth.currentUser?.getIdToken();

      if (!token) {
        throw new Error('Not authenticated');
      }

      const response = await fetch(`/api/workspace/${workspaceId}/members/list`, {
        headers: {
          'Authorization': `Bearer ${token}`,
        },
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to fetch members');
      }

      setMembers(data.members);
    } catch (error) {
      console.error('Error fetching members:', error);
      toast.error('Failed to load team members');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMembers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, refreshTrigger]);

  const handleRemoveMember = async (member: TeamMember) => {
    setRemoving(true);

    try {
      const { getAuth } = await import('firebase/auth');
      const auth = getAuth();
      const token = await auth.currentUser?.getIdToken();

      if (!token) {
        throw new Error('Not authenticated');
      }

      const response = await fetch(`/api/workspace/${workspaceId}/members/remove`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          userId: member.userId,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to remove member');
      }

      toast.success(
        member.userId === currentUserId 
          ? 'You have left the workspace' 
          : `${member.displayName} has been removed from the workspace`
      );

      // Refresh the members list
      await fetchMembers();
    } catch (error) {
      console.error('Error removing member:', error);
      toast.error(error instanceof Error ? error.message : 'Failed to remove member');
    } finally {
      setRemoving(false);
      setMemberToRemove(null);
    }
  };

  const handleChangeRole = async (member: TeamMember, newRole: WorkspaceRole) => {
    try {
      const { getAuth } = await import('firebase/auth');
      const auth = getAuth();
      const token = await auth.currentUser?.getIdToken();

      if (!token) {
        throw new Error('Not authenticated');
      }

      const response = await fetch(`/api/workspace/${workspaceId}/members/update-role`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          userId: member.userId,
          role: newRole,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to update role');
      }

      toast.success(`${member.displayName}'s role has been updated to ${newRole}`);

      // Refresh the members list
      await fetchMembers();
    } catch (error) {
      console.error('Error updating role:', error);
      toast.error(error instanceof Error ? error.message : 'Failed to update role');
    }
  };

  const getRoleIcon = (role: WorkspaceRole) => {
    switch (role) {
      case 'owner':
        return <Crown className="h-3 w-3" />;
      case 'admin':
        return <Shield className="h-3 w-3" />;
      default:
        return <User className="h-3 w-3" />;
    }
  };

  const getRoleBadgeVariant = (role: WorkspaceRole) => {
    switch (role) {
      case 'owner':
        return 'default';
      case 'admin':
        return 'secondary';
      default:
        return 'outline';
    }
  };

  const canManageMember = (member: TeamMember) => {
    // Owner can manage everyone except themselves (can't change own role or remove self)
    if (currentUserRole === 'owner' && member.userId !== currentUserId && member.role !== 'owner') {
      return true;
    }

    // Admin can only manage regular members (not other admins or owner)
    if (currentUserRole === 'admin' && member.role === 'member' && member.userId !== currentUserId) {
      return true;
    }

    return false;
  };

  const canRemoveSelf = (member: TeamMember) => {
    return member.userId === currentUserId && member.role !== 'owner';
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 border-4 border-palette-gold border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-gray-500">Loading team members...</p>
        </div>
      </div>
    );
  }

  if (members.length === 0) {
    return (
      <div className="rounded-lg border border-gray-300 bg-white p-12 text-center shadow-sm">
        <Users className="mx-auto h-16 w-16 text-gray-300 mb-4" />
        <h3 className="text-lg font-semibold text-gray-900 mb-2">No team members</h3>
        <p className="text-sm text-gray-500">
          Get started by inviting your first team member.
        </p>
      </div>
    );
  }

  const formatDate = (dateString: string) => {
    try {
      const date = new Date(dateString);
      if (isNaN(date.getTime())) {
        return 'N/A';
      }
      return date.toLocaleDateString('en-US', { 
        year: 'numeric', 
        month: 'short', 
        day: 'numeric' 
      });
    } catch {
      return 'N/A';
    }
  };

  return (
    <>
      <div className="rounded-lg border border-gray-300 bg-white shadow-sm overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="border-gray-300 bg-gray-50/50 hover:bg-gray-50/50">
              <TableHead className="font-semibold text-gray-900">Member</TableHead>
              <TableHead className="font-semibold text-gray-900">Role</TableHead>
              <TableHead className="font-semibold text-gray-900">Joined</TableHead>
              <TableHead className="w-[70px]"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {members.map((member) => (
              <TableRow 
                key={member.userId} 
                className="border-gray-300 hover:bg-gradient-to-r hover:from-blue-50/50 hover:to-purple-50/50 transition-colors duration-200"
              >
                <TableCell className="py-4">
                  <div className="flex items-center gap-3">
                    <div className="relative">
                      <div className="absolute inset-0 bg-gradient-to-br from-blue-400/20 to-purple-400/20 rounded-full blur-sm opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
                      <Avatar className="h-10 w-10 relative border-2 border-white shadow-md">
                        <AvatarImage src={member.photoURL || undefined} alt={member.displayName} />
                        <AvatarFallback className="bg-gradient-to-br from-blue-500 to-purple-600 text-white font-semibold">
                          {member.displayName
                            .split(' ')
                            .map((n) => n[0])
                            .join('')
                            .toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                    </div>
                    <div>
                      <div className="font-semibold text-gray-900 flex items-center gap-2">
                        {member.displayName}
                        {member.userId === currentUserId && (
                          <span className="text-xs px-2 py-0.5 bg-palette-gold/20 text-palette-navy rounded-full font-medium">
                            You
                          </span>
                        )}
                      </div>
                      <div className="text-sm text-gray-500">{member.email}</div>
                    </div>
                  </div>
                </TableCell>
                <TableCell className="py-4">
                  <Badge 
                    variant={getRoleBadgeVariant(member.role)} 
                    className={`flex items-center gap-1.5 w-fit ${
                      member.role === 'owner' 
                        ? 'bg-gradient-to-r from-palette-gold to-yellow-400 text-palette-navy border-0 shadow-sm' 
                        : member.role === 'admin'
                        ? 'bg-blue-100 text-blue-800 border-blue-200'
                        : 'bg-gray-100 text-gray-700 border-gray-200'
                    }`}
                  >
                    {getRoleIcon(member.role)}
                    {member.role.charAt(0).toUpperCase() + member.role.slice(1)}
                  </Badge>
                </TableCell>
                <TableCell className="py-4 text-sm text-gray-600">
                  {formatDate(member.addedAt)}
                </TableCell>
                <TableCell className="py-4">
                  {(canManageMember(member) || canRemoveSelf(member)) && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" className="h-8 w-8 p-0 hover:bg-gray-100">
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="bg-white border-gray-300 shadow-lg">
                        <DropdownMenuLabel>Actions</DropdownMenuLabel>
                        {canManageMember(member) && currentUserRole === 'owner' && (
                          <>
                            <DropdownMenuSeparator className="bg-gray-200" />
                            <DropdownMenuItem onClick={() => handleChangeRole(member, 'admin')}>
                              Promote to Admin
                            </DropdownMenuItem>
                            {member.role === 'admin' && (
                              <DropdownMenuItem onClick={() => handleChangeRole(member, 'member')}>
                                Change to Member
                              </DropdownMenuItem>
                            )}
                          </>
                        )}
                        {(canManageMember(member) || canRemoveSelf(member)) && (
                          <>
                            <DropdownMenuSeparator className="bg-gray-200" />
                            <DropdownMenuItem
                              onClick={() => setMemberToRemove(member)}
                              className="text-red-600 focus:text-red-600 focus:bg-red-50"
                            >
                              <Trash2 className="mr-2 h-4 w-4" />
                              {member.userId === currentUserId ? 'Leave Workspace' : 'Remove Member'}
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <AlertDialog open={!!memberToRemove} onOpenChange={() => setMemberToRemove(null)}>
        <AlertDialogContent className="bg-white border-gray-300 shadow-xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-lg font-semibold text-gray-900">
              {memberToRemove?.userId === currentUserId ? 'Leave Workspace' : 'Remove Team Member'}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-gray-600">
              {memberToRemove?.userId === currentUserId
                ? 'Are you sure you want to leave this workspace? You will lose access to all campaigns and content.'
                : `Are you sure you want to remove ${memberToRemove?.displayName} from this workspace? They will lose access to all campaigns and content.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removing} className="border-gray-300 hover:bg-gray-50">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => memberToRemove && handleRemoveMember(memberToRemove)}
              disabled={removing}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              {removing ? 'Removing...' : memberToRemove?.userId === currentUserId ? 'Leave' : 'Remove'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

