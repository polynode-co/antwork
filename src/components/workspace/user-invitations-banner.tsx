"use client"

import { useState, useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { useAuth } from '@/components/auth/auth-context';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { Mail, Check, X } from 'lucide-react';
import { WorkspaceInvitation } from '@/types/database';
import { db } from '@/lib/firebase';
import { collection, query, where, orderBy, getDocs } from 'firebase/firestore';
import { useRouter } from 'next/navigation';

export function UserInvitationsBanner() {
  const { user } = useAuth();
  const router = useRouter();
  const t = useTranslations('team.invitations');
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
        throw new Error(data.error || t('acceptError'));
      }

      toast.success(t('joinedSuccess'));

      // Remove from list
      setInvitations((prev) => prev.filter((inv) => inv.id !== invitationId));

      // Redirect to the accepted workspace dashboard
      setTimeout(() => {
        router.push(`/workspace/${workspaceId}/analytics`);
      }, 1000); // Small delay to show the success message
    } catch (error) {
      console.error('Error accepting invitation:', error);
      toast.error(error instanceof Error ? error.message : t('acceptError'));
    } finally {
      setProcessingIds((prev) => {
        const next = new Set(prev);
        next.delete(invitationId);
        return next;
      });
    }
  };

  if (loading) {
    return null;
  }

  if (invitations.length === 0) {
    return null;
  }

  return (
    <div className="space-y-4">
      {invitations.map((invitation) => (
        <div key={invitation.id} className="border border-gray-200 dark:border-palette-cream/10 rounded-lg p-4 bg-gray-50 dark:bg-muted/50">
          <div className="flex items-start gap-3 mb-3">
            <div className="rounded-full bg-blue-100 dark:bg-blue-900/30 p-2 flex-shrink-0">
              <Mail className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-palette-cream">{t('bannerTitle')}</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t('invitedToJoin', { inviter: invitation.invitedByName, workspace: invitation.workspaceName })}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              onClick={() => handleAccept(invitation.id, invitation.workspaceId)}
              disabled={processingIds.has(invitation.id)}
              className="h-8 text-xs"
            >
              <Check className="mr-1 h-3 w-3" />
              {processingIds.has(invitation.id) ? t('accepting') : t('accept')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                // Simply remove from list (decline via API not necessary for now)
                setInvitations((prev) => prev.filter((inv) => inv.id !== invitation.id));
              }}
              disabled={processingIds.has(invitation.id)}
              className="h-8 text-xs"
            >
              <X className="mr-1 h-3 w-3" />
              {t('dismiss')}
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}

