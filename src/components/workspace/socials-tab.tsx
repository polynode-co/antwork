'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { ApiResponseError, reportClientFailure } from '@/lib/client-failure';
import { reportHandledError } from '@/lib/error-reporting';
import { useTranslations, useLocale } from 'next-intl';
import { useSearchParams, useRouter } from 'next/navigation';
import { useWorkspace } from '@/contexts/workspace-context';
import { Share2 } from 'lucide-react';
import { BrandedLoading } from '@/components/ui/branded-loading';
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

interface SocialsTabProps {
  workspaceId: string;
  hideHeader?: boolean;
}

export function SocialsTab({ workspaceId, hideHeader }: SocialsTabProps) {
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

  const { currentWorkspace } = useWorkspace();
  const { user } = useAuth();
  const { getSubscriptionLimits, loading: subscriptionLoading } = useSubscription();
  const router = useRouter();
  const locale = useLocale();
  const searchParams = useSearchParams();

  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [accountsLoading, setAccountsLoading] = useState(true);
  const [totalAccountCount, setTotalAccountCount] = useState<number>(0);
  const [disconnectDialogOpen, setDisconnectDialogOpen] = useState(false);
  const [pendingDisconnect, setPendingDisconnect] = useState<{
    accountId: string;
    accountName: string;
    platform: string;
  } | null>(null);

  const planLimits = getSubscriptionLimits();
  const maxSocialAccounts = planLimits.maxSocialAccounts;
  const connectedCount = totalAccountCount;
  const isLimitReached = (!subscriptionLoading && maxSocialAccounts) ? connectedCount >= maxSocialAccounts : false;

  const processedParamsRef = useRef<string>('');

  const loadSocialAccounts = useCallback(async () => {
    if (!user?.uid || !currentWorkspace?.id) return;

    try {
      setAccountsLoading(true);
      const accountsRef = collection(db, 'social_accounts');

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

      const totalQuery = query(
        accountsRef,
        where('ownerId', '==', user.uid),
        where('isActive', '==', true)
      );
      const totalSnapshot = await getDocs(totalQuery);
      setTotalAccountCount(totalSnapshot.size);
    } catch (error) {
      reportHandledError(error, 'socials_tab.load_accounts');
      toast.error(tToasts('loadError'));
    } finally {
      setAccountsLoading(false);
    }
  }, [user?.uid, currentWorkspace?.id, tToasts]);

  // Handle success and error messages from OAuth callbacks
  useEffect(() => {
    const success = searchParams.get('success');
    const error = searchParams.get('error');

    const paramsKey = `${success || ''}_${error || ''}`;

    if (paramsKey === processedParamsRef.current || (!success && !error)) {
      return;
    }

    processedParamsRef.current = paramsKey;

    if (success) {
      const cleanParams = new URLSearchParams(window.location.search);
      cleanParams.delete('success');
      cleanParams.delete('error');
      const cleanSearch = cleanParams.toString();
      window.history.replaceState({}, '', window.location.pathname + (cleanSearch ? `?${cleanSearch}` : ''));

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
      const decodedError = decodeURIComponent(error);

      if (decodedError.toLowerCase().includes('social account limit') ||
          decodedError.toLowerCase().includes('limit reached')) {
        toast.error(decodedError, { duration: 6000 });
      } else {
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
            toast.error(tErrorToasts('instagramInsufficientRole'), { duration: 8000 });
            break;
          case 'no_facebook_pages':
            toast.error(tErrorToasts('noFacebookPages'), { duration: 12000 });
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
            if (decodedError.length > 50) {
              toast.error(decodedError, { duration: 5000 });
            } else {
              toast.error(tErrorToasts('default'));
            }
        }
      }
      const cleanParams = new URLSearchParams(window.location.search);
      cleanParams.delete('success');
      cleanParams.delete('error');
      const cleanSearch = cleanParams.toString();
      window.history.replaceState({}, '', window.location.pathname + (cleanSearch ? `?${cleanSearch}` : ''));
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
      const accountRef = doc(db, 'social_accounts', accountId);
      await updateDoc(accountRef, {
        isActive: false,
        updatedAt: new Date(),
      });

      setAccounts(prev => prev.filter(acc => acc.id !== accountId));
      setTotalAccountCount(prev => Math.max(0, prev - 1));

      toast.success(tToasts('disconnectSuccess', { accountName: pendingDisconnect.accountName }));
    } catch (error) {
      reportHandledError(error, 'socials_tab.confirm_disconnect');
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

      const token = await user.getIdToken();
      const response = await fetch(
        `/api/socials/${accountId}/refresh?workspaceId=${currentWorkspace.id}&userId=${user.uid}`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
          },
        }
      );

      const data = await response.json();

      if (!response.ok) {
        // The refresh route answers 500 with "Failed to refresh token" precisely
        // when the refresh token is expired or revoked — the canonical product
        // event, not a defect.
        throw new ApiResponseError(data.error || tToasts('refreshError'), response.status);
      }

      toast.success(tToasts('refreshSuccess', { accountName }), { id: `refresh-${accountId}` });
      await loadSocialAccounts();
    } catch (error) {
      reportClientFailure(error, 'socials_tab.refresh_account');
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

      const token = await user.getIdToken();
      const response = await fetch(
        `/api/socials/${accountId}/reauthenticate?workspaceId=${currentWorkspace.id}&userId=${user.uid}`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
          },
        }
      );

      const data = await response.json();

      if (!response.ok) {
        // 400 "Reauthentication not supported for tiktok" is a capability gap,
        // not a defect.
        throw new ApiResponseError(data.error || tToasts('reauthError'), response.status);
      }

      if (data.redirectUrl) {
        toast.success(tToasts('reauthRedirecting', { platform }), { id: `reauth-${accountId}` });
        window.location.href = data.redirectUrl;
      } else {
        throw new Error('No redirect URL provided');
      }
    } catch (error) {
      reportClientFailure(error, 'socials_tab.reauthenticate');
      const errorMessage = error instanceof Error ? error.message : tToasts('reauthError');
      toast.error(errorMessage, { id: `reauth-${accountId}` });
    }
  };

  const handleConnect = async (platform: 'linkedin' | 'x' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'tiktok' | 'pinterest') => {
    if (!user?.uid) {
      toast.error(tToasts('mustBeLoggedIn'));
      return;
    }

    const url = new URL(`/api/socials/${platform}/connect`, window.location.origin);
    url.searchParams.set('workspaceId', workspaceId);
    url.searchParams.set('userId', user.uid);

    if (platform === 'threads') {
      const token = await user.getIdToken();
      url.searchParams.set('token', token);
    }

    window.location.href = url.toString();
  };

  return (
    <>
      {/* Header */}
      {!hideHeader && (
        <div className="flex items-start justify-between mb-6" data-tour="socials-page">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="font-jetbrains text-xl font-bold text-[#FAFAFA]">
                {'// '}{tConnect('title').toLowerCase()}
              </h1>
              {!subscriptionLoading && maxSocialAccounts && (
                <span className="font-jetbrains text-[10px] font-semibold text-[#FF6D1F] bg-[#FF6D1F20] px-2.5 py-1">
                  {connectedCount} / {maxSocialAccounts} {tConnected('title').toLowerCase()}
                </span>
              )}
            </div>
            <p className="font-jetbrains text-[10px] text-[#4B5563] mt-1">
              {tConnect('description').toLowerCase()}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {!subscriptionLoading && maxSocialAccounts && connectedCount >= maxSocialAccounts * 0.8 && (
              <button
                onClick={() => router.push('/pricing')}
                className="font-jetbrains text-[10px] font-semibold text-[#4B5563] hover:text-[#9CA3AF] px-3 py-2 border border-[#2a2a2a] transition-colors"
              >
                {tActions('upgradePlan')}
              </button>
            )}
            <button
              onClick={() => {/* Platform selection would go here */}}
              className="flex items-center gap-1.5 font-jetbrains text-[10px] font-semibold text-white bg-[#FF6D1F] hover:bg-[#FF6D1F]/90 px-3.5 py-2 transition-colors"
              disabled={isLimitReached}
            >
              <span>+</span>
              {tConnect('title').toLowerCase()}
            </button>
          </div>
        </div>
      )}

      {/* Platform Connect Strip */}
      <div className="flex items-center gap-2 mb-6 flex-wrap">
        <SocialIconButton platform="linkedin" onConnect={() => handleConnect('linkedin')} disabled={isLimitReached} />
        <SocialIconButton platform="youtube" onConnect={() => handleConnect('youtube')} disabled={isLimitReached} />
        <SocialIconButton platform="x" onConnect={() => handleConnect('x')} disabled={isLimitReached} />
        <SocialIconButton platform="facebook" onConnect={() => handleConnect('facebook')} disabled={isLimitReached} />
        <SocialIconButton platform="instagram" onConnect={() => handleConnect('instagram')} disabled={isLimitReached} />
        <SocialIconButton platform="tiktok" onConnect={() => handleConnect('tiktok')} disabled={isLimitReached} />
        <SocialIconButton platform="pinterest" onConnect={() => handleConnect('pinterest')} disabled={isLimitReached} />
        <SocialIconButton platform="threads" onConnect={() => handleConnect('threads')} disabled={isLimitReached} />
      </div>

      {/* Connected Accounts */}
      {accountsLoading ? (
        <div className="flex items-center justify-center py-12">
          <BrandedLoading />
        </div>
      ) : accounts.length > 0 ? (
        <ConnectedAccountsTable
          accounts={accounts}
          onDisconnect={handleDisconnectAccount}
          onRefresh={handleRefreshAccount}
          onReauthenticate={handleReauthenticateAccount}
          onRowClick={(accountId) => router.push(`/${locale}/workspace/${workspaceId}/socials/account/${accountId}`)}
        />
      ) : (
        <div className="border border-[#E5E2DC] bg-[#FAF7F1] py-16 text-center">
          <Share2 className="w-8 h-8 text-[#999999] mx-auto mb-4" />
          <h3 className="text-[18px] font-semibold text-[#1A1A1A] mb-1.5">
            {tEmpty('title')}
          </h3>
          <p className="font-sans text-[13px] text-[#777777] max-w-md mx-auto leading-[1.55]">
            {tEmpty('description')}
          </p>
        </div>
      )}

      {/* Disconnect Confirmation Dialog */}
      <AlertDialog open={disconnectDialogOpen} onOpenChange={setDisconnectDialogOpen}>
        <AlertDialogContent className="bg-[#FDFCF9] border border-[#E5E2DC] rounded-none !p-0 !gap-0 sm:max-w-[420px] shadow-lg overflow-hidden">
          <div className="h-[2px] w-full bg-[#DC2626]" />
          <AlertDialogHeader className="px-5 pt-4 pb-0">
            <AlertDialogTitle className="font-sans text-[15px] font-semibold text-[#1A1A1A] tracking-[-0.005em]">{tDialog('disconnectTitle')}</AlertDialogTitle>
            <AlertDialogDescription className="font-sans text-[13px] text-[#555555] leading-relaxed pt-2">
              {tDialog('disconnectDescription', { accountName: pendingDisconnect?.accountName || '' })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="px-5 pb-4 pt-5 flex-row gap-2 sm:justify-end">
            <AlertDialogCancel className="border border-[#E5E2DC] bg-[#FDFCF9] text-[#555555] hover:text-[#1A1A1A] hover:bg-[#F5F0E5] hover:border-[#D6D2CA] rounded-none font-sans text-[13px] font-medium px-3 py-2">
              {tDialog('cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDisconnect}
              className="bg-[#DC2626] hover:bg-[#B91C1C] text-[#FDFCF9] rounded-none font-sans text-[13px] font-semibold px-3.5 py-2"
            >
              {tActions('disconnect')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
