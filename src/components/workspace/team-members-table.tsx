"use client"

import { useState, useEffect } from 'react';
import { useTranslations, useLocale } from 'next-intl';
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
import { BrandedLoading } from '@/components/ui/branded-loading';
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
  const locale = useLocale();
  const t = useTranslations('team.table');
  const tRoles = useTranslations('team.roles');
  const tEmpty = useTranslations('team.empty');
  const tLoading = useTranslations('team.loadingMessages');
  const tActions = useTranslations('team.actions');
  const tDialog = useTranslations('team.dialog');
  const tToasts = useTranslations('team.toasts');
  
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
      toast.error(tToasts('loadError'));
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
          ? tToasts('removeSuccess')
          : tToasts('removeSuccessOther', { memberName: member.displayName })
      );

      // Refresh the members list
      await fetchMembers();
    } catch (error) {
      console.error('Error removing member:', error);
      toast.error(error instanceof Error ? error.message : tToasts('removeError'));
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

      toast.success(tToasts('roleUpdateSuccess', { memberName: member.displayName, role: tRoles(newRole) }));

      // Refresh the members list
      await fetchMembers();
    } catch (error) {
      console.error('Error updating role:', error);
      toast.error(error instanceof Error ? error.message : tToasts('roleUpdateError'));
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
    return <BrandedLoading variant="inline" message={tLoading('members')} size="sm" />;
  }

  if (members.length === 0) {
    return (
      <div className="rounded-lg border border-gray-300 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter p-12 text-center shadow-sm">
        <Users className="mx-auto h-16 w-16 text-gray-300 dark:text-palette-cream/30 mb-4" />
        <h3 className="text-lg font-semibold text-gray-900 dark:text-palette-cream mb-2">{tEmpty('noMembers')}</h3>
        <p className="text-sm text-gray-500 dark:text-palette-cream/70">
          {tEmpty('noMembersDescription')}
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
      return date.toLocaleDateString(locale, { 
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
      <div className="rounded-lg border border-gray-300 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter shadow-sm overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="border-gray-300 dark:border-palette-cream/10 bg-gray-50/50 dark:bg-palette-dark-lighter/50 hover:bg-gray-50/50 dark:hover:bg-palette-dark-lighter/70">
              <TableHead className="font-semibold text-gray-900 dark:text-palette-cream">{t('member')}</TableHead>
              <TableHead className="font-semibold text-gray-900 dark:text-palette-cream">{t('role')}</TableHead>
              <TableHead className="font-semibold text-gray-900 dark:text-palette-cream">{t('joined')}</TableHead>
              <TableHead className="w-[70px]"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {members.map((member) => (
              <TableRow 
                key={member.userId} 
                className="border-gray-300 dark:border-palette-cream/10 hover:bg-gray-50 dark:hover:bg-palette-dark transition-colors duration-200"
              >
                <TableCell className="py-4">
                  <div className="flex items-center gap-3">
                    <div className="relative">
                      <div className="absolute inset-0 bg-gradient-to-br from-blue-400/20 to-purple-400/20 dark:from-blue-400/10 dark:to-purple-400/10 rounded-full blur-sm opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
                      <Avatar className="h-10 w-10 relative border-2 border-white dark:border-card shadow-md">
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
                      <div className="font-semibold text-gray-900 dark:text-palette-cream flex items-center gap-2">
                        {member.displayName}
                        {member.userId === currentUserId && (
                          <span className="text-xs px-2 py-0.5 bg-palette-orange/20 dark:bg-palette-orange/30 text-palette-navy dark:text-palette-orange rounded-full font-medium">
                            {t('you')}
                          </span>
                        )}
                      </div>
                      <div className="text-sm text-gray-500 dark:text-palette-cream/70">{member.email}</div>
                    </div>
                  </div>
                </TableCell>
                <TableCell className="py-4">
                  <Badge 
                    variant={getRoleBadgeVariant(member.role)} 
                    className={`flex items-center gap-1.5 w-fit ${
                      member.role === 'owner' 
                        ? 'bg-gradient-to-r from-palette-orange to-palette-orange/80 dark:from-palette-orange dark:to-palette-orange/80 text-white dark:text-white border-0 shadow-sm' 
                        : member.role === 'admin'
                        ? 'bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                        : 'bg-gray-100 dark:bg-muted text-gray-700 dark:text-palette-cream/70 border-gray-200 dark:border-palette-cream/10'
                    }`}
                  >
                    {getRoleIcon(member.role)}
                    {tRoles(member.role)}
                  </Badge>
                </TableCell>
                <TableCell className="py-4 text-sm text-gray-600 dark:text-palette-cream/70">
                  {formatDate(member.addedAt)}
                </TableCell>
                <TableCell className="py-4">
                  {(canManageMember(member) || canRemoveSelf(member)) && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" className="h-8 w-8 p-0 hover:bg-gray-100 dark:hover:bg-muted">
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10 shadow-lg">
                        <DropdownMenuLabel className="text-gray-900 dark:text-palette-cream">{t('actions')}</DropdownMenuLabel>
                        {canManageMember(member) && currentUserRole === 'owner' && (
                          <>
                            <DropdownMenuSeparator className="bg-gray-200 dark:bg-border" />
                            <DropdownMenuItem onClick={() => handleChangeRole(member, 'admin')} className="text-gray-900 dark:text-palette-cream">
                              {tActions('promoteToAdmin')}
                            </DropdownMenuItem>
                            {member.role === 'admin' && (
                              <DropdownMenuItem onClick={() => handleChangeRole(member, 'member')} className="text-gray-900 dark:text-palette-cream">
                                {tActions('changeToMember')}
                              </DropdownMenuItem>
                            )}
                          </>
                        )}
                        {(canManageMember(member) || canRemoveSelf(member)) && (
                          <>
                            <DropdownMenuSeparator className="bg-gray-200 dark:bg-border" />
                            <DropdownMenuItem
                              onClick={() => setMemberToRemove(member)}
                              className="text-red-600 dark:text-red-400 focus:text-red-600 dark:focus:text-red-400 focus:bg-red-50 dark:focus:bg-red-950/20"
                            >
                              <Trash2 className="mr-2 h-4 w-4" />
                              {member.userId === currentUserId ? tActions('leaveWorkspace') : tActions('removeMember')}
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
        <AlertDialogContent className="bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10 shadow-xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-lg font-semibold text-gray-900 dark:text-palette-cream">
              {memberToRemove?.userId === currentUserId ? tDialog('leaveTitle') : tDialog('removeTitle')}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-gray-600 dark:text-palette-cream/70">
              {memberToRemove?.userId === currentUserId
                ? tDialog('leaveDescription')
                : tDialog('removeDescription', { memberName: memberToRemove?.displayName || '' })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removing} className="border-gray-300 dark:border-palette-cream/10 hover:bg-gray-50 dark:hover:bg-muted">
              {tDialog('cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => memberToRemove && handleRemoveMember(memberToRemove)}
              disabled={removing}
              className="bg-red-600 hover:bg-red-700 dark:bg-red-600 dark:hover:bg-red-700 text-white"
            >
              {removing ? tDialog('removing') : memberToRemove?.userId === currentUserId ? tDialog('leave') : tDialog('remove')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

