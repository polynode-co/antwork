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
      <div className="flex items-center justify-center py-12">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 border-4 border-palette-gold border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-gray-500">Loading pending invitations...</p>
        </div>
      </div>
    );
  }

  if (invitations.length === 0) {
    return (
      <div className="rounded-lg border border-gray-300 bg-white p-12 text-center shadow-sm">
        <Mail className="mx-auto h-16 w-16 text-gray-300 mb-4" />
        <h3 className="text-lg font-semibold text-gray-900 mb-2">No pending invitations</h3>
        <p className="text-sm text-gray-500">
          All invitations have been accepted or declined.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-gray-300 bg-white shadow-sm overflow-hidden">
      <Table>
        <TableHeader>
          <TableRow className="border-gray-300 bg-gray-50/50 hover:bg-gray-50/50">
            <TableHead className="font-semibold text-gray-900">Email</TableHead>
            <TableHead className="font-semibold text-gray-900">Role</TableHead>
            <TableHead className="font-semibold text-gray-900">Invited By</TableHead>
            <TableHead className="font-semibold text-gray-900">Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {invitations.map((invitation) => (
            <TableRow 
              key={invitation.id} 
              className="border-gray-300 hover:bg-gradient-to-r hover:from-blue-50/50 hover:to-purple-50/50 transition-colors duration-200"
            >
              <TableCell className="py-4 font-medium text-gray-900">
                {invitation.invitedEmail}
              </TableCell>
              <TableCell className="py-4">
                <Badge 
                  variant="outline"
                  className={`${
                    invitation.role === 'admin'
                      ? 'bg-blue-100 text-blue-800 border-blue-200'
                      : 'bg-gray-100 text-gray-700 border-gray-200'
                  }`}
                >
                  {invitation.role.charAt(0).toUpperCase() + invitation.role.slice(1)}
                </Badge>
              </TableCell>
              <TableCell className="py-4 text-sm text-gray-600">
                {invitation.invitedByName}
              </TableCell>
              <TableCell className="py-4">
                <div className="flex items-center gap-2 text-sm">
                  <Clock className="h-4 w-4 text-gray-400" />
                  <span className="text-gray-600">{getTimeRemaining(invitation.expiresAt)}</span>
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

