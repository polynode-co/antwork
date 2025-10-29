"use client"

import { useState, useEffect } from 'react';
import { useAuth } from '@/components/auth/auth-context';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { toast } from 'sonner';
import { Mail, Check, X } from 'lucide-react';
import { WorkspaceInvitation } from '@/types/database';
import { db } from '@/lib/firebase';
import { collection, query, where, orderBy, getDocs } from 'firebase/firestore';

export function UserInvitationsBanner() {
  const { user } = useAuth();
  const [invitations, setInvitations] = useState<WorkspaceInvitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [processingIds, setProcessingIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    const fetchInvitations = async () => {
      if (!user || !user.email) {
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        
        // Query Firestore directly for invitations for this user's email
        const invitationsRef = collection(db, 'workspace_invitations');
        const q = query(
          invitationsRef,
          where('invitedEmail', '==', user.email.toLowerCase()),
          where('status', '==', 'pending'),
          orderBy('createdAt', 'desc')
        );

        const snapshot = await getDocs(q);
        const invitationsList = snapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data(),
        })) as WorkspaceInvitation[];

        setInvitations(invitationsList);
      } catch (error) {
        console.error('Error fetching invitations:', error);
      } finally {
        setLoading(false);
      }
    };

    fetchInvitations();
  }, [user]);

  const handleAccept = async (invitationId: string, workspaceId: string) => {
    setProcessingIds((prev) => new Set(prev).add(invitationId));

    try {
      const { getAuth } = await import('firebase/auth');
      const auth = getAuth();
      const token = await auth.currentUser?.getIdToken();

      if (!token) {
        throw new Error('Not authenticated');
      }

      // Use the workspace-specific accept endpoint
      const response = await fetch(`/api/workspace/${workspaceId}/invitations/accept`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({ invitationId }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to accept invitation');
      }

      toast.success('You have joined the workspace!');

      // Remove from list
      setInvitations((prev) => prev.filter((inv) => inv.id !== invitationId));

      // Refresh the page to load the new workspace
      window.location.reload();
    } catch (error) {
      console.error('Error accepting invitation:', error);
      toast.error(error instanceof Error ? error.message : 'Failed to accept invitation');
    } finally {
      setProcessingIds((prev) => {
        const next = new Set(prev);
        next.delete(invitationId);
        return next;
      });
    }
  };

  if (loading || invitations.length === 0) {
    return null;
  }

  return (
    <div className="space-y-3">
      {invitations.map((invitation) => (
        <Card key={invitation.id} className="bg-white border-gray-200">
          <CardHeader className="pb-3">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <div className="rounded-full bg-blue-100 p-2">
                  <Mail className="h-5 w-5 text-blue-600" />
                </div>
                <div>
                  <CardTitle className="text-base">Workspace Invitation</CardTitle>
                  <CardDescription>
                    {invitation.invitedByName} invited you to join {invitation.workspaceName}
                  </CardDescription>
                </div>
              </div>
            </div>
          </CardHeader>
          <CardContent className="pt-0">
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                onClick={() => handleAccept(invitation.id, invitation.workspaceId)}
                disabled={processingIds.has(invitation.id)}
              >
                <Check className="mr-2 h-4 w-4" />
                {processingIds.has(invitation.id) ? 'Accepting...' : 'Accept'}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  // Simply remove from list (decline via API not necessary for now)
                  setInvitations((prev) => prev.filter((inv) => inv.id !== invitation.id));
                }}
                disabled={processingIds.has(invitation.id)}
                className="border-gray-200"
              >
                <X className="mr-2 h-4 w-4" />
                Dismiss
              </Button>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

