'use client'

import React, { useState, useEffect, useCallback } from 'react';
import Image from 'next/image';
import { useAuth } from '@/components/auth/auth-context';
import { SocialConnectionCard } from '@/components/ui/social-connection-card';
import { db } from '@/lib/firebase';
import { collection, query, where, getDocs, doc, updateDoc } from 'firebase/firestore';
import { toast } from 'sonner';
import type { SocialAccount } from '@/types/database';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Trash2 } from 'lucide-react';

interface SocialConnectionsSettingsProps {
  projectId: string;
  currentConnections: {
    linkedin?: boolean;
    x?: boolean;
    youtube?: boolean;
  };
  selectedAccounts?: {
    linkedin?: string[];
    x?: string[];
    youtube?: string[];
  };
}

export function SocialConnectionsSettings({
  projectId,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  currentConnections: _currentConnections,
  selectedAccounts: initialSelectedAccounts,
}: SocialConnectionsSettingsProps) {
  const { user } = useAuth();
  const [accounts, setAccounts] = useState<{
    linkedin: SocialAccount[];
    x: SocialAccount[];
    youtube: SocialAccount[];
  }>({
    linkedin: [],
    x: [],
    youtube: [],
  });
  const [selectedAccounts, setSelectedAccounts] = useState<{
    linkedin: string[];
    x: string[];
    youtube: string[];
  }>({
    linkedin: initialSelectedAccounts?.linkedin || [],
    x: initialSelectedAccounts?.x || [],
    youtube: initialSelectedAccounts?.youtube || [],
  });
  const [loading, setLoading] = useState(true);

  const loadSocialAccounts = useCallback(async () => {
    if (!user?.uid) return;

    try {
      const accountsRef = collection(db, 'social_accounts');
      const q = query(
        accountsRef,
        where('ownerId', '==', user.uid),
        where('isActive', '==', true)
      );
      const snapshot = await getDocs(q);

      const accountsData: {
        linkedin: SocialAccount[];
        x: SocialAccount[];
        youtube: SocialAccount[];
      } = {
        linkedin: [],
        x: [],
        youtube: [],
      };

      snapshot.docs.forEach((docSnap) => {
        const data = docSnap.data();
        const account = {
          id: docSnap.id,
          ...data,
          connectedAt: data.connectedAt?.toDate(),
          lastSyncAt: data.lastSyncAt?.toDate(),
          expiresAt: data.expiresAt?.toDate(),
        } as SocialAccount;
        
        if (data.platform === 'linkedin' || data.platform === 'x' || data.platform === 'youtube') {
          const platform = data.platform as 'linkedin' | 'x' | 'youtube';
          accountsData[platform].push(account);
        }
      });

      setAccounts(accountsData);

      // Auto-select X accounts if they exist but aren't selected yet
      // X has a one-account-per-user policy, so we auto-select it
      if (accountsData.x.length > 0 && selectedAccounts.x.length === 0) {
        const xAccountIds = accountsData.x.map(acc => acc.id);
        const newSelectedAccounts = {
          ...selectedAccounts,
          x: xAccountIds,
        };
        setSelectedAccounts(newSelectedAccounts);
        
        // Save to project settings
        try {
          const projectRef = doc(db, 'projects', projectId);
          await updateDoc(projectRef, {
            'settings.selectedSocialAccounts.x': xAccountIds,
            updatedAt: new Date(),
          });
        } catch (error) {
          console.error('Error auto-selecting X account:', error);
        }
      }
    } catch (error) {
      console.error('Error loading social accounts:', error);
    } finally {
      setLoading(false);
    }
  }, [user?.uid, projectId, selectedAccounts]);

  useEffect(() => {
    loadSocialAccounts();
  }, [loadSocialAccounts, projectId]);

  const handleConnect = async (platform: 'linkedin' | 'x' | 'youtube') => {
    if (!user?.uid) {
      toast.error('You must be logged in to connect social accounts');
      return;
    }

    if (platform === 'linkedin') {
      // Redirect to LinkedIn OAuth
      const authUrl = `/api/auth/linkedin?projectId=${projectId}&userId=${user.uid}`;
      window.location.href = authUrl;
    } else if (platform === 'x') {
      // Redirect to X OAuth
      const authUrl = `/api/auth/x?projectId=${projectId}&userId=${user.uid}`;
      window.location.href = authUrl;
    } else if (platform === 'youtube') {
      // TODO: Implement YouTube OAuth
      toast.info('YouTube connection coming soon!');
    }
  };

  const handleAccountSelection = async (platform: 'linkedin' | 'x' | 'youtube', accountId: string, checked: boolean) => {
    const newSelectedAccounts = { ...selectedAccounts };
    
    if (checked) {
      if (!newSelectedAccounts[platform].includes(accountId)) {
        newSelectedAccounts[platform] = [...newSelectedAccounts[platform], accountId];
      }
    } else {
      newSelectedAccounts[platform] = newSelectedAccounts[platform].filter(id => id !== accountId);
    }

    setSelectedAccounts(newSelectedAccounts);

    // Save to project settings
    try {
      const projectRef = doc(db, 'projects', projectId);
      await updateDoc(projectRef, {
        'settings.selectedSocialAccounts': newSelectedAccounts,
        updatedAt: new Date(),
      });
      toast.success('Account selection updated');
    } catch (error) {
      console.error('Error updating account selection:', error);
      toast.error('Failed to update account selection');
    }
  };

  const handleDisconnectAccount = async (accountId: string, accountName: string, platform: 'linkedin' | 'x' | 'youtube') => {
    if (!confirm(`Are you sure you want to disconnect ${accountName}?`)) {
      return;
    }

    try {
      // Delete the account from Firestore
      const accountRef = doc(db, 'social_accounts', accountId);
      await updateDoc(accountRef, {
        isActive: false,
        updatedAt: new Date(),
      });

      // Remove from local state
      setAccounts(prev => ({
        ...prev,
        [platform]: prev[platform].filter(acc => acc.id !== accountId),
      }));

      // Remove from selected accounts
      const newSelectedAccounts = {
        ...selectedAccounts,
        [platform]: selectedAccounts[platform].filter(id => id !== accountId),
      };
      setSelectedAccounts(newSelectedAccounts);

      // Update project settings
      const projectRef = doc(db, 'projects', projectId);
      await updateDoc(projectRef, {
        'settings.selectedSocialAccounts': newSelectedAccounts,
        updatedAt: new Date(),
      });

      toast.success(`${accountName} disconnected successfully`);
    } catch (error) {
      console.error('Error disconnecting account:', error);
      toast.error('Failed to disconnect account');
    }
  };


  if (loading) {
    return (
      <div className="flex justify-center py-8">
        <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  const renderAccountsList = (platform: 'linkedin' | 'x' | 'youtube', platformAccounts: SocialAccount[]) => {
    if (platformAccounts.length === 0) return null;

    // For X, do not render selection UI – one account per email policy
    if (platform === 'x') return null;

    return (
      <div className="mt-4 space-y-2 pl-4 border-l-2 border-gray-200">
        <p className="text-sm font-medium text-gray-700 mb-3">
          Select accounts to post from:
        </p>
        {platformAccounts.map((account) => (
          <div
            key={account.id}
            className="flex items-center gap-3 p-3 rounded-md border border-gray-200 bg-white hover:bg-gray-50 transition-colors"
          >
            <Checkbox
              id={`account-${account.id}`}
              checked={selectedAccounts[platform].includes(account.id)}
              onCheckedChange={(checked) => 
                handleAccountSelection(platform, account.id, checked as boolean)
              }
            />
            <Label
              htmlFor={`account-${account.id}`}
              className="flex-1 flex items-center gap-3 cursor-pointer"
            >
              {account.profileImageUrl && (
                <Image
                  src={account.profileImageUrl}
                  alt={account.accountName}
                  width={32}
                  height={32}
                  className="w-8 h-8 rounded-full"
                />
              )}
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-gray-900">{account.accountName}</span>
                  {account.accountType === 'organization' && (
                    <Badge variant="secondary" className="text-xs">Company</Badge>
                  )}
                </div>
                <span className="text-sm text-gray-500">{account.accountHandle}</span>
              </div>
            </Label>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => handleDisconnectAccount(account.id, account.accountName, platform)}
              className="text-red-600 hover:text-red-700 hover:bg-red-50"
            >
              <Trash2 className="w-4 h-4" />
            </Button>
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-lg font-semibold mb-2">Social Media Connections</h3>
        <p className="text-sm text-gray-600 mb-4">
          Connect your social media accounts and select which ones to use for this project
        </p>
      </div>

      <div className="flex flex-col gap-4">
        {/* LinkedIn */}
        <div>
          <SocialConnectionCard
            platform="linkedin"
            isConnected={accounts.linkedin.length > 0}
            onConnect={() => handleConnect('linkedin')}
            accountName={accounts.linkedin.length > 0 ? `${accounts.linkedin.length} account(s) connected` : undefined}
            accountHandle={accounts.linkedin.length > 0 ? 'Click to manage accounts' : undefined}
            profileImageUrl={accounts.linkedin[0]?.profileImageUrl}
          />
          {renderAccountsList('linkedin', accounts.linkedin)}
        </div>

        {/* X */}
        <div>
          <SocialConnectionCard
            platform="x"
            isConnected={accounts.x.length > 0}
            onConnect={() => handleConnect('x')}
            accountName={accounts.x[0]?.accountName}
            accountHandle={accounts.x[0]?.accountHandle}
            profileImageUrl={accounts.x[0]?.profileImageUrl}
          />
          {/* No account selection for X */}
        </div>

        {/* YouTube */}
        <div>
          <SocialConnectionCard
            platform="youtube"
            isConnected={accounts.youtube.length > 0}
            onConnect={() => handleConnect('youtube')}
            accountName={accounts.youtube.length > 0 ? `${accounts.youtube.length} account(s) connected` : undefined}
            accountHandle={accounts.youtube.length > 0 ? 'Click to manage accounts' : undefined}
            profileImageUrl={accounts.youtube[0]?.profileImageUrl}
          />
          {renderAccountsList('youtube', accounts.youtube)}
        </div>
      </div>
    </div>
  );
}
