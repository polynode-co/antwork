"use client"

import { useState, useEffect } from 'react';
import { useTranslations } from 'next-intl';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Mail, Clock } from 'lucide-react';
import { WorkspaceRole } from '@/types/database';
import { BrandedLoading } from '@/components/ui/branded-loading';

interface PendingInvitation {
  id: string;
  invitedEmail: string;
  invitedByName: string;
  role: WorkspaceRole;
  createdAt: string;
  expiresAt: string;
  status: string;
}

interface PendingInvitationsProps {
  workspaceId: string;
  refreshTrigger?: number;
}

export function PendingInvitations({ workspaceId, refreshTrigger }: PendingInvitationsProps) {
  const t = useTranslations('team.invitations');
  const tTable = useTranslations('team.table');
  const tRoles = useTranslations('team.roles');
  const tEmpty = useTranslations('team.empty');
  const tLoading = useTranslations('team.loadingMessages');
  
  const [invitations, setInvitations] = useState<PendingInvitation[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchInvitations = async () => {
      try {
        setLoading(true);
        const { getAuth } = await import('firebase/auth');
        const auth = getAuth();
        const token = await auth.currentUser?.getIdToken();

        if (!token) {
          return;
        }

        const response = await fetch(`/api/workspace/${workspaceId}/invitations/list`, {
          headers: {
            'Authorization': `Bearer ${token}`,
          },
        });

        const data = await response.json();

        if (response.ok) {
          // Only show pending invitations
          const pending = data.invitations.filter((inv: PendingInvitation) => inv.status === 'pending');
          setInvitations(pending);
        }
      } catch (error) {
        console.error('Error fetching invitations:', error);
      } finally {
        setLoading(false);
      }
    };

    fetchInvitations();
  }, [workspaceId, refreshTrigger]);

  const getTimeRemaining = (expiresAt: string) => {
    const now = new Date();
    const expires = new Date(expiresAt);
    const diffMs = expires.getTime() - now.getTime();
    const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

    if (diffDays < 0) return t('expired');
    if (diffDays === 0) return t('expiresToday');
    if (diffDays === 1) return t('expiresTomorrow');
    return t('expiresInDays', { count: diffDays });
  };

  if (loading) {
    return <BrandedLoading variant="inline" message={tLoading('invitations')} size="sm" />;
  }

  if (invitations.length === 0) {
    return (
      <div className="rounded-lg border border-gray-300 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter p-12 text-center shadow-sm">
        <Mail className="mx-auto h-16 w-16 text-gray-300 dark:text-palette-cream/30 mb-4" />
        <h3 className="text-lg font-semibold text-gray-900 dark:text-palette-cream mb-2">{tEmpty('noInvitations')}</h3>
        <p className="text-sm text-gray-500 dark:text-palette-cream/70">
          {tEmpty('noInvitationsDescription')}
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-gray-300 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter shadow-sm overflow-hidden">
      <Table>
        <TableHeader>
          <TableRow className="border-gray-300 dark:border-palette-cream/10 bg-gray-50/50 dark:bg-palette-dark-lighter/50 hover:bg-gray-50/50 dark:hover:bg-palette-dark-lighter/70">
            <TableHead className="font-semibold text-gray-900 dark:text-palette-cream">{t('email')}</TableHead>
            <TableHead className="font-semibold text-gray-900 dark:text-palette-cream">{tTable('role')}</TableHead>
            <TableHead className="font-semibold text-gray-900 dark:text-palette-cream">{t('invitedBy')}</TableHead>
            <TableHead className="font-semibold text-gray-900 dark:text-palette-cream">{t('status')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {invitations.map((invitation) => (
            <TableRow 
              key={invitation.id} 
              className="border-gray-300 dark:border-palette-cream/10 hover:bg-gradient-to-r hover:from-blue-50/50 hover:to-purple-50/50 dark:hover:from-blue-950/20 dark:hover:to-purple-950/20 transition-colors duration-200"
            >
              <TableCell className="py-4 font-medium text-gray-900 dark:text-palette-cream">
                {invitation.invitedEmail}
              </TableCell>
              <TableCell className="py-4">
                <Badge 
                  variant="outline"
                  className={`${
                    invitation.role === 'admin'
                      ? 'bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                      : 'bg-gray-100 dark:bg-muted text-gray-700 dark:text-palette-cream/70 border-gray-200 dark:border-palette-cream/10'
                  }`}
                >
                  {tRoles(invitation.role)}
                </Badge>
              </TableCell>
              <TableCell className="py-4 text-sm text-gray-600 dark:text-palette-cream/70">
                {invitation.invitedByName}
              </TableCell>
              <TableCell className="py-4">
                <div className="flex items-center gap-2 text-sm">
                  <Clock className="h-4 w-4 text-gray-400 dark:text-palette-cream/70" />
                  <span className="text-gray-600 dark:text-palette-cream/70">{getTimeRemaining(invitation.expiresAt)}</span>
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

