'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { useSearchParams, useRouter, useParams } from 'next/navigation';
import { useWorkspace } from '@/contexts/workspace-context';
import { Button } from '@/components/ui/button';
import { Share2, ArrowLeft } from 'lucide-react';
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

  // Track processed success/error params to prevent duplicate toasts
  const processedParamsRef = useRef<string>('');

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

  // Handle success and error messages from OAuth callbacks
  useEffect(() => {
    const success = searchParams.get('success');
    const error = searchParams.get('error');
    
    // Create a unique key for this combination of params
    const paramsKey = `${success || ''}_${error || ''}`;
    
    // Skip if we've already processed these exact params
    if (paramsKey === processedParamsRef.current || (!success && !error)) {
      return;
    }
    
    // Mark as processed immediately
    processedParamsRef.current = paramsKey;

    if (success) {
      // Clear the success parameter from URL immediately to prevent re-processing
      window.history.replaceState({}, '', window.location.pathname);
      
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
        case 'discord_connected':
          toast.success('Discord account connected successfully!');
          break;
        default:
          toast.success('Social account connected successfully!');
      }
      // Reload accounts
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
        case 'discord_auth_failed':
          toast.error('Failed to connect Discord account. Please try again.');
          break;
        case 'discord_config_missing':
          toast.error('Discord configuration is missing. Please contact support.');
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
      // Clear the error parameter from URL immediately
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [searchParams, loadSocialAccounts]);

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



  const handleConnect = async (platform: 'linkedin' | 'x' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'reddit' | 'tiktok' | 'pinterest' | 'discord') => {
    if (!user?.uid) {
      toast.error('You must be logged in to connect social accounts');
      return;
    }

    if (platform === 'linkedin') {
      const url = new URL('/api/socials/linkedin/connect', window.location.origin);
      url.searchParams.set('workspaceId', workspaceId);
      url.searchParams.set('userId', user.uid);
      window.location.href = url.toString();
    } else if (platform === 'x') {
      const url = new URL('/api/socials/x/connect', window.location.origin);
      url.searchParams.set('workspaceId', workspaceId);
      url.searchParams.set('userId', user.uid);
      window.location.href = url.toString();
    } else if (platform === 'facebook') {
      const url = new URL('/api/socials/facebook/connect', window.location.origin);
      url.searchParams.set('workspaceId', workspaceId);
      url.searchParams.set('userId', user.uid);
      window.location.href = url.toString();
    } else if (platform === 'threads') {
      const token = await user.getIdToken();
      const url = new URL('/api/socials/threads/connect', window.location.origin);
      url.searchParams.set('token', token);
      url.searchParams.set('workspaceId', workspaceId);
      url.searchParams.set('userId', user.uid);
      window.location.href = url.toString();
    } else if (platform === 'youtube') {
      const url = new URL('/api/socials/youtube/connect', window.location.origin);
      url.searchParams.set('workspaceId', workspaceId);
      url.searchParams.set('userId', user.uid);
      window.location.href = url.toString();
    } else if (platform === 'instagram') {
      const url = new URL('/api/socials/instagram/connect', window.location.origin);
      url.searchParams.set('workspaceId', workspaceId);
      url.searchParams.set('userId', user.uid);
      window.location.href = url.toString();
    } else if (platform === 'reddit') {
      const url = new URL('/api/socials/reddit/connect', window.location.origin);
      url.searchParams.set('workspaceId', workspaceId);
      url.searchParams.set('userId', user.uid);
      window.location.href = url.toString();
    } else if (platform === 'tiktok') {
      const url = new URL('/api/socials/tiktok/connect', window.location.origin);
      url.searchParams.set('workspaceId', workspaceId);
      url.searchParams.set('userId', user.uid);
      window.location.href = url.toString();
    } else if (platform === 'pinterest') {
      const url = new URL('/api/socials/pinterest/connect', window.location.origin);
      url.searchParams.set('workspaceId', workspaceId);
      url.searchParams.set('userId', user.uid);
      window.location.href = url.toString();
    } else if (platform === 'discord') {
      const url = new URL('/api/socials/discord/connect', window.location.origin);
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
              platform="discord"
              onConnect={() => handleConnect('discord')}
            />
            <SocialIconButton
              platform="tiktok"
              onConnect={() => handleConnect('tiktok')}
            />
            <SocialIconButton
              platform="pinterest"
              onConnect={() => handleConnect('pinterest')}
            />
            <SocialIconButton
              platform="threads"
              onConnect={() => handleConnect('threads')}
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
                <div key={account.id} className="relative w-[120px] sm:w-[140px] flex-shrink-0">
                  <ConnectedSocialAccount
                    account={account}
                    onDisconnect={handleDisconnectAccount}
                    showDisconnect={true}
                  />
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div>
            <div className="mb-4">
              <h2 className="text-xl font-semibold text-palette-navy mb-1">Connected Accounts</h2>
              <p className="text-gray-600 text-sm">
                Your connected accounts will appear here
              </p>
            </div>
            
            {/* Enhanced Empty State */}
            <div className="bg-white border-2 border-dashed border-palette-gold/30 rounded-2xl p-8 md:p-12 relative overflow-hidden">
              {/* Background decoration */}
              <div className="absolute inset-0 pointer-events-none">
                <div className="absolute top-0 right-0 w-32 h-32 bg-palette-gold/5 rounded-full blur-3xl"></div>
                <div className="absolute bottom-0 left-0 w-24 h-24 bg-palette-blue/5 rounded-full blur-2xl"></div>
              </div>
              
              <div className="relative z-10">
                {/* Icon Container */}
                <div className="flex justify-center mb-6">
                  <div className="relative">
                    <div className="absolute inset-0 bg-gradient-to-br from-palette-gold/20 to-palette-blue/20 rounded-full blur-xl animate-pulse"></div>
                    <div className="relative bg-gradient-to-br from-palette-gold/10 via-palette-blue/10 to-palette-gold/10 p-6 rounded-full border-2 border-palette-gold/30">
                      <Share2 className="w-12 h-12 text-palette-navy/60" />
                    </div>
                  </div>
                </div>

                {/* Text Content */}
                <div className="text-center mb-8">
                  <h3 className="text-lg font-semibold text-palette-navy mb-2">
                    No social accounts connected yet
                  </h3>
                  <p className="text-gray-600 text-sm max-w-md mx-auto">
                    Connect your social media accounts above to start managing and scheduling your content all in one place.
                  </p>
                </div>

                {/* Placeholder Grid - Visual alignment with connected accounts */}
                <div className="flex flex-wrap gap-6 sm:gap-8 justify-center items-center max-w-3xl mx-auto">
                  {[1, 2, 3].map((i) => (
                    <div 
                      key={i} 
                      className="relative w-[120px] sm:w-[140px] flex-shrink-0 opacity-30"
                      style={{ animationDelay: `${i * 150}ms` }}
                    >
                      <div className="bg-white border-2 border-gray-200 rounded-2xl p-4 flex flex-col items-center gap-3">
                        {/* Placeholder Avatar */}
                        <div className="relative w-16 h-16 sm:w-20 sm:h-20">
                          <div className="w-full h-full rounded-full bg-gradient-to-br from-gray-200 to-gray-300 flex items-center justify-center">
                            <Share2 className="w-6 h-6 sm:w-8 sm:h-8 text-gray-400" />
                          </div>
                          {/* Placeholder Badge */}
                          <div className="absolute -bottom-1 -right-1 w-5 h-5 sm:w-6 sm:h-6 rounded-full bg-gray-300 border-2 border-white flex items-center justify-center">
                            <div className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-gray-400"></div>
                          </div>
                        </div>
                        {/* Placeholder Text */}
                        <div className="w-full space-y-1">
                          <div className="h-3 bg-gray-200 rounded-full w-3/4 mx-auto"></div>
                          <div className="h-2 bg-gray-100 rounded-full w-1/2 mx-auto"></div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Call to Action */}
                <div className="text-center mt-8">
                  <p className="text-sm text-palette-navy/70 mb-4">
                    👆 Click any platform icon above to connect
                  </p>
                </div>
              </div>
            </div>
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

