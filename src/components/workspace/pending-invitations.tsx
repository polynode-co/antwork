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
import { Badge } from '@/components/ui/badge';
import { Mail, Clock } from 'lucide-react';
import { WorkspaceRole } from '@/types/database';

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

    if (diffDays < 0) return 'Expired';
    if (diffDays === 0) return 'Expires today';
    if (diffDays === 1) return 'Expires tomorrow';
    return `Expires in ${diffDays} days`;
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-8">
        <p className="text-sm text-gray-500">Loading pending invitations...</p>
      </div>
    );
  }

  if (invitations.length === 0) {
    return (
      <div className="rounded-md border border-gray-200 bg-white p-8 text-center">
        <Mail className="mx-auto h-12 w-12 text-gray-400" />
        <h3 className="mt-4 text-sm font-semibold text-gray-900">No pending invitations</h3>
        <p className="mt-2 text-sm text-gray-500">
          All invitations have been accepted or declined.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-md border border-gray-200 bg-white">
      <Table>
        <TableHeader>
          <TableRow className="border-gray-200">
            <TableHead>Email</TableHead>
            <TableHead>Role</TableHead>
            <TableHead>Invited By</TableHead>
            <TableHead>Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {invitations.map((invitation) => (
            <TableRow key={invitation.id} className="border-gray-200">
              <TableCell className="font-medium">{invitation.invitedEmail}</TableCell>
              <TableCell>
                <Badge variant="outline">
                  {invitation.role.charAt(0).toUpperCase() + invitation.role.slice(1)}
                </Badge>
              </TableCell>
              <TableCell className="text-sm text-gray-500">
                {invitation.invitedByName}
              </TableCell>
              <TableCell>
                <div className="flex items-center gap-2 text-sm text-gray-500">
                  <Clock className="h-3 w-3" />
                  {getTimeRemaining(invitation.expiresAt)}
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

