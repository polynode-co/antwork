'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { useSearchParams, useRouter, useParams } from 'next/navigation';
import { useWorkspace } from '@/contexts/workspace-context';
import { Button } from '@/components/ui/button';
import { Share2, ArrowUpRight, Sparkles } from 'lucide-react';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { PageHeader } from '@/components/ui/page-header';
import { toast } from 'sonner';
import { useAuth } from '@/components/auth/auth-context';
import { db } from '@/lib/firebase';
import { collection, query, where, getDocs, doc, updateDoc } from 'firebase/firestore';
import type { SocialAccount } from '@/types/database';
import { useSubscription } from '@/hooks/use-subscription';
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
import { ConnectedAccountsTable } from '@/components/socials/connected-accounts-table';
import { Skeleton } from '@/components/ui/skeleton';

export default function SocialsPage() {
  const t = useTranslations('socials');
  const tConnect = useTranslations('socials.connectAccounts');
  const tConnected = useTranslations('socials.connectedAccounts');
  const tEmpty = useTranslations('socials.connectedAccounts.empty');
  const tActions = useTranslations('socials.actions');
  const tDialog = useTranslations('socials.dialog');
  const tToasts = useTranslations('socials.toasts');
  const tConnectedToasts = useTranslations('socials.toasts.connected');
  const tFailedToasts = useTranslations('socials.toasts.connectionFailed');
  const tConfigToasts = useTranslations('socials.toasts.configMissing');
  const tErrorToasts = useTranslations('socials.toasts.errors');
  
  const { currentWorkspace, loading } = useWorkspace();
  const { user } = useAuth();
  const { getCurrentPlan, getSubscriptionLimits, loading: subscriptionLoading } = useSubscription();
  const router = useRouter();
  const searchParams = useSearchParams();
  const params = useParams();
  const workspaceId = params.workspaceId as string;
  
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [accountsLoading, setAccountsLoading] = useState(true);
  const [totalAccountCount, setTotalAccountCount] = useState<number>(0); // Total across all workspaces
  const [disconnectDialogOpen, setDisconnectDialogOpen] = useState(false);
  const [pendingDisconnect, setPendingDisconnect] = useState<{
    accountId: string;
    accountName: string;
    platform: string;
  } | null>(null);

  // Get plan information - only calculate after subscription is loaded
  const currentPlan = getCurrentPlan();
  const planLimits = getSubscriptionLimits();
  const maxSocialAccounts = planLimits.maxSocialAccounts;
  const workspaceAccountCount = accounts.length; // Accounts in current workspace
  const connectedCount = totalAccountCount; // Total accounts across all workspaces (for limit checking)
  // Only calculate limit if subscription is loaded to prevent flickering
  const isLimitReached = (!subscriptionLoading && maxSocialAccounts) ? connectedCount >= maxSocialAccounts : false;

  // Track processed success/error params to prevent duplicate toasts
  const processedParamsRef = useRef<string>('');

  const loadSocialAccounts = useCallback(async () => {
    if (!user?.uid || !currentWorkspace?.id) return;

    try {
      setAccountsLoading(true);
      const accountsRef = collection(db, 'social_accounts');
      
      // Load accounts for current workspace (for table display)
      const workspaceQuery = query(
        accountsRef,
        where('workspaceId', '==', currentWorkspace.id),
        where('ownerId', '==', user.uid),
        where('isActive', '==', true)
      );
      const workspaceSnapshot = await getDocs(workspaceQuery);

      const accountsData: SocialAccount[] = [];
      workspaceSnapshot.docs.forEach((docSnap) => {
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

      // Load total count across all workspaces (for limit checking)
      const totalQuery = query(
        accountsRef,
        where('ownerId', '==', user.uid),
        where('isActive', '==', true)
      );
      const totalSnapshot = await getDocs(totalQuery);
      setTotalAccountCount(totalSnapshot.size);
    } catch (error) {
      console.error('Error loading social accounts:', error);
      toast.error(tToasts('loadError'));
    } finally {
      setAccountsLoading(false);
    }
  }, [user?.uid, currentWorkspace?.id, tToasts]);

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
          toast.success(tConnectedToasts('x'));
          break;
        case 'linkedin_connected':
          toast.success(tConnectedToasts('linkedin'));
          break;
        case 'facebook_connected':
          toast.success(tConnectedToasts('facebook'));
          break;
        case 'threads_connected':
          toast.success(tConnectedToasts('threads'));
          break;
        case 'youtube_connected':
          toast.success(tConnectedToasts('youtube'));
          break;
        case 'instagram_connected':
          toast.success(tConnectedToasts('instagram'));
          break;
        case 'reddit_connected':
          toast.success(tConnectedToasts('reddit'));
          break;
        case 'tiktok_connected':
          toast.success(tConnectedToasts('tiktok'));
          break;
        case 'pinterest_connected':
          toast.success(tConnectedToasts('pinterest'));
          break;
        default:
          toast.success(tConnectedToasts('default'));
      }
      loadSocialAccounts();
    } else if (error) {
      // Decode the error parameter (it may be URL encoded)
      const decodedError = decodeURIComponent(error);
      
      // Check if it's a social account limit error (could be a full message)
      if (decodedError.toLowerCase().includes('social account limit') || 
          decodedError.toLowerCase().includes('limit reached')) {
        // Display the full error message as it contains helpful details about the plan limit
        toast.error(decodedError, {
          duration: 6000, // Show longer since it's an important message
        });
      } else {
        // Handle specific error codes
        switch (error) {
          case 'x_auth_failed':
            toast.error(tFailedToasts('x'));
            break;
          case 'linkedin_auth_failed':
            toast.error(tFailedToasts('linkedin'));
            break;
          case 'facebook_connection_failed':
          case 'facebook_auth_failed':
            toast.error(tFailedToasts('facebook'));
            break;
          case 'facebook_invalid_scope':
            toast.error(tErrorToasts('facebookInvalidScope'));
            break;
          case 'facebook_user_denied':
            toast.error(tErrorToasts('facebookUserDenied'));
            break;
          case 'threads_auth_failed':
            toast.error(tFailedToasts('threads'));
            break;
          case 'youtube_auth_failed':
            toast.error(tFailedToasts('youtube'));
            break;
          case 'youtube_config_missing':
            toast.error(tConfigToasts('youtube'));
            break;
          case 'channel_fetch_failed':
            toast.error(tErrorToasts('channelFetchFailed'));
            break;
          case 'no_channel_found':
            toast.error(tErrorToasts('noChannelFound'));
            break;
          case 'reddit_auth_failed':
            toast.error(tFailedToasts('reddit'));
            break;
          case 'tiktok_auth_failed':
            toast.error(tFailedToasts('tiktok'));
            break;
          case 'tiktok_config_missing':
            toast.error(tConfigToasts('tiktok'));
            break;
          case 'pinterest_auth_failed':
            toast.error(tFailedToasts('pinterest'));
            break;
          case 'pinterest_config_missing':
            toast.error(tConfigToasts('pinterest'));
            break;
          case 'instagram_auth_failed':
            toast.error(tFailedToasts('instagram'));
            break;
          case 'instagram_insufficient_role':
            toast.error(tErrorToasts('instagramInsufficientRole'), {
              duration: 8000,
            });
            break;
          case 'no_facebook_pages':
            toast.error(tErrorToasts('noFacebookPages'), {
              duration: 12000,
            });
            break;
          case 'connection_failed':
            toast.error(tErrorToasts('connectionFailed'));
            break;
          case 'token_exchange_failed':
            toast.error(tErrorToasts('tokenExchangeFailed'));
            break;
          case 'profile_fetch_failed':
          case 'user_info_fetch_failed':
            toast.error(tErrorToasts('profileFetchFailed'));
            break;
          default:
            // If it's a long error message (likely from quota helpers), show it directly
            if (decodedError.length > 50) {
              toast.error(decodedError, {
                duration: 5000,
              });
            } else {
              toast.error(tErrorToasts('default'));
            }
        }
      }
      // Clear the error parameter from URL immediately
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [searchParams, loadSocialAccounts, currentWorkspace?.id, user?.uid, tConnectedToasts, tFailedToasts, tConfigToasts, tErrorToasts]);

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
      
      // Update total count
      setTotalAccountCount(prev => Math.max(0, prev - 1));

      toast.success(tToasts('disconnectSuccess', { accountName: pendingDisconnect.accountName }));
    } catch (error) {
      console.error('Error disconnecting account:', error);
      toast.error(tToasts('disconnectError'));
    } finally {
      setDisconnectDialogOpen(false);
      setPendingDisconnect(null);
    }
  };

  const handleRefreshAccount = async (accountId: string, accountName: string) => {
    if (!user?.uid || !currentWorkspace?.id) {
      toast.error(tToasts('mustBeLoggedInRefresh'));
      return;
    }

    try {
      toast.loading(tToasts('refreshLoading', { accountName }), { id: `refresh-${accountId}` });
      
      const response = await fetch(
        `/api/socials/${accountId}/refresh?workspaceId=${currentWorkspace.id}&userId=${user.uid}`,
        { method: 'POST' }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || tToasts('refreshError'));
      }

      toast.success(tToasts('refreshSuccess', { accountName }), { id: `refresh-${accountId}` });
      
      // Reload accounts to get updated data
      await loadSocialAccounts();
    } catch (error) {
      console.error('Error refreshing account:', error);
      const errorMessage = error instanceof Error ? error.message : tToasts('refreshError');
      toast.error(errorMessage, { id: `refresh-${accountId}` });
    }
  };

  const handleReauthenticateAccount = async (accountId: string, accountName: string, platform: string) => {
    if (!user?.uid || !currentWorkspace?.id) {
      toast.error(tToasts('mustBeLoggedInReauth'));
      return;
    }

    try {
      toast.loading(tToasts('reauthLoading', { accountName }), { id: `reauth-${accountId}` });
      
      const response = await fetch(
        `/api/socials/${accountId}/reauthenticate?workspaceId=${currentWorkspace.id}&userId=${user.uid}`,
        { method: 'POST' }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || tToasts('reauthError'));
      }

      if (data.redirectUrl) {
        toast.success(tToasts('reauthRedirecting', { platform }), { id: `reauth-${accountId}` });
        // Redirect to OAuth flow
        window.location.href = data.redirectUrl;
      } else {
        throw new Error('No redirect URL provided');
      }
    } catch (error) {
      console.error('Error reauthenticating account:', error);
      const errorMessage = error instanceof Error ? error.message : tToasts('reauthError');
      toast.error(errorMessage, { id: `reauth-${accountId}` });
    }
  };



  const handleConnect = async (platform: 'linkedin' | 'x' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'reddit' | 'tiktok' | 'pinterest') => {
    if (!user?.uid) {
      toast.error(tToasts('mustBeLoggedIn'));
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
    <div className="flex-1 overflow-auto bg-background">
      <div className="w-full py-6 md:py-8">
        {/* Header */}
        <div className="mb-8">
          <PageHeader
            title={t('title')}
            subtitle={t('subtitle', { workspace: currentWorkspace.name })}
            icon={Share2}
          />
        </div>

        {/* Connect New Accounts Section */}
        <div className="mb-8">
          <div className="mb-4">
            <h2 className="text-xl font-semibold text-palette-navy dark:text-palette-cream mb-1">{tConnect('title')}</h2>
            <p className="text-gray-600 dark:text-palette-cream/70 text-sm">
              {tConnect('description')}
            </p>
          </div>
          <div className="flex items-center gap-4 flex-wrap">
            <SocialIconButton
              platform="linkedin"
              onConnect={() => handleConnect('linkedin')}
              disabled={isLimitReached}
            />
              <SocialIconButton
                platform="youtube"
                onConnect={() => handleConnect('youtube')}
                disabled={isLimitReached}
              />
            {/* Hidden for MVP - X (Twitter) */}
            {/* <SocialIconButton
              platform="x"
              onConnect={() => handleConnect('x')}
              disabled={isLimitReached}
            /> */}
            <SocialIconButton
              platform="facebook"
              onConnect={() => handleConnect('facebook')}
              disabled={isLimitReached}
            />
            <SocialIconButton
              platform="instagram"
              onConnect={() => handleConnect('instagram')}
              disabled={isLimitReached}
            />
            {/* Hidden for MVP - Reddit */}
            {/* <SocialIconButton
              platform="reddit"
              onConnect={() => handleConnect('reddit')}
              disabled={isLimitReached}
            /> */}
            <SocialIconButton
              platform="tiktok"
              onConnect={() => handleConnect('tiktok')}
              disabled={isLimitReached}
            />
            {/* Hidden for MVP - Pinterest */}
            {/* <SocialIconButton
              platform="pinterest"
              onConnect={() => handleConnect('pinterest')}
              disabled={isLimitReached}
            /> */}
            <SocialIconButton
              platform="threads"
              onConnect={() => handleConnect('threads')}
              disabled={isLimitReached}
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
              <div className="flex items-center justify-between mb-2 min-h-[36px]">
                <h2 className="text-xl font-semibold text-palette-navy dark:text-palette-cream">{tConnected('title')}</h2>
                <div className="flex items-center gap-3 min-w-[120px] justify-end">
                  {subscriptionLoading ? (
                    <Skeleton className="h-8 w-[120px] rounded-lg bg-palette-gold/20 dark:bg-palette-gold/10" />
                  ) : maxSocialAccounts ? (
                    <div className="flex items-center gap-3">
                      {/* Usage Badge */}
                      <div className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border ${
                        connectedCount >= maxSocialAccounts 
                          ? 'bg-amber-50/80 dark:bg-blue-900/30 border-amber-200/60 dark:border-blue-700/50' 
                          : connectedCount >= maxSocialAccounts * 0.8 
                            ? 'bg-amber-50/50 dark:bg-blue-900/20 border-amber-200/40 dark:border-blue-700/40' 
                            : 'bg-gray-50 dark:bg-[#222222]/50 border-gray-200 dark:border-palette-cream/20'
                      }`}>
                        <span className={`text-sm font-semibold ${
                          connectedCount >= maxSocialAccounts 
                            ? 'text-amber-700 dark:text-blue-300' 
                            : connectedCount >= maxSocialAccounts * 0.8 
                              ? 'text-amber-600 dark:text-blue-400' 
                              : 'text-gray-700 dark:text-palette-cream/70'
                        }`}>
                          {connectedCount} / {maxSocialAccounts}
                        </span>
                      <span className="text-xs text-gray-600 dark:text-palette-cream/70 capitalize font-medium">
                        {currentPlan}
                      </span>
                      </div>
                      {(connectedCount >= maxSocialAccounts * 0.8) && (
                        <Button
                          onClick={() => router.push('/pricing')}
                          className="h-8 px-4 text-xs font-semibold bg-gradient-to-r from-palette-gold to-yellow-500 dark:from-palette-gold dark:to-blue-500 hover:from-palette-gold/90 hover:to-yellow-500/90 dark:hover:from-palette-gold/90 dark:hover:to-blue-500/90 text-palette-navy shadow-md hover:shadow-lg transition-all duration-200 border-0"
                        >
                          <Sparkles className="mr-1.5 h-3.5 w-3.5" />
                          {tActions('upgradePlan')}
                          <ArrowUpRight className="ml-1.5 h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  ) : null}
                </div>
              </div>
              <p className="text-gray-600 dark:text-palette-cream/70 text-sm">
                {workspaceAccountCount === 1 ? tConnected('summary', { count: workspaceAccountCount }) : tConnected('summaryPlural', { count: workspaceAccountCount })}
                <span className="ml-2 inline-block min-h-[20px] align-middle">
                  {subscriptionLoading ? (
                    <Skeleton className="h-5 w-[140px] rounded bg-palette-gold/20 dark:bg-palette-gold/10" />
                  ) : maxSocialAccounts ? (
                    connectedCount >= maxSocialAccounts ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 dark:bg-blue-900/30 text-amber-700 dark:text-blue-300 text-xs font-medium">
                        • {tConnected('limitReached')}
                      </span>
                    ) : (
                      <span className="text-gray-500 dark:text-palette-cream/70 inline-block">
                        • {tConnected('moreAvailable', { count: maxSocialAccounts - connectedCount })}
                      </span>
                    )
                  ) : null}
                </span>
              </p>
            </div>
            <ConnectedAccountsTable
              accounts={accounts}
              workspaceId={workspaceId}
              onDisconnect={handleDisconnectAccount}
              onRefresh={handleRefreshAccount}
              onReauthenticate={handleReauthenticateAccount}
            />
          </div>
        ) : (
          <div>
            <div className="mb-4">
              <div className="flex items-center justify-between mb-1">
                <h2 className="text-xl font-semibold text-palette-navy dark:text-palette-cream">{tConnected('title')}</h2>
                {!subscriptionLoading && maxSocialAccounts && (
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-gray-600 dark:text-palette-cream/70">
                      {connectedCount} / {maxSocialAccounts}
                    </span>
                    <span className="text-xs text-gray-500 dark:text-palette-cream/70 capitalize">
                      ({currentPlan} plan)
                    </span>
                  </div>
                )}
              </div>
              <p className="text-gray-600 dark:text-palette-cream/70 text-sm">
                {tEmpty('willAppear')}
                {!subscriptionLoading && maxSocialAccounts && (
                  <span className="ml-2 text-gray-500 dark:text-palette-cream/70">
                    • {maxSocialAccounts === 1 ? tEmpty('available', { count: maxSocialAccounts, plan: currentPlan }) : tEmpty('availablePlural', { count: maxSocialAccounts, plan: currentPlan })}
                  </span>
                )}
              </p>
            </div>
            
            {/* Enhanced Empty State */}
            <div className="bg-white dark:bg-[#222222] border-2 border-dashed border-palette-gold/30 dark:border-palette-gold/20 rounded-2xl p-8 md:p-12 relative overflow-hidden">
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
                      <Share2 className="w-12 h-12 text-palette-navy/60 dark:text-palette-cream/60" />
                    </div>
                  </div>
                </div>

                {/* Text Content */}
                <div className="text-center mb-8">
                  <h3 className="text-lg font-semibold text-palette-navy dark:text-palette-cream mb-2">
                    {tEmpty('title')}
                  </h3>
                  <p className="text-gray-600 dark:text-palette-cream/70 text-sm max-w-md mx-auto">
                    {tEmpty('description')}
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
                      <div className="bg-white dark:bg-[#222222] border-2 border-gray-200 dark:border-palette-cream/20 rounded-2xl p-4 flex flex-col items-center gap-3">
                        {/* Placeholder Avatar */}
                        <div className="relative w-16 h-16 sm:w-20 sm:h-20">
                          <div className="w-full h-full rounded-full bg-gradient-to-br from-gray-200 dark:from-palette-cream/20 to-gray-300 dark:to-palette-cream/10 flex items-center justify-center">
                            <Share2 className="w-6 h-6 sm:w-8 sm:h-8 text-gray-400 dark:text-palette-cream/50" />
                          </div>
                          {/* Placeholder Badge */}
                          <div className="absolute -bottom-1 -right-1 w-5 h-5 sm:w-6 sm:h-6 rounded-full bg-gray-300 dark:bg-palette-cream/20 border-2 border-white dark:border-[#222222] flex items-center justify-center">
                            <div className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-gray-400 dark:bg-palette-cream/40"></div>
                          </div>
                        </div>
                        {/* Placeholder Text */}
                        <div className="w-full space-y-1">
                          <div className="h-3 bg-gray-200 dark:bg-palette-cream/20 rounded-full w-3/4 mx-auto"></div>
                          <div className="h-2 bg-gray-100 dark:bg-palette-cream/10 rounded-full w-1/2 mx-auto"></div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Call to Action */}
                <div className="text-center mt-8">
                  <p className="text-sm text-palette-navy/70 dark:text-palette-cream/70 mb-4">
                    {tEmpty('cta')}
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}


        {/* Disconnect Confirmation Dialog */}
        <AlertDialog open={disconnectDialogOpen} onOpenChange={setDisconnectDialogOpen}>
          <AlertDialogContent className="bg-white dark:bg-[#222222] border-gray-300 dark:border-palette-cream/20">
            <AlertDialogHeader>
              <AlertDialogTitle className="text-palette-navy dark:text-palette-cream font-bold">{tDialog('disconnectTitle')}</AlertDialogTitle>
              <AlertDialogDescription className="text-gray-600 dark:text-palette-cream/70">
                {tDialog('disconnectDescription', { accountName: pendingDisconnect?.accountName || '' })}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel className="bg-white dark:bg-[#222222] border-gray-300 dark:border-palette-cream/20 text-gray-700 dark:text-palette-cream/70 hover:bg-white/80 dark:hover:bg-[#222222]/80">
                {tDialog('cancel')}
              </AlertDialogCancel>
              <AlertDialogAction 
                onClick={confirmDisconnect} 
                className="bg-red-600 hover:bg-red-700 text-white"
              >
                {tActions('disconnect')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  );
}

