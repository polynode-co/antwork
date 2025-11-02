'use client'

import React, { useState, useEffect, useCallback } from 'react';
import Image from 'next/image';
import { useAuth } from '@/components/auth/auth-context';
import { SocialConnectionCard } from '@/components/ui/social-connection-card';
import { db } from '@/lib/firebase';
import { collection, query, where, getDocs, doc, updateDoc, getDoc } from 'firebase/firestore';
import { toast } from 'sonner';
import type { SocialAccount } from '@/types/database';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Trash2 } from 'lucide-react';
import { FORM_STYLES } from '@/components/forms/shared/form-styles';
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

interface SocialConnectionsSettingsProps {
  workspaceId: string;
  currentConnections: {
    linkedin?: boolean;
    x?: boolean;
    facebook?: boolean;
    threads?: boolean;
    youtube?: boolean;
    instagram?: boolean;
    reddit?: boolean;
    tiktok?: boolean;
    pinterest?: boolean;
    discord?: boolean;
  };
  selectedAccounts?: {
    linkedin?: string[];
    x?: string[];
    facebook?: string[];
    threads?: string[];
    youtube?: string[];
    instagram?: string[];
    reddit?: string[];
    tiktok?: string[];
    pinterest?: string[];
    discord?: string[];
  };
}

export function SocialConnectionsSettings({
  workspaceId,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  currentConnections: _currentConnections,
  selectedAccounts: initialSelectedAccounts,
}: SocialConnectionsSettingsProps) {
  const { user } = useAuth();
  const [accounts, setAccounts] = useState<{
    linkedin: SocialAccount[];
    x: SocialAccount[];
    facebook: SocialAccount[];
    threads: SocialAccount[];
    youtube: SocialAccount[];
    instagram: SocialAccount[];
    reddit: SocialAccount[];
    tiktok: SocialAccount[];
    pinterest: SocialAccount[];
    discord: SocialAccount[];
  }>({
    linkedin: [],
    x: [],
    facebook: [],
    threads: [],
    youtube: [],
    instagram: [],
    reddit: [],
    tiktok: [],
    pinterest: [],
    discord: [],
  });
  const [selectedAccounts, setSelectedAccounts] = useState<{
    linkedin: string[];
    x: string[];
    facebook: string[];
    threads: string[];
    youtube: string[];
    instagram: string[];
    reddit: string[];
    tiktok: string[];
    pinterest: string[];
    discord: string[];
  }>({
    linkedin: initialSelectedAccounts?.linkedin || [],
    x: initialSelectedAccounts?.x || [],
    facebook: initialSelectedAccounts?.facebook || [],
    threads: initialSelectedAccounts?.threads || [],
    youtube: initialSelectedAccounts?.youtube || [],
    instagram: initialSelectedAccounts?.instagram || [],
    reddit: initialSelectedAccounts?.reddit || [],
    tiktok: initialSelectedAccounts?.tiktok || [],
    pinterest: initialSelectedAccounts?.pinterest || [],
    discord: initialSelectedAccounts?.discord || [],
  });
  const [loading, setLoading] = useState(true);
  const [disconnectDialogOpen, setDisconnectDialogOpen] = useState(false);
  const [pendingDisconnect, setPendingDisconnect] = useState<{
    accountId: string;
    accountName: string;
    platform: 'linkedin' | 'x' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'reddit' | 'tiktok' | 'pinterest' | 'discord';
  } | null>(null);

  const loadSocialAccounts = useCallback(async () => {
    if (!user?.uid) return;

    try {
      setLoading(true);

      // Load social accounts
      const accountsRef = collection(db, 'social_accounts');
      const q = query(
        accountsRef,
        where('workspaceId', '==', workspaceId),
        where('ownerId', '==', user.uid),
        where('isActive', '==', true)
      );
      const snapshot = await getDocs(q);

      const accountsData: {
        linkedin: SocialAccount[];
        x: SocialAccount[];
        facebook: SocialAccount[];
        threads: SocialAccount[];
        youtube: SocialAccount[];
        instagram: SocialAccount[];
        reddit: SocialAccount[];
        tiktok: SocialAccount[];
        pinterest: SocialAccount[];
        discord: SocialAccount[];
      } = {
        linkedin: [],
        x: [],
        facebook: [],
        threads: [],
        youtube: [],
        instagram: [],
        reddit: [],
        tiktok: [],
        pinterest: [],
        discord: [],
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
        
        if (data.platform === 'linkedin' || data.platform === 'x' || data.platform === 'facebook' || data.platform === 'threads' || data.platform === 'youtube' || data.platform === 'instagram' || data.platform === 'reddit' || data.platform === 'tiktok' || data.platform === 'pinterest' || data.platform === 'discord') {
          const platform = data.platform as 'linkedin' | 'x' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'reddit' | 'tiktok' | 'pinterest' | 'discord';
          accountsData[platform].push(account);
        }
      });

      setAccounts(accountsData);

      // Load saved selections from workspace settings
      const workspaceRef = doc(db, 'workspaces', workspaceId);
      const workspaceSnap = await getDoc(workspaceRef);
      
      if (workspaceSnap.exists()) {
        const workspaceData = workspaceSnap.data();
        const savedSelections = workspaceData.settings?.selectedSocialAccounts || {};
        
        const newSelectedAccounts = {
          linkedin: savedSelections.linkedin || [],
          x: savedSelections.x || [],
          facebook: savedSelections.facebook || [],
          threads: savedSelections.threads || [],
          youtube: savedSelections.youtube || [],
          instagram: savedSelections.instagram || [],
          reddit: savedSelections.reddit || [],
          tiktok: savedSelections.tiktok || [],
          pinterest: savedSelections.pinterest || [],
          discord: savedSelections.discord || [],
        };

        // Clean up stale account IDs and auto-select single-account platforms
        let needsAutoSave = false;
        
        // Clean up X accounts - remove stale IDs and auto-select if needed
        if (accountsData.x.length > 0) {
          const validXIds = newSelectedAccounts.x.filter((id: string) => 
            accountsData.x.some(acc => acc.id === id)
          );
          if (validXIds.length === 0) {
            // No valid selections, auto-select all X accounts
            newSelectedAccounts.x = accountsData.x.map(acc => acc.id);
            needsAutoSave = true;
          } else if (validXIds.length !== newSelectedAccounts.x.length) {
            // Some stale IDs found, clean them up
            newSelectedAccounts.x = validXIds;
            needsAutoSave = true;
          }
        } else {
          // No X accounts, clear selection
          if (newSelectedAccounts.x.length > 0) {
            newSelectedAccounts.x = [];
            needsAutoSave = true;
          }
        }

        // Clean up Threads accounts - remove stale IDs and auto-select if needed
        if (accountsData.threads.length > 0) {
          const validThreadsIds = newSelectedAccounts.threads.filter((id: string) => 
            accountsData.threads.some(acc => acc.id === id)
          );
          if (validThreadsIds.length === 0) {
            // No valid selections, auto-select all Threads accounts
            newSelectedAccounts.threads = accountsData.threads.map(acc => acc.id);
            needsAutoSave = true;
          } else if (validThreadsIds.length !== newSelectedAccounts.threads.length) {
            // Some stale IDs found, clean them up
            newSelectedAccounts.threads = validThreadsIds;
            needsAutoSave = true;
          }
        } else {
          // No Threads accounts, clear selection
          if (newSelectedAccounts.threads.length > 0) {
            newSelectedAccounts.threads = [];
            needsAutoSave = true;
          }
        }

        // Clean up LinkedIn accounts - remove stale IDs
        if (accountsData.linkedin.length > 0) {
          const validLinkedInIds = newSelectedAccounts.linkedin.filter((id: string) => 
            accountsData.linkedin.some(acc => acc.id === id)
          );
          if (validLinkedInIds.length !== newSelectedAccounts.linkedin.length) {
            newSelectedAccounts.linkedin = validLinkedInIds;
            needsAutoSave = true;
          }
        } else {
          if (newSelectedAccounts.linkedin.length > 0) {
            newSelectedAccounts.linkedin = [];
            needsAutoSave = true;
          }
        }

        // Clean up Facebook accounts - remove stale IDs
        if (accountsData.facebook.length > 0) {
          const validFacebookIds = newSelectedAccounts.facebook.filter((id: string) => 
            accountsData.facebook.some(acc => acc.id === id)
          );
          if (validFacebookIds.length !== newSelectedAccounts.facebook.length) {
            newSelectedAccounts.facebook = validFacebookIds;
            needsAutoSave = true;
          }
        } else {
          if (newSelectedAccounts.facebook.length > 0) {
            newSelectedAccounts.facebook = [];
            needsAutoSave = true;
          }
        }

        // Clean up YouTube accounts - remove stale IDs and auto-select if needed
        if (accountsData.youtube.length > 0) {
          const validYouTubeIds = newSelectedAccounts.youtube.filter((id: string) => 
            accountsData.youtube.some(acc => acc.id === id)
          );
          if (validYouTubeIds.length === 0) {
            // No valid selections, auto-select all YouTube accounts
            newSelectedAccounts.youtube = accountsData.youtube.map(acc => acc.id);
            needsAutoSave = true;
          } else if (validYouTubeIds.length !== newSelectedAccounts.youtube.length) {
            // Some stale IDs found, clean them up
            newSelectedAccounts.youtube = validYouTubeIds;
            needsAutoSave = true;
          }
        } else {
          // No YouTube accounts, clear selection
          if (newSelectedAccounts.youtube.length > 0) {
            newSelectedAccounts.youtube = [];
            needsAutoSave = true;
          }
        }

        // Clean up Instagram accounts - remove stale IDs and auto-select if needed
        if (accountsData.instagram.length > 0) {
          const validInstagramIds = newSelectedAccounts.instagram.filter((id: string) => 
            accountsData.instagram.some(acc => acc.id === id)
          );
          if (validInstagramIds.length === 0) {
            // No valid selections, auto-select all Instagram accounts
            newSelectedAccounts.instagram = accountsData.instagram.map(acc => acc.id);
            needsAutoSave = true;
          } else if (validInstagramIds.length !== newSelectedAccounts.instagram.length) {
            // Some stale IDs found, clean them up
            newSelectedAccounts.instagram = validInstagramIds;
            needsAutoSave = true;
          }
        } else {
          // No Instagram accounts, clear selection
          if (newSelectedAccounts.instagram.length > 0) {
            newSelectedAccounts.instagram = [];
            needsAutoSave = true;
          }
        }

        // Clean up TikTok accounts - remove stale IDs and auto-select if needed
        if (accountsData.tiktok.length > 0) {
          const validTikTokIds = newSelectedAccounts.tiktok.filter((id: string) => 
            accountsData.tiktok.some(acc => acc.id === id)
          );
          if (validTikTokIds.length === 0) {
            // No valid selections, auto-select all TikTok accounts
            newSelectedAccounts.tiktok = accountsData.tiktok.map(acc => acc.id);
            needsAutoSave = true;
          } else if (validTikTokIds.length !== newSelectedAccounts.tiktok.length) {
            // Some stale IDs found, clean them up
            newSelectedAccounts.tiktok = validTikTokIds;
            needsAutoSave = true;
          }
        } else {
          // No TikTok accounts, clear selection
          if (newSelectedAccounts.tiktok.length > 0) {
            newSelectedAccounts.tiktok = [];
            needsAutoSave = true;
          }
        }

        // Clean up Pinterest accounts - remove stale IDs and auto-select if needed
        if (accountsData.pinterest.length > 0) {
          const validPinterestIds = newSelectedAccounts.pinterest.filter((id: string) => 
            accountsData.pinterest.some(acc => acc.id === id)
          );
          if (validPinterestIds.length === 0) {
            // No valid selections, auto-select all Pinterest accounts
            newSelectedAccounts.pinterest = accountsData.pinterest.map(acc => acc.id);
            needsAutoSave = true;
          } else if (validPinterestIds.length !== newSelectedAccounts.pinterest.length) {
            // Some stale IDs found, clean them up
            newSelectedAccounts.pinterest = validPinterestIds;
            needsAutoSave = true;
          }
        } else {
          // No Pinterest accounts, clear selection
          if (newSelectedAccounts.pinterest.length > 0) {
            newSelectedAccounts.pinterest = [];
            needsAutoSave = true;
          }
        }

        console.log('🧹 Account cleanup completed:', {
          originalSelections: savedSelections,
          cleanedSelections: newSelectedAccounts,
          needsAutoSave
        });

        setSelectedAccounts(newSelectedAccounts);
        
        // Auto-save selections for single-account platforms
        if (needsAutoSave) {
          try {
            const workspaceRef = doc(db, 'workspaces', workspaceId);
            await updateDoc(workspaceRef, {
              'settings.selectedSocialAccounts': newSelectedAccounts,
              updatedAt: new Date(),
            });
          } catch (error) {
            console.error('Error auto-saving account selections:', error);
          }
        }
      }
    } catch (error) {
      console.error('Error loading social accounts:', error);
      toast.error('Failed to load social accounts');
    } finally {
      setLoading(false);
    }
  }, [user?.uid, workspaceId]);

  useEffect(() => {
    loadSocialAccounts();
  }, [loadSocialAccounts, workspaceId]);

  const handleConnect = async (platform: 'linkedin' | 'x' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'reddit' | 'tiktok' | 'pinterest' | 'discord') => {
    if (!user?.uid) {
      toast.error('You must be logged in to connect social accounts');
      return;
    }

    if (platform === 'linkedin') {
      // Redirect to LinkedIn OAuth with URL parameters
      const url = new URL('/api/socials/linkedin/connect', window.location.origin);
      url.searchParams.set('workspaceId', workspaceId);
      url.searchParams.set('userId', user.uid);
      
      window.location.href = url.toString();
    } else if (platform === 'x') {
      // Redirect to X OAuth with URL parameters
      const url = new URL('/api/socials/x/connect', window.location.origin);
      url.searchParams.set('workspaceId', workspaceId);
      url.searchParams.set('userId', user.uid);
      
      window.location.href = url.toString();
    } else if (platform === 'facebook') {
      // Redirect to Facebook OAuth with URL parameters
      const url = new URL('/api/socials/facebook/connect', window.location.origin);
      url.searchParams.set('workspaceId', workspaceId);
      url.searchParams.set('userId', user.uid);
      
      window.location.href = url.toString();
    } else if (platform === 'threads') {
      // Redirect to Threads OAuth with Firebase token and workspaceId
      const token = await user.getIdToken();
      const url = new URL('/api/socials/threads/connect', window.location.origin);
      url.searchParams.set('token', token);
      url.searchParams.set('workspaceId', workspaceId);
      url.searchParams.set('userId', user.uid);
      
      window.location.href = url.toString();
    } else if (platform === 'youtube') {
      // Redirect to YouTube OAuth with URL parameters
      const url = new URL('/api/socials/youtube/connect', window.location.origin);
      url.searchParams.set('workspaceId', workspaceId);
      url.searchParams.set('userId', user.uid);
      
      window.location.href = url.toString();
    } else if (platform === 'instagram') {
      // Redirect to Instagram OAuth with URL parameters
      const url = new URL('/api/socials/instagram/connect', window.location.origin);
      url.searchParams.set('workspaceId', workspaceId);
      url.searchParams.set('userId', user.uid);
      
      window.location.href = url.toString();
    } else if (platform === 'reddit') {
      // Redirect to Reddit OAuth with URL parameters
      const url = new URL('/api/socials/reddit/connect', window.location.origin);
      url.searchParams.set('workspaceId', workspaceId);
      url.searchParams.set('userId', user.uid);
      
      window.location.href = url.toString();
    } else if (platform === 'tiktok') {
      // Redirect to TikTok OAuth with URL parameters
      const url = new URL('/api/socials/tiktok/connect', window.location.origin);
      url.searchParams.set('workspaceId', workspaceId);
      url.searchParams.set('userId', user.uid);
      
      window.location.href = url.toString();
    } else if (platform === 'pinterest') {
      // Redirect to Pinterest OAuth with URL parameters
      const url = new URL('/api/socials/pinterest/connect', window.location.origin);
      url.searchParams.set('workspaceId', workspaceId);
      url.searchParams.set('userId', user.uid);
      
      window.location.href = url.toString();
    } else if (platform === 'discord') {
      // Redirect to Discord OAuth with URL parameters
      const url = new URL('/api/socials/discord/connect', window.location.origin);
      url.searchParams.set('workspaceId', workspaceId);
      url.searchParams.set('userId', user.uid);
      
      window.location.href = url.toString();
    }
  };


  const handleAccountSelection = async (platform: 'linkedin' | 'x' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'reddit' | 'tiktok' | 'pinterest' | 'discord', accountId: string, checked: boolean) => {
    const newSelectedAccounts = { ...selectedAccounts };
    
    if (checked) {
      if (!newSelectedAccounts[platform].includes(accountId)) {
        newSelectedAccounts[platform] = [...newSelectedAccounts[platform], accountId];
      }
    } else {
      newSelectedAccounts[platform] = newSelectedAccounts[platform].filter(id => id !== accountId);
    }

    setSelectedAccounts(newSelectedAccounts);
    
    // Auto-save immediately
    try {
      const workspaceRef = doc(db, 'workspaces', workspaceId);
      await updateDoc(workspaceRef, {
        'settings.selectedSocialAccounts': newSelectedAccounts,
        updatedAt: new Date(),
      });
      
    } catch (error) {
      console.error('Error saving account selection:', error);
      toast.error('Failed to save selection');
    }
  };


  const handleDisconnectAccount = (accountId: string, accountName: string, platform: 'linkedin' | 'x' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'reddit' | 'tiktok' | 'pinterest' | 'discord') => {
    setPendingDisconnect({ accountId, accountName, platform });
    setDisconnectDialogOpen(true);
  };

  const confirmDisconnect = async () => {
    if (!pendingDisconnect) return;

    const { accountId, accountName, platform } = pendingDisconnect;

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

      // Update workspace settings
      const workspaceRef = doc(db, 'workspaces', workspaceId);
      await updateDoc(workspaceRef, {
        'settings.selectedSocialAccounts': newSelectedAccounts,
        updatedAt: new Date(),
      });

      toast.success(`${accountName} disconnected successfully`);
    } catch (error) {
      console.error('Error disconnecting account:', error);
      toast.error('Failed to disconnect account');
    } finally {
      setDisconnectDialogOpen(false);
      setPendingDisconnect(null);
    }
  };

  const handleDisconnectPlatform = async (platform: 'linkedin' | 'x' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'reddit' | 'tiktok' | 'pinterest' | 'discord') => {
    const platformAccounts = accounts[platform];
    if (platformAccounts.length === 0) return;

    // For platforms with a single account (like X), disconnect that account
    if (platformAccounts.length === 1) {
      await handleDisconnectAccount(platformAccounts[0].id, platformAccounts[0].accountName, platform);
    } else {
      // For platforms with multiple accounts, show a message
      toast.info('Please disconnect individual accounts below');
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-8">
        <div className={FORM_STYLES.loadingSpinner}></div>
      </div>
    );
  }

  const renderAccountsList = (platform: 'linkedin' | 'x' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'reddit' | 'tiktok' | 'pinterest' | 'discord', platformAccounts: SocialAccount[]) => {
    if (platformAccounts.length === 0) return null;

    // For X, Threads, YouTube, Reddit, TikTok, and Pinterest, do not render selection UI – one account per connection
    // Discord can have multiple accounts (webhooks) so we allow selection
    if (platform === 'x' || platform === 'threads' || platform === 'youtube' || platform === 'reddit' || platform === 'tiktok' || platform === 'pinterest') return null;

    // All Facebook accounts are pages now
    const selectableAccounts = platformAccounts;

    if (selectableAccounts.length === 0) return null;

    return (
      <div className="mt-4 space-y-2 pl-4 border-l-2 border-gray-200">
        <p className={FORM_STYLES.labelText + " mb-3"}>
          Select accounts to post from:
        </p>
        {selectableAccounts.map((account) => (
          <div
            key={account.id}
            className={FORM_STYLES.accountCard}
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
                  {platform === 'facebook' && account.accountType === 'page' && (
                    <Badge variant="secondary" className="text-xs">Business Account</Badge>
                  )}
                </div>
                <span className={FORM_STYLES.helperText}>{account.accountHandle}</span>
              </div>
            </Label>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => handleDisconnectAccount(account.id, account.accountName, platform)}
              className={FORM_STYLES.ghostButton}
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
        <h3 className={FORM_STYLES.sectionTitle}>Social Media Connections</h3>
        <p className={FORM_STYLES.sectionDescription}>
          Connect your social media accounts and select which ones to use for this workspace
        </p>
      </div>

      <div className="flex flex-col gap-4">
        {/* LinkedIn */}
        <div>
          <SocialConnectionCard
            platform="linkedin"
            isConnected={accounts.linkedin.length > 0}
            onConnect={() => handleConnect('linkedin')}
            onDisconnect={accounts.linkedin.length > 0 ? () => handleDisconnectPlatform('linkedin') : undefined}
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
            onDisconnect={accounts.x.length > 0 ? () => handleDisconnectPlatform('x') : undefined}
            accountName={accounts.x[0]?.accountName}
            accountHandle={accounts.x[0]?.accountHandle}
            profileImageUrl={accounts.x[0]?.profileImageUrl}
          />
          {/* No account selection for X */}
        </div>

        {/* Facebook */}
        <div>
          <SocialConnectionCard
            platform="facebook"
            isConnected={accounts.facebook.length > 0}
            onConnect={() => handleConnect('facebook')}
            onDisconnect={accounts.facebook.length > 0 ? () => handleDisconnectPlatform('facebook') : undefined}
            accountName={
              accounts.facebook.length > 0 
                ? `${accounts.facebook.length} page(s) connected`
                : undefined
            }
            accountHandle={
              accounts.facebook.length > 0 
                ? `${accounts.facebook.length} page(s) • Select below`
                : undefined
            }
            profileImageUrl={accounts.facebook[0]?.profileImageUrl}
          />
          {renderAccountsList('facebook', accounts.facebook)}
        </div>

        {/* Discord */}
        <div>
          <SocialConnectionCard
            platform="discord"
            isConnected={accounts.discord.length > 0}
            onConnect={() => handleConnect('discord')}
            onDisconnect={accounts.discord.length > 0 ? () => handleDisconnectPlatform('discord') : undefined}
            accountName={accounts.discord[0]?.accountName}
            accountHandle={accounts.discord[0]?.accountHandle}
            profileImageUrl={accounts.discord[0]?.profileImageUrl}
          />
          {renderAccountsList('discord', accounts.discord)}
        </div>

        {/* YouTube */}
        <div>
          <SocialConnectionCard
            platform="youtube"
            isConnected={accounts.youtube.length > 0}
            onConnect={() => handleConnect('youtube')}
            onDisconnect={accounts.youtube.length > 0 ? () => handleDisconnectPlatform('youtube') : undefined}
            accountName={accounts.youtube[0]?.accountName}
            accountHandle={accounts.youtube[0]?.accountHandle}
            profileImageUrl={accounts.youtube[0]?.profileImageUrl}
          />
          {/* No account selection for YouTube - one account per connection */}
        </div>

        {/* Reddit */}
        <div>
          <SocialConnectionCard
            platform="reddit"
            isConnected={accounts.reddit.length > 0}
            onConnect={() => handleConnect('reddit')}
            onDisconnect={accounts.reddit.length > 0 ? () => handleDisconnectPlatform('reddit') : undefined}
            accountName={accounts.reddit[0]?.accountName}
            accountHandle={accounts.reddit[0]?.accountHandle}
            profileImageUrl={accounts.reddit[0]?.profileImageUrl}
          />
          {/* No account selection for Reddit - one account per connection */}
        </div>

        {/* TikTok */}
        <div>
          <SocialConnectionCard
            platform="tiktok"
            isConnected={accounts.tiktok.length > 0}
            onConnect={() => handleConnect('tiktok')}
            onDisconnect={accounts.tiktok.length > 0 ? () => handleDisconnectPlatform('tiktok') : undefined}
            accountName={accounts.tiktok[0]?.accountName}
            accountHandle={accounts.tiktok[0]?.accountHandle}
            profileImageUrl={accounts.tiktok[0]?.profileImageUrl}
          />
          {/* No account selection for TikTok - one account per connection */}
        </div>

        {/* Pinterest */}
        <div>
          <SocialConnectionCard
            platform="pinterest"
            isConnected={accounts.pinterest.length > 0}
            onConnect={() => handleConnect('pinterest')}
            onDisconnect={accounts.pinterest.length > 0 ? () => handleDisconnectPlatform('pinterest') : undefined}
            accountName={accounts.pinterest[0]?.accountName}
            accountHandle={accounts.pinterest[0]?.accountHandle}
            profileImageUrl={accounts.pinterest[0]?.profileImageUrl}
          />
          {/* No account selection for Pinterest - one account per connection */}
        </div>

        {/* Threads */}
        <div>
          <SocialConnectionCard
            platform="threads"
            isConnected={accounts.threads.length > 0}
            onConnect={() => handleConnect('threads')}
            onDisconnect={accounts.threads.length > 0 ? () => handleDisconnectPlatform('threads') : undefined}
            accountName={accounts.threads[0]?.accountName}
            accountHandle={accounts.threads[0]?.accountHandle}
            profileImageUrl={accounts.threads[0]?.profileImageUrl}
          />
          {/* No account selection for Threads - one account per connection */}
        </div>
      </div>

      {/* Disconnect Confirmation Dialog */}
      <AlertDialog open={disconnectDialogOpen} onOpenChange={setDisconnectDialogOpen}>
        <AlertDialogContent className="bg-palette-cream border border-gray-300">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-palette-navy font-bold">Disconnect Account</AlertDialogTitle>
            <AlertDialogDescription className="text-gray-600">
              Are you sure you want to disconnect your {pendingDisconnect?.platform === 'x' ? 'X' : pendingDisconnect?.platform === 'linkedin' ? 'LinkedIn' : pendingDisconnect?.platform === 'facebook' ? 'Facebook' : pendingDisconnect?.platform === 'threads' ? 'Threads' : pendingDisconnect?.platform === 'instagram' ? 'Instagram' : pendingDisconnect?.platform === 'reddit' ? 'Reddit' : pendingDisconnect?.platform === 'tiktok' ? 'TikTok' : pendingDisconnect?.platform === 'pinterest' ? 'Pinterest' : pendingDisconnect?.platform === 'discord' ? 'Discord' : 'YouTube'} account? 
              This will remove the connection and you&apos;ll need to reconnect to use it again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="bg-white border-gray-300 text-gray-700 hover:bg-gray-50">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction 
              onClick={confirmDisconnect} 
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              Disconnect
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
