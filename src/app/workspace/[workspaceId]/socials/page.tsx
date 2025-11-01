'use client';

import { useEffect, useState, useCallback } from 'react';
import { useSearchParams, useRouter, useParams } from 'next/navigation';
import { useWorkspace } from '@/contexts/workspace-context';
import { Button } from '@/components/ui/button';
import { Share2, RefreshCw, ArrowLeft } from 'lucide-react';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { toast } from 'sonner';
import { useAuth } from '@/components/auth/auth-context';
import { db } from '@/lib/firebase';
import { collection, query, where, getDocs, doc, updateDoc } from 'firebase/firestore';
import type { SocialAccount } from '@/types/database';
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
import { SocialIconButton } from '@/components/socials/social-icon-button';
import { ConnectedSocialAccount } from '@/components/socials/connected-social-account';

export default function SocialsPage() {
  const { currentWorkspace, loading } = useWorkspace();
  const { user } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const params = useParams();
  const workspaceId = params.workspaceId as string;
  
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [accountsLoading, setAccountsLoading] = useState(true);
  const [disconnectDialogOpen, setDisconnectDialogOpen] = useState(false);
  const [pendingDisconnect, setPendingDisconnect] = useState<{
    accountId: string;
    accountName: string;
    platform: string;
  } | null>(null);
  const [syncing, setSyncing] = useState<'facebook' | 'linkedin' | 'instagram' | null>(null);

  // Handle success and error messages from OAuth callbacks
  useEffect(() => {
    const success = searchParams.get('success');
    const error = searchParams.get('error');

    if (success) {
      switch (success) {
        case 'x_connected':
          toast.success('X (Twitter) account connected successfully!');
          break;
        case 'linkedin_connected':
          toast.success('LinkedIn account connected successfully!');
          break;
        case 'facebook_connected':
          toast.success('Facebook account connected successfully!');
          break;
        case 'threads_connected':
          toast.success('Threads account connected successfully!');
          break;
        case 'youtube_connected':
          toast.success('YouTube account connected successfully!');
          break;
        case 'instagram_connected':
          toast.success('Instagram account connected successfully!');
          break;
        case 'reddit_connected':
          toast.success('Reddit account connected successfully!');
          break;
        case 'tiktok_connected':
          toast.success('TikTok account connected successfully!');
          break;
        case 'pinterest_connected':
          toast.success('Pinterest account connected successfully!');
          break;
        default:
          toast.success('Social account connected successfully!');
      }
      // Clear the success parameter from URL and reload accounts
      window.history.replaceState({}, '', window.location.pathname);
      loadSocialAccounts();
    } else if (error) {
      switch (error) {
        case 'x_auth_failed':
          toast.error('Failed to connect X (Twitter) account. Please try again.');
          break;
        case 'linkedin_auth_failed':
          toast.error('Failed to connect LinkedIn account. Please try again.');
          break;
        case 'facebook_connection_failed':
          toast.error('Failed to connect Facebook account. Please try again.');
          break;
        case 'threads_auth_failed':
          toast.error('Failed to connect Threads account. Please try again.');
          break;
        case 'youtube_auth_failed':
          toast.error('Failed to connect YouTube account. Please try again.');
          break;
        case 'youtube_config_missing':
          toast.error('YouTube configuration is missing. Please contact support.');
          break;
        case 'channel_fetch_failed':
          toast.error('Failed to fetch YouTube channel information. Please try again.');
          break;
        case 'no_channel_found':
          toast.error('No YouTube channel found. Please ensure you have a YouTube channel.');
          break;
        case 'reddit_auth_failed':
          toast.error('Failed to connect Reddit account. Please try again.');
          break;
        case 'tiktok_auth_failed':
          toast.error('Failed to connect TikTok account. Please try again.');
          break;
        case 'tiktok_config_missing':
          toast.error('TikTok configuration is missing. Please contact support.');
          break;
        case 'pinterest_auth_failed':
          toast.error('Failed to connect Pinterest account. Please try again.');
          break;
        case 'pinterest_config_missing':
          toast.error('Pinterest configuration is missing. Please contact support.');
          break;
        case 'connection_failed':
          toast.error('Failed to connect social account. Please try again.');
          break;
        case 'token_exchange_failed':
          toast.error('Authentication failed. Please try connecting again.');
          break;
        case 'profile_fetch_failed':
          toast.error('Failed to fetch profile information. Please try again.');
          break;
        default:
          toast.error('An error occurred while connecting your account.');
      }
      // Clear the error parameter from URL
      window.history.replaceState({}, '', window.location.pathname);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const loadSocialAccounts = useCallback(async () => {
    if (!user?.uid || !currentWorkspace?.id) return;

    try {
      setAccountsLoading(true);
      const accountsRef = collection(db, 'social_accounts');
      const q = query(
        accountsRef,
        where('workspaceId', '==', currentWorkspace.id),
        where('ownerId', '==', user.uid),
        where('isActive', '==', true)
      );
      const snapshot = await getDocs(q);

      const accountsData: SocialAccount[] = [];
      snapshot.docs.forEach((docSnap) => {
        const data = docSnap.data();
        const account = {
          id: docSnap.id,
          ...data,
          connectedAt: data.connectedAt?.toDate(),
          lastSyncAt: data.lastSyncAt?.toDate(),
          expiresAt: data.expiresAt?.toDate(),
        } as SocialAccount;
        accountsData.push(account);
      });

      setAccounts(accountsData);
    } catch (error) {
      console.error('Error loading social accounts:', error);
      toast.error('Failed to load social accounts');
    } finally {
      setAccountsLoading(false);
    }
  }, [user?.uid, currentWorkspace?.id]);

  useEffect(() => {
    if (currentWorkspace?.id && user?.uid) {
      loadSocialAccounts();
    }
  }, [currentWorkspace?.id, user?.uid, loadSocialAccounts]);

  const handleDisconnectAccount = (accountId: string, accountName: string, platform: string) => {
    setPendingDisconnect({ accountId, accountName, platform });
    setDisconnectDialogOpen(true);
  };

  const confirmDisconnect = async () => {
    if (!pendingDisconnect) return;

    const { accountId } = pendingDisconnect;

    try {
      // Mark account as inactive
      const accountRef = doc(db, 'social_accounts', accountId);
      await updateDoc(accountRef, {
        isActive: false,
        updatedAt: new Date(),
      });

      // Remove from local state
      setAccounts(prev => prev.filter(acc => acc.id !== accountId));

      toast.success(`${pendingDisconnect.accountName} disconnected successfully`);
    } catch (error) {
      console.error('Error disconnecting account:', error);
      toast.error('Failed to disconnect account');
    } finally {
      setDisconnectDialogOpen(false);
      setPendingDisconnect(null);
    }
  };

  const handleSync = async (platform: 'facebook' | 'linkedin' | 'instagram') => {
    if (!user?.uid || !currentWorkspace?.id) {
      toast.error('You must be logged in to sync accounts');
      return;
    }

    setSyncing(platform);
    
    try {
      const response = await fetch(`/api/socials/${platform}/sync`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          userId: user.uid,
          workspaceId: currentWorkspace.id,
        }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to sync accounts');
      }

      await loadSocialAccounts();
      const platformName = platform === 'facebook' ? 'Facebook' : platform === 'linkedin' ? 'LinkedIn' : 'Instagram';
      toast.success(`${platformName} accounts synced successfully!`);
    } catch (error) {
      console.error(`Error syncing ${platform}:`, error);
      toast.error(error instanceof Error ? error.message : `Failed to sync ${platform} accounts`);
    } finally {
      setSyncing(null);
    }
  };


  const handleConnect = async (platform: 'linkedin' | 'x' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'reddit' | 'tiktok' | 'pinterest') => {
    if (!user?.uid) {
      toast.error('You must be logged in to connect social accounts');
      return;
    }

    if (platform === 'linkedin') {
      const url = new URL('/api/socials/linkedin', window.location.origin);
      url.searchParams.set('workspaceId', workspaceId);
      url.searchParams.set('userId', user.uid);
      window.location.href = url.toString();
    } else if (platform === 'x') {
      const url = new URL('/api/socials/x', window.location.origin);
      url.searchParams.set('workspaceId', workspaceId);
      url.searchParams.set('userId', user.uid);
      window.location.href = url.toString();
    } else if (platform === 'facebook') {
      const url = new URL('/api/socials/facebook', window.location.origin);
      url.searchParams.set('workspaceId', workspaceId);
      url.searchParams.set('userId', user.uid);
      window.location.href = url.toString();
    } else if (platform === 'threads') {
      const token = await user.getIdToken();
      const url = new URL('/api/socials/threads', window.location.origin);
      url.searchParams.set('token', token);
      url.searchParams.set('workspaceId', workspaceId);
      url.searchParams.set('userId', user.uid);
      window.location.href = url.toString();
    } else if (platform === 'youtube') {
      const url = new URL('/api/socials/youtube', window.location.origin);
      url.searchParams.set('workspaceId', workspaceId);
      url.searchParams.set('userId', user.uid);
      window.location.href = url.toString();
    } else if (platform === 'instagram') {
      const url = new URL('/api/socials/instagram', window.location.origin);
      url.searchParams.set('workspaceId', workspaceId);
      url.searchParams.set('userId', user.uid);
      window.location.href = url.toString();
    } else if (platform === 'reddit') {
      const url = new URL('/api/socials/reddit', window.location.origin);
      url.searchParams.set('workspaceId', workspaceId);
      url.searchParams.set('userId', user.uid);
      window.location.href = url.toString();
    } else if (platform === 'tiktok') {
      const url = new URL('/api/socials/tiktok', window.location.origin);
      url.searchParams.set('workspaceId', workspaceId);
      url.searchParams.set('userId', user.uid);
      window.location.href = url.toString();
    } else if (platform === 'pinterest') {
      const url = new URL('/api/socials/pinterest', window.location.origin);
      url.searchParams.set('workspaceId', workspaceId);
      url.searchParams.set('userId', user.uid);
      window.location.href = url.toString();
    }
  };

  if (loading || !currentWorkspace) {
    return (
      <div className="flex items-center justify-center h-full w-full">
        <BrandedLoading />
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-auto bg-palette-cream">
      <div className="max-w-7xl mx-auto p-6 md:p-8">
        {/* Header */}
        <div className="mb-8">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.push(`/workspace/${workspaceId}/dashboard`)}
            className="mb-4 text-palette-navy hover:bg-palette-gold/10"
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Dashboard
          </Button>

          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-palette-navy/5">
              <Share2 className="w-8 h-8 text-palette-navy" />
            </div>
            <div>
              <h1 className="text-4xl font-bold text-palette-navy tracking-tight">Social Connections</h1>
              <p className="text-palette-navy/60 text-lg">
                Connect and manage your social media accounts for {currentWorkspace.name}
              </p>
            </div>
          </div>
        </div>

        {/* Connect New Accounts Section */}
        <div className="mb-8">
          <div className="mb-4">
            <h2 className="text-xl font-semibold text-palette-navy mb-1">Connect Accounts</h2>
            <p className="text-gray-600 text-sm">
              Click on a platform to connect your account
            </p>
          </div>
          <div className="flex items-center gap-4 flex-wrap">
            <SocialIconButton
              platform="linkedin"
              onConnect={() => handleConnect('linkedin')}
            />
              <SocialIconButton
                platform="youtube"
                onConnect={() => handleConnect('youtube')}
              />
            <SocialIconButton
              platform="x"
              onConnect={() => handleConnect('x')}
            />
            <SocialIconButton
              platform="facebook"
              onConnect={() => handleConnect('facebook')}
            />
            <SocialIconButton
              platform="instagram"
              onConnect={() => handleConnect('instagram')}
            />
            <SocialIconButton
              platform="reddit"
              onConnect={() => handleConnect('reddit')}
            />
            <SocialIconButton
              platform="threads"
              onConnect={() => handleConnect('threads')}
            />
            <SocialIconButton
              platform="tiktok"
              onConnect={() => handleConnect('tiktok')}
            />
            <SocialIconButton
              platform="pinterest"
              onConnect={() => handleConnect('pinterest')}
            />
          </div>
        </div>

        {/* Connected Accounts */}
        {accountsLoading ? (
          <div className="flex items-center justify-center py-12">
            <BrandedLoading />
          </div>
        ) : accounts.length > 0 ? (
          <div>
            <div className="mb-4">
              <h2 className="text-xl font-semibold text-palette-navy mb-1">Connected Accounts</h2>
              <p className="text-gray-600 text-sm">
                {accounts.length} account{accounts.length !== 1 ? 's' : ''} connected
              </p>
            </div>
            <div className="flex flex-wrap gap-6 sm:gap-8">
              {accounts.map((account) => (
                <div key={account.id} className="relative">
                  <ConnectedSocialAccount
                    account={account}
                    onDisconnect={handleDisconnectAccount}
                    showDisconnect={true}
                  />
                  {/* Sync button for Facebook, LinkedIn, and Instagram */}
                  {(account.platform === 'facebook' || account.platform === 'linkedin' || account.platform === 'instagram') && (
                    <div className="mt-2 flex justify-center">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleSync(account.platform as 'facebook' | 'linkedin' | 'instagram')}
                        disabled={syncing === account.platform}
                        className="text-xs h-7"
                      >
                        <RefreshCw className={`h-3 w-3 mr-1 ${syncing === account.platform ? 'animate-spin' : ''}`} />
                        Sync
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="text-center py-12 text-gray-500">
            <Share2 className="h-12 w-12 mx-auto mb-4 text-gray-300" />
            <p className="text-base">No social accounts connected yet.</p>
            <p className="text-sm mt-1">Connect an account above to get started.</p>
          </div>
        )}

        {/* Disconnect Confirmation Dialog */}
        <AlertDialog open={disconnectDialogOpen} onOpenChange={setDisconnectDialogOpen}>
          <AlertDialogContent className="bg-white border-gray-300">
            <AlertDialogHeader>
              <AlertDialogTitle className="text-palette-navy font-bold">Disconnect Account</AlertDialogTitle>
              <AlertDialogDescription className="text-gray-600">
                Are you sure you want to disconnect {pendingDisconnect?.accountName}? 
                This will remove the connection and you&apos;ll need to reconnect to use it again.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel className="bg-palette-cream border-gray-300 text-gray-700 hover:bg-palette-cream/80">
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
    </div>
  );
}

