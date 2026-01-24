"use client"

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from 'sonner';
import { WorkspaceRole } from '@/types/database';
import { CorporateButton } from '@/components/ui/corporate-button';
import { Plus } from 'lucide-react';

interface InviteMemberDialogProps {
  workspaceId: string;
  onInviteSent?: () => void;
}

export function InviteMemberDialog({ workspaceId, onInviteSent }: InviteMemberDialogProps) {
  const t = useTranslations('team.dialog');
  const tToasts = useTranslations('team.toasts');
  const tRoles = useTranslations('team.roles');
  
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<WorkspaceRole>('member');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!email.trim()) {
      toast.error(tToasts('emailRequired'));
      return;
    }

    // Validate email format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      toast.error(tToasts('emailInvalid'));
      return;
    }

    setLoading(true);

    try {
      // Get Firebase auth token
      const { getAuth } = await import('firebase/auth');
      const auth = getAuth();
      const token = await auth.currentUser?.getIdToken();

      if (!token) {
        throw new Error('Not authenticated');
      }

      const response = await fetch(`/api/workspace/${workspaceId}/invitations/send`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          invitedEmail: email.toLowerCase(),
          role,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || tToasts('inviteError'));
      }

      toast.success(tToasts('inviteSuccess'));

      setEmail('');
      setRole('member');
      setOpen(false);
      onInviteSent?.();
    } catch (error) {
      console.error('Error sending invitation:', error);
      toast.error(error instanceof Error ? error.message : tToasts('inviteError'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <CorporateButton>
          <Plus className="h-4 w-4 mr-2" />
          {t('inviteButton')}
        </CorporateButton>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[425px] bg-white dark:bg-palette-dark-lighter border-gray-200 dark:border-palette-cream/10">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle className="text-gray-900 dark:text-palette-cream">{t('inviteTitle')}</DialogTitle>
            <DialogDescription className="text-gray-600 dark:text-palette-cream/70">
              {t('inviteDescription')}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="email" className="text-gray-900 dark:text-palette-cream">{t('emailLabel')}</Label>
              <Input
                id="email"
                type="email"
                placeholder={t('emailPlaceholder')}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={loading}
                className="bg-white dark:bg-palette-dark-lighter border-gray-200 dark:border-palette-cream/10"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="role" className="text-gray-900 dark:text-palette-cream">{t('roleLabel')}</Label>
              <Select
                value={role}
                onValueChange={(value) => setRole(value as WorkspaceRole)}
                disabled={loading}
              >
                <SelectTrigger id="role" className="bg-white dark:bg-palette-dark-lighter border-gray-200 dark:border-palette-cream/10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-white dark:bg-palette-dark-lighter border-gray-200 dark:border-palette-cream/10">
                  <SelectItem value="member" className="text-gray-900 dark:text-palette-cream">{tRoles('member')}</SelectItem>
                  <SelectItem value="admin" className="text-gray-900 dark:text-palette-cream">{tRoles('admin')}</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-gray-500 dark:text-palette-cream/70">
                {role === 'admin'
                  ? t('roleDescriptionAdmin')
                  : t('roleDescriptionMember')}
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={loading}
              className="border-gray-200 dark:border-palette-cream/10"
            >
              {t('cancel')}
            </Button>
            <Button 
              type="submit" 
              disabled={loading}
              className="bg-palette-navy hover:bg-palette-navy/90 dark:bg-palette-orange dark:hover:bg-palette-orange/90 text-white"
            >
              {loading ? t('sending') : t('sendInvitation')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

