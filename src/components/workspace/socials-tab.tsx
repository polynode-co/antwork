'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { ApiResponseError, reportClientFailure } from '@/lib/client-failure';
import { fetchConnectTicket } from '@/lib/socials/connect-ticket-client';
import { CHAT_ORIGIN_PARAM, readMcpConnectOrigin } from '@/lib/socials/connect-origin';
import { reportHandledError } from '@/lib/error-reporting';
import { trackEvent } from '@/lib/analytics';
import { EVENTS } from '@/lib/events';
import { useTranslations, useLocale } from 'next-intl';
import { useSearchParams, useRouter } from 'next/navigation';
import Image from 'next/image';
import { useWorkspace } from '@/contexts/workspace-context';
import { Share2 } from 'lucide-react';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { toast } from 'sonner';
import { useAuth } from '@/components/auth/auth-context';
import { db } from '@/lib/firebase';
import { collection, query, where, getDocs, getCountFromServer } from 'firebase/firestore';
import type { SocialAccount } from '@/types/database';
import { useSubscription } from '@/hooks/use-subscription';
import { useOwnerAccountCount } from '@/hooks/use-owner-account-count';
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
import { InstagramAccountCheck, instagramCheckNeeded } from '@/components/socials/instagram-account-check';
import { ConnectedAccountsList } from '@/components/socials/connected-accounts-list';
import { AccountAttentionBanner } from '@/components/socials/account-attention-banner';
import {
  FacebookPageRecovery,
  type FacebookNoPagesReason,
} from '@/components/socials/facebook-page-recovery';
import { FACEBOOK_PAGE_RECOVERY } from '@/lib/socials/facebook-page-recovery';
import {
  PLATFORM_BRAND,
  PLATFORM_ORDER,
  PLATFORMS_WITH_REQUIREMENT,
} from '@/components/socials/platform-brand';
import { apiResponseError } from '@/lib/client-failure';
import { RaisedButton } from '@/components/ui/raised-button';
import { PaywallDialog } from '@/components/connections/paywall-dialog';
import { normalizeAccountAllowance, isPayingForAccounts } from '@/lib/billing/account-allowance';
import { ACCOUNT_PRICE_USD } from '@/components/pricing/plan-data';
import { SELF_SERVE_ACCOUNT_CEILING } from '@/lib/plan-limits';
import { getPlatformDisplayName } from '@/lib/platform-utils';
import { PlanUpgradeDialog, type UpgradeReason } from '@/components/billing/plan-upgrade-dialog';
import { CONNECT_PARAM, isConnectComingSoon, parseConnectIntent } from '@/lib/connections/connect-intent';
import {
  clearPendingConnect,
  markConnectStarted,
  takeAbandonedConnect,
} from '@/lib/connections/pending-connect';
import {
  canForceLogin,
  recentlyDisconnected,
  rememberDisconnect,
} from '@/lib/socials/switch-account';

/**
 * The name to put in a sign-in message. `getPlatformDisplayName` says "YouTube
 * Shorts" because that is what we publish; the consent screen the user just
 * saw says YouTube.
 */
function signInName(platform: string | null): string | null {
  if (!platform) return null;
  return platform === 'youtube' ? 'YouTube' : getPlatformDisplayName(platform);
}

interface SocialsTabProps {
  workspaceId: string;
  /**
   * Reports the owner-wide account count and billing model up to the page.
   *
   * The billing strip lives in the step card's footer, outside this component's
   * subtree, and it needs the same numbers this component already queries.
   * Reporting them is cheaper than querying `social_accounts` a second time from
   * the page — see the Firestore read budget; a duplicate owner-wide query on
   * every mount buys nothing.
   */
  onAccountsChange?: (state: {
    connectedCount: number;
    usageBilled: boolean;
    maxAccounts: number | null;
  }) => void;
}

export function SocialsTab({ workspaceId, onAccountsChange }: SocialsTabProps) {
  const tEmpty = useTranslations('socials.connectedAccounts.empty');
  const tSection = useTranslations('socials.sections');
  const tActions = useTranslations('socials.actions');
  const tDialog = useTranslations('socials.dialog');
  const tToasts = useTranslations('socials.toasts');
  const tConnectedToasts = useTranslations('socials.toasts.connected');
  const tFailedToasts = useTranslations('socials.toasts.connectionFailed');
  const tConfigToasts = useTranslations('socials.toasts.configMissing');
  const tErrorToasts = useTranslations('socials.toasts.errors');
  const tPending = useTranslations('socials.pendingPayment');
  const tPaywall = useTranslations('socials.paywall');
  const tSwitch = useTranslations('socials.switchAccount');
  const tPlatforms = useTranslations('socials.platforms');
  const tPlans = useTranslations('plans');
  const tRequirements = useTranslations('socials.requirements');

  const { currentWorkspace } = useWorkspace();
  const { user } = useAuth();
  const { subscription, getSubscriptionLimits, loading: subscriptionLoading } = useSubscription();
  const router = useRouter();
  const locale = useLocale();
  const searchParams = useSearchParams();

  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [accountsLoading, setAccountsLoading] = useState(true);
  const [disconnectDialogOpen, setDisconnectDialogOpen] = useState(false);
  const [pendingDisconnect, setPendingDisconnect] = useState<{
    accountId: string;
    accountName: string;
    platform: string;
  } | null>(null);

  const planLimits = getSubscriptionLimits();
  const maxSocialAccounts = planLimits.maxSocialAccounts;
  // Owner-wide, because that is what Stripe bills on. `accounts` below is this
  // workspace only and the two are allowed to disagree; the strip says so.
  const { count: ownerAccountCount, refresh: refreshOwnerAccountCount } =
    useOwnerAccountCount();
  const connectedCount = ownerAccountCount ?? 0;
  // Under per-account pricing nothing is "limit reached" — the allowance is a
  // price boundary, so the buttons stay enabled and say what the next one costs.
  const isUsageBilled = subscription?.billingModel === 'usage';
  // Plans: the limit is the tier's, and reaching it opens the upgrade dialog
  // rather than disabling the buttons. Business has no limit (extras are billed).
  const plans = subscription?.billingModel === 'plans' ? (subscription.plans ?? null) : null;
  const atPlanLimit =
    plans !== null &&
    plans.tier !== 'business' &&
    plans.accountLimit !== null &&
    connectedCount >= plans.accountLimit;
  const planLimitReason: UpgradeReason =
    plans?.tier === 'trial'
      ? 'trial_account_limit'
      : plans?.tier === 'builder'
        ? 'builder_account_limit'
        : 'account_limit';
  const [upgradeReason, setUpgradeReason] = useState<UpgradeReason | null>(null);
  const isLimitReached =
    !isUsageBilled && !plans && !subscriptionLoading && maxSocialAccounts
      ? connectedCount >= maxSocialAccounts
      : false;
  // This user's allowance, not the default: a comped or partner account is
  // priced by what the server will actually charge, and the constant here
  // cannot know about either.
  const allowance = normalizeAccountAllowance(subscription?.accountAllowance);
  /** What one more account costs. Null while inside the included allowance. */
  const nextAccountPrice =
    isUsageBilled && isPayingForAccounts(connectedCount + 1, allowance)
      ? ACCOUNT_PRICE_USD
      : null;

  useEffect(() => {
    onAccountsChange?.({
      connectedCount,
      usageBilled: isUsageBilled,
      maxAccounts: maxSocialAccounts ?? null,
    });
  }, [connectedCount, isUsageBilled, maxSocialAccounts, onAccountsChange]);

  const processedParamsRef = useRef<string>('');
  // The abandoned-connect check runs once per mount, not per param change.
  const abandonCheckedRef = useRef(false);

  const [pendingAccounts, setPendingAccounts] = useState<SocialAccount[]>([]);
  // Facebook returned no Pages. A panel rather than a toast: see
  // `FacebookPageRecovery` for why this one outcome needs room to explain.
  const [facebookNoPages, setFacebookNoPages] = useState<FacebookNoPagesReason | null>(null);
  // The Professional-account question shown before an Instagram connect.
  const [instagramCheckOpen, setInstagramCheckOpen] = useState(false);
  const [releasingPendingId, setReleasingPendingId] = useState<string | null>(null);
  const [resumingCheckout, setResumingCheckout] = useState(false);
  // Set from `?paywall=` when an OAuth connect came back past the allowance;
  // see `PaywallDialog`. Held in state so cleaning the URL does not close it.
  const [paywall, setPaywall] = useState<{ id: string; platform: string } | null>(null);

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

      // Accounts waiting on a checkout are `isActive: false`, so the query above
      // cannot see them. Without this they are invisible: the user connected
      // something, was sent to Stripe, came back, and nothing on the page
      // acknowledges it exists.
      //
      // Keyed on (ownerId, billingState) so it uses the index that already
      // exists; the workspace filter happens here rather than in the query.
      const pendingQuery = query(
        accountsRef,
        where('ownerId', '==', user.uid),
        where('billingState', '==', 'pending_payment')
      );
      const pendingSnapshot = await getDocs(pendingQuery);
      setPendingAccounts(
        pendingSnapshot.docs
          .map((d) => ({ id: d.id, ...d.data() }) as SocialAccount)
          .filter((a) => a.workspaceId === currentWorkspace.id)
      );

      // The owner-wide total lives in `useOwnerAccountCount`, which counts
      // server-side instead of reading every account document to size the
      // array. The sidebar needs the same number, and two components asking
      // Firestore the same question twice is how they drifted apart.
      refreshOwnerAccountCount();
    } catch (error) {
      reportHandledError(error, 'socials_tab.load_accounts');
      toast.error(tToasts('loadError'));
    } finally {
      setAccountsLoading(false);
    }
  }, [user?.uid, currentWorkspace?.id, tToasts, refreshOwnerAccountCount]);

  // Set below, once `handleUseDifferentAccount` exists. The success toast is
  // built inside the OAuth-callback effect, and its button is clicked long
  // after that effect ran, so it goes through the ref rather than a stale copy.
  const useDifferentAccountRef = useRef<(platform: string) => void>(() => {});

  // Handle success and error messages from OAuth callbacks
  useEffect(() => {
    /**
     * The provider picked the account, not the user: Instagram and Facebook hand
     * back whoever the browser is logged into. Saying so at the moment of
     * connecting, with the way out attached, is what the 2026-09-25 user needed —
     * they found "wrong account" by opening the detail page, and "disconnect" was
     * the only move on offer, which reconnected the same account again.
     */
    const wrongAccountToastOptions = (platform: string) => ({
      duration: 10000,
      description: canForceLogin(platform)
        ? tSwitch('toastDescription')
        : tSwitch('threadsHint'),
      ...(canForceLogin(platform)
        ? {
            action: {
              label: tSwitch('action'),
              onClick: () => useDifferentAccountRef.current(platform),
            },
          }
        : {}),
    });

    // A connection is only worth something once it posts, so the success toast
    // points there. Facebook, Threads and Instagram use the wrong-account
    // options above instead: for them, "is this the right account?" matters more.
    const readyToPostOptions = {
      duration: 8000,
      description: tToasts('readyToPost'),
      action: {
        label: tToasts('writePost'),
        onClick: () => router.push(`/workspace/${workspaceId}/compose`),
      },
    };

    // The generic `<platform>_auth_failed`: the provider's leg failed and
    // nothing was saved, so the one useful move is to go again.
    const tryAgainOptions = (platform: Parameters<typeof handleConnect>[0]) => ({
      duration: 10000,
      description: tToasts('connectFailedDescription', { platform: signInName(platform) ?? platform }),
      action: { label: tToasts('tryAgain'), onClick: () => handleConnect(platform) },
    });

    const success = searchParams.get('success');
    const error = searchParams.get('error');
    const notice = searchParams.get('notice');

    const paramsKey = `${success || ''}_${error || ''}_${notice || ''}`;

    // `select` is the account picker, which the page opens. It is an outcome
    // too, and this effect can run before the page's on the same commit — a
    // child's effects fire first.
    if (success || error || notice || searchParams.get('select') || searchParams.get('paywall')) {
      // An outcome came back, so whatever connect was pending is accounted for.
      clearPendingConnect();
    } else if (!abandonCheckedRef.current) {
      // Once per mount: arrived with no outcome at all. If a connect was started
      // from here in the last few minutes, the provider never called us back —
      // the user left its screen another way. Nothing server-side can see that,
      // so say it here rather than let them land on an unchanged page.
      abandonCheckedRef.current = true;
      const abandoned = takeAbandonedConnect();
      if (abandoned) {
        trackEvent(EVENTS.SOCIAL_CONNECT_ABANDONED, {
          platform: abandoned.platform,
          seconds_away: abandoned.secondsAway,
        });
        toast.info(
          tErrorToasts('connectAbandoned', {
            platform: signInName(abandoned.platform) ?? abandoned.platform,
          }),
          // A personal Instagram account is a known dead end here, and
          // the 2026-10-01 signup started Instagram three times without being
          // told the fix. Say it where they land, not only in the list above.
          abandoned.platform === 'instagram'
            ? { duration: 15000, description: tErrorToasts('connectAbandonedInstagram') }
            : { duration: 8000 }
        );
      }
    }

    if (paramsKey === processedParamsRef.current || (!success && !error && !notice)) {
      return;
    }

    processedParamsRef.current = paramsKey;

    // A duplicate OAuth callback. Not a failure and deliberately not routed
    // through the error switch below: the sibling delivery of the same callback
    // is what owns the outcome, and on 2026-09-20 it finished 850ms AFTER the
    // losing one had already redirected the browser here. So the account can be
    // absent from the list this render and present the next — hence an info
    // toast rather than silence, and a second load rather than trusting the
    // first.
    if (notice === 'connect_duplicate') {
      const cleanParams = new URLSearchParams(window.location.search);
      cleanParams.delete('notice');
      const cleanSearch = cleanParams.toString();
      window.history.replaceState({}, '', window.location.pathname + (cleanSearch ? `?${cleanSearch}` : ''));

      toast.info(tErrorToasts('connectDuplicate'), { duration: 6000 });
      loadSocialAccounts();
      const settle = setTimeout(() => loadSocialAccounts(), 2000);
      return () => clearTimeout(settle);
    }

    if (success) {
      const cleanParams = new URLSearchParams(window.location.search);
      cleanParams.delete('success');
      cleanParams.delete('error');
      cleanParams.delete('platform');
      cleanParams.delete('details');
      cleanParams.delete('already');
      const cleanSearch = cleanParams.toString();
      window.history.replaceState({}, '', window.location.pathname + (cleanSearch ? `?${cleanSearch}` : ''));

      // Instagram returned the account that was already connected: what the
      // user asked for (another one) did not happen, so it is not a success.
      // Long-lived, with the way out attached; the callback sets `already`.
      const alreadyConnectedAs = searchParams.get('already');
      if (success === 'instagram_connected' && alreadyConnectedAs) {
        toast.warning(tSwitch('alreadyConnected', { handle: alreadyConnectedAs }), {
          duration: 30000,
          description: tSwitch('alreadyConnectedDescription'),
          action: {
            label: tSwitch('action'),
            onClick: () => useDifferentAccountRef.current('instagram'),
          },
        });
        loadSocialAccounts();
        return;
      }

      switch (success) {
        case 'x_connected':
          toast.success(tConnectedToasts('x'), readyToPostOptions);
          break;
        case 'linkedin_connected':
          toast.success(tConnectedToasts('linkedin'), readyToPostOptions);
          break;
        case 'facebook_connected':
          toast.success(tConnectedToasts('facebook'), wrongAccountToastOptions('facebook'));
          break;
        case 'threads_connected':
          toast.success(tConnectedToasts('threads'), wrongAccountToastOptions('threads'));
          break;
        case 'youtube_connected':
          toast.success(tConnectedToasts('youtube'), readyToPostOptions);
          break;
        case 'instagram_connected':
          toast.success(tConnectedToasts('instagram'), wrongAccountToastOptions('instagram'));
          break;
        case 'tiktok_connected':
          toast.success(tConnectedToasts('tiktok'), readyToPostOptions);
          break;
        case 'pinterest_connected':
          toast.success(tConnectedToasts('pinterest'), readyToPostOptions);
          break;
        // A card was already on file, so the connection went through without a
        // checkout. Says so explicitly: a silent charge the user was never told
        // about is how a pay-per-use model earns a chargeback.
        case 'account_added_to_subscription':
          toast.success(tConnectedToasts('addedToSubscription'));
          break;
        // The return leg of a PAID checkout, and the last billing code with no
        // case of its own — it fell to the generic "social account connected!"
        // toast, which is the wrong thing to say to someone who has just been
        // charged and wants to know what they bought.
        //
        // No event here. `account_billing_activated` is emitted by the webhook,
        // which owns that moment authoritatively and does not need this page to
        // ever load; a browser copy would double-count it.
        case 'account_billing_started':
          toast.success(tConnectedToasts('billingStarted'));
          break;
        default:
          toast.success(tConnectedToasts('default'), readyToPostOptions);
      }
      loadSocialAccounts();
    } else if (error) {
      // No `social_connect_failed` here. The event is emitted server-side by
      // the callbacks themselves (`captureSocialConnectFailed`), which is the
      // only place that knows *why*; firing a second copy from the browser
      // would double-count every path that already reports.
      //
      // Was a substring sniff on the English prose the callbacks passed through
      // ("social account limit" / "limit reached"), which is why the refusal
      // could never be translated: translating it broke the match. The callbacks
      // now send the `social_account_limit_reached` code instead, so it joins
      // the switch like every other outcome.
      {
        const platformName = signInName(searchParams.get('platform'));
        switch (error) {
          // The user pressed Cancel on the provider's consent screen. A choice,
          // not a failure, so it is not red.
          case 'connect_cancelled':
            if (platformName) {
              toast.info(tErrorToasts('connectCancelled', { platform: platformName }), { duration: 6000 });
            } else {
              toast.info(tErrorToasts('connectCancelledGeneric'), { duration: 6000 });
            }
            break;
          // The provider's login took longer than the connect state lives
          // (see `bad-connect-state.ts`). Nothing failed on either side; the
          // fix is simply to go again.
          case 'connect_expired':
            toast.info(
              platformName
                ? tErrorToasts('connectExpired', { platform: platformName })
                : tErrorToasts('connectExpiredGeneric'),
              { duration: 10000 }
            );
            break;
          // The connect routes' own pre-check, forwarded here by /home.
          case 'account_limit_reached':
          case 'social_account_limit_reached':
            toast.error(tErrorToasts('socialAccountLimitReached'), { duration: 6000 });
            break;
          // Free/Pro plans: over Free's 3 or the trial's 10. The answer is Pro.
          case 'plan_account_limit':
            setUpgradeReason(planLimitReason);
            break;
          // Past the self-serve ceiling the answer is not "upgrade" — there is
          // nothing above this to upgrade to. See SELF_SERVE_ACCOUNT_CEILING.
          case 'social_account_ceiling_reached':
            toast.error(
              tErrorToasts('socialAccountCeilingReached', {
                ceiling: SELF_SERVE_ACCOUNT_CEILING,
              }),
              { duration: 10000 }
            );
            break;
          // Closing the Stripe tab is a decision, not a failure. It arrives
          // here because `cancel_url` is a redirect back to this page, and
          // without a case it fell to the red "an error occurred connecting
          // your account" — which told a user who had just declined to pay
          // that something had broken. The account is parked and the pending
          // strip below carries the "Finish setup" CTA.
          case 'account_billing_cancelled':
            // The ONE abandonment leg only the browser can see: Stripe emits
            // nothing when someone presses back on its page, and the `expired`
            // webhook is a day away. Lossy behind ad blockers, which is why
            // the webhook and the 48h sweep emit the same event with a
            // different `reason` — this is the fast signal, not the only one.
            //
            // `released_accounts: 0` is the point rather than a gap: a returned
            // checkout leaves the accounts parked and resumable through the
            // pending strip below, and only `expired` and `swept` discard the
            // tokens. A count here would erase the difference between a
            // recoverable abandonment and a destroyed one.
            trackEvent(EVENTS.ACCOUNT_CHECKOUT_ABANDONED, {
              reason: 'returned',
              released_accounts: 0,
            });
            toast.info(tErrorToasts('accountBillingCancelled'), { duration: 8000 });
            break;
          // This one IS a failure: the checkout could not be created, so there
          // is nothing to come back to. Named rather than left to the default
          // so the message says what to do.
          case 'account_billing_unavailable':
            toast.error(tErrorToasts('accountBillingUnavailable'));
            break;
          case 'x_auth_failed':
            toast.error(tFailedToasts('x'), tryAgainOptions('x'));
            break;
          case 'linkedin_auth_failed':
            toast.error(tFailedToasts('linkedin'), tryAgainOptions('linkedin'));
            break;
          case 'facebook_connection_failed':
          case 'facebook_auth_failed':
            toast.error(tFailedToasts('facebook'), tryAgainOptions('facebook'));
            break;
          case 'facebook_invalid_scope':
            toast.error(tErrorToasts('facebookInvalidScope'));
            break;
          case 'facebook_user_denied':
            toast.error(tErrorToasts('facebookUserDenied'));
            break;
          case 'threads_auth_failed':
            toast.error(tFailedToasts('threads'), tryAgainOptions('threads'));
            break;
          case 'youtube_auth_failed':
            toast.error(tFailedToasts('youtube'), tryAgainOptions('youtube'));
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
            toast.error(tFailedToasts('tiktok'), tryAgainOptions('tiktok'));
            break;
          case 'tiktok_config_missing':
            toast.error(tConfigToasts('tiktok'));
            break;
          case 'tiktok_coming_soon':
            toast.info(tErrorToasts('tiktokComingSoon'), { duration: 8000 });
            break;
          case 'pinterest_auth_failed':
            toast.error(tFailedToasts('pinterest'), tryAgainOptions('pinterest'));
            break;
          case 'pinterest_config_missing':
            toast.error(tConfigToasts('pinterest'));
            break;
          case 'instagram_auth_failed':
            toast.error(tFailedToasts('instagram'), tryAgainOptions('instagram'));
            break;
          case 'instagram_insufficient_role':
            toast.error(tErrorToasts('instagramInsufficientRole'), { duration: 8000 });
            break;
          // Facebook returned no Pages: a personal profile with
          // no Page, or a Page left unticked in Meta's "choose Pages" step. The
          // recovery panel above the picker says which and links the way out;
          // `no_facebook_pages_retry_business` additionally offers business
          // access, for a Page owned by a Meta Business portfolio that
          // `/me/accounts` cannot see without `business_management`.
          case 'no_facebook_pages':
          case 'no_facebook_pages_retry_business':
            setFacebookNoPages(error);
            break;
          case 'connection_failed':
            toast.error(tErrorToasts('connectionFailed'));
            break;
          // Typically a code that expired or was already spent by an earlier
          // delivery of the same callback, so the honest advice is to go again.
          case 'token_exchange_failed':
          case 'no_access_token':
            toast.error(
              platformName
                ? tErrorToasts('tokenExchangeFailedPlatform', { platform: platformName })
                : tErrorToasts('tokenExchangeFailed'),
              { duration: 8000 }
            );
            break;
          case 'profile_fetch_failed':
          case 'user_info_fetch_failed':
          case 'no_user_info':
            toast.error(tErrorToasts('profileFetchFailed'));
            break;
          case 'linkedin_connection_failed':
            toast.error(tFailedToasts('linkedin'));
            break;
          case 'youtube_connection_failed':
            toast.error(tFailedToasts('youtube'));
            break;
          // The callback came back without a usable `code`/`state`. Nothing to
          // retry from here but the whole connect.
          case 'missing_parameters':
          case 'invalid_state':
          case 'threads_auth_invalid':
            toast.error(tErrorToasts('connectRestart'), { duration: 8000 });
            break;
          default:
            // Always the translated fallback. This used to show the raw query
            // string when it was longer than 50 characters, which is how
            // untranslated server prose reached the user. Every callback now
            // sends a code; anything unrecognised is a bug to fix here, not
            // text to forward.
            toast.error(tErrorToasts('default'));
        }
      }
      const cleanParams = new URLSearchParams(window.location.search);
      cleanParams.delete('success');
      cleanParams.delete('error');
      cleanParams.delete('platform');
      cleanParams.delete('details');
      const cleanSearch = cleanParams.toString();
      window.history.replaceState({}, '', window.location.pathname + (cleanSearch ? `?${cleanSearch}` : ''));
    }
  }, [searchParams, loadSocialAccounts, currentWorkspace?.id, user?.uid, tConnectedToasts, tFailedToasts, tConfigToasts, tErrorToasts, tSwitch]);

  useEffect(() => {
    if (currentWorkspace?.id && user?.uid) {
      loadSocialAccounts();
    }
  }, [currentWorkspace?.id, user?.uid, loadSocialAccounts]);

  useEffect(() => {
    const id = searchParams.get('paywall');
    if (!id) return;
    setPaywall({ id, platform: searchParams.get('platform') ?? '' });
    const cleanParams = new URLSearchParams(window.location.search);
    cleanParams.delete('paywall');
    cleanParams.delete('platform');
    const cleanSearch = cleanParams.toString();
    window.history.replaceState({}, '', window.location.pathname + (cleanSearch ? `?${cleanSearch}` : ''));
  }, [searchParams]);

  // How many scheduled posts would be stranded by the disconnect. They stay
  // bound to this account and fail at their slot, and a reconnect of a
  // DIFFERENT account does not rescue them (2026-10-13: two scheduled posts
  // lost that way after an X "use a different account" reconnect).
  const [strandedScheduled, setStrandedScheduled] = useState<number | null>(null);

  const handleDisconnectAccount = (accountId: string, accountName: string, platform: string) => {
    setPendingDisconnect({ accountId, accountName, platform });
    setStrandedScheduled(null);
    setDisconnectDialogOpen(true);
    if (!currentWorkspace?.id) return;
    getCountFromServer(
      query(
        collection(db, 'posts'),
        where('workspaceId', '==', currentWorkspace.id),
        where('accountId', '==', accountId),
        where('status', '==', 'scheduled')
      )
    )
      .then((snap) => setStrandedScheduled(snap.data().count))
      .catch((error) => {
        // error-reporting: log-only — the warning is a courtesy; the dialog
        // still disconnects correctly without it.
        console.warn('Could not count scheduled posts for the disconnect warning:', error);
      });
  };

  const confirmDisconnect = async () => {
    if (!pendingDisconnect) return;

    const { accountId, platform: disconnectedPlatform } = pendingDisconnect;

    try {
      // Server-side, not a client `updateDoc`. Disconnecting releases a billing
      // slot, and billing state must not be writable from a browser — the
      // Firestore rule that currently allows it is closed in a follow-up, which
      // it cannot be until every writer moves here.
      if (!user) {
        toast.error(tToasts('disconnectError'));
        return;
      }
      const token = await user.getIdToken();
      const response = await fetch(`/api/socials/${accountId}/disconnect`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) {
        throw await apiResponseError(response, 'Failed to disconnect account');
      }

      setAccounts(prev => prev.filter(acc => acc.id !== accountId));
      // A reconnect of this platform in the next few minutes most likely means
      // "that was the wrong account" — see handleConnect.
      rememberDisconnect(disconnectedPlatform);
      // Recount rather than decrement locally. The disconnect has already
      // committed server-side by here, and the number is owner-wide, so
      // guessing at it is how the sidebar and this page drift apart again.
      refreshOwnerAccountCount();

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
        // The connect route now authenticates the initiator, so carry the ID
        // token the same way handleConnect does (a server redirect cannot).
        const reauthUrl = new URL(data.redirectUrl);
        reauthUrl.searchParams.set('token', token);
        markConnectStarted(platform);
        window.location.href = reauthUrl.toString();
      } else {
        throw new Error('No redirect URL provided');
      }
    } catch (error) {
      reportClientFailure(error, 'socials_tab.reauthenticate');
      const errorMessage = error instanceof Error ? error.message : tToasts('reauthError');
      toast.error(errorMessage, { id: `reauth-${accountId}` });
    }
  };

  const handleConnect = async (
    platform: 'linkedin' | 'x' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'tiktok' | 'pinterest',
    // Facebook only. The default connect asks for the page scopes alone,
    // because adding `business_management` flips Meta into Business Login and
    // puts a portfolio wizard in front of every user. This is the escalation
    // for the ones whose page turns out to be owned by a portfolio, offered
    // only after a first attempt came back with no pages.
    options?: { businessAccess?: boolean; switchAccount?: boolean; recovery?: string }
  ) => {
    if (!user?.uid) {
      toast.error(tToasts('mustBeLoggedIn'));
      return;
    }

    const url = new URL(`/api/socials/${platform}/connect`, window.location.origin);
    url.searchParams.set('workspaceId', workspaceId);
    url.searchParams.set('userId', user.uid);
    if (options?.businessAccess) {
      url.searchParams.set('businessAccess', 'true');
    }
    // Which recovery path sent this connect, for `social_connect_started`.
    if (options?.recovery) {
      url.searchParams.set('recovery', options.recovery);
    }
    // A fresh provider login only when the user has said "not this account":
    // explicitly, or by reconnecting a platform they disconnected minutes ago.
    // Every other connect keeps the passwordless path.
    if (canForceLogin(platform) && (options?.switchAccount || recentlyDisconnected(platform))) {
      url.searchParams.set('switchAccount', 'true');
    }
    // A restart of a connect an AI's chat started; see the `?connect=` effect.
    if (chatOriginRef.current) {
      url.searchParams.set(CHAT_ORIGIN_PARAM, 'mcp');
    }

    // The connect route authenticates the initiator and never trusts the
    // query-string userId. It takes a two-minute ticket, not the ID token:
    // this URL is logged, and an ID token in it signs in as the user.
    try {
      url.searchParams.set('ticket', await fetchConnectTicket(user, workspaceId));
    } catch (error) {
      reportClientFailure(error, 'socials_tab.connect_ticket', { platform });
      toast.error(tToasts('connectStartFailed'));
      return;
    }

    markConnectStarted(platform);
    window.location.href = url.toString();
  };

  /**
   * Connect another account on a platform whose login is session-bound.
   *
   * Threads has no forced-login parameter, so the honest answer there is how
   * to switch on Threads' side; everything else goes back through the provider
   * with its login screen shown.
   */
  const handleUseDifferentAccount = (platform: string) => {
    if (!canForceLogin(platform)) {
      toast.info(tSwitch('threadsHint'), { duration: 10000 });
      return;
    }
    void handleConnect(platform as 'instagram' | 'facebook', { switchAccount: true });
  };
  useEffect(() => {
    useDifferentAccountRef.current = handleUseDifferentAccount;
  });

  // `?connect=<platform>` (see `connect-intent.ts`): start that connect once,
  // as soon as there is a user to take a token from. The param is stripped
  // first, so coming Back from the provider's screen does not start it again.
  //
  // Instagram asks the Professional-account question first, exactly as its
  // button does: the auto-start used to skip it, and a personal account then
  // hit Instagram's own refusal with nothing here to explain it. That check
  // needs the account list, so an Instagram intent waits for it to load.
  //
  // An expired chat link lands here too (`connect-auth.ts`), with the `mcp`
  // connect-origin cookie set. The restarted connect carries it on, so it
  // still finishes on the "go back to your AI" screen.
  const connectIntentRef = useRef(false);
  const chatOriginRef = useRef(false);
  useEffect(() => {
    if (connectIntentRef.current || !user?.uid) return;
    const platform = parseConnectIntent(searchParams.get(CONNECT_PARAM));
    if (!platform) return;
    if (platform === 'instagram' && accountsLoading) return;
    connectIntentRef.current = true;
    chatOriginRef.current = readMcpConnectOrigin();
    const cleanParams = new URLSearchParams(window.location.search);
    cleanParams.delete(CONNECT_PARAM);
    const cleanSearch = cleanParams.toString();
    window.history.replaceState({}, '', window.location.pathname + (cleanSearch ? `?${cleanSearch}` : ''));
    if (
      platform === 'instagram' &&
      instagramCheckNeeded(accounts.some((a) => a.platform === 'instagram'))
    ) {
      setInstagramCheckOpen(true);
      return;
    }
    void handleConnect(platform);
    // handleConnect is recreated every render; this is a once-per-mount trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, searchParams, accountsLoading]);

  const resumeCheckout = async (accountId: string, trigger?: 'paywall_prompt') => {
    if (!user) return;
    setResumingCheckout(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/socials/${accountId}/resume-checkout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: trigger ? JSON.stringify({ trigger }) : undefined,
      });
      if (!response.ok) throw await apiResponseError(response, 'Could not resume checkout');
      const result = (await response.json()) as { url?: string; activated?: boolean };
      // The account was absorbed by an existing subscription rather than
      // needing a card, so there is nowhere to navigate to. Reload the list
      // instead — the pending banner has just stopped being true.
      if (result.activated) {
        toast.success(tPending('activated'));
        setResumingCheckout(false);
        setPaywall(null);
        await loadSocialAccounts();
        return;
      }
      if (!result.url) throw new Error('Checkout response carried no url');
      window.location.href = result.url;
    } catch (error) {
      reportClientFailure(error, 'socials_tab.resume_checkout');
      toast.error(tPending('resumeError'));
      setResumingCheckout(false);
    }
  };

  /**
   * `PaywallDialog`'s swap: free one slot, then let the parked account take it.
   *
   * Two existing calls rather than a new endpoint. The disconnect route already
   * releases the slot and moves the Stripe quantity; `resume-checkout` already
   * activates a parked account when the allowance has room, which the
   * disconnect has just made. If the second call fails the parked account stays
   * in the pending rows, where "Finish setup" activates it for free.
   */
  const swapIntoPaywall = async (replaceId: string) => {
    if (!user || !paywall) return;
    try {
      const token = await user.getIdToken();
      const off = await fetch(`/api/socials/${replaceId}/disconnect`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!off.ok) throw await apiResponseError(off, 'Could not disconnect the account being swapped out');
      const response = await fetch(`/api/socials/${paywall.id}/resume-checkout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ trigger: 'paywall_swap' }),
      });
      if (!response.ok) throw await apiResponseError(response, 'Could not activate the swapped-in account');
      const result = (await response.json()) as { url?: string; activated?: boolean };
      // Still over the allowance after the disconnect (a comp shrank, or an
      // account connected elsewhere meanwhile): the server opened Checkout.
      if (result.url) {
        window.location.href = result.url;
        return;
      }
      toast.success(tPaywall('swapped'));
      setPaywall(null);
      await loadSocialAccounts();
    } catch (error) {
      reportClientFailure(error, 'socials_tab.paywall_swap');
      toast.error(tPaywall('swapError'));
      await loadSocialAccounts();
    }
  };

  /**
   * Give back a parked account instead of paying for it.
   *
   * The only exits used to be pay, or wait 48 hours for
   * `cron/billing-reconcile` to sweep it. A parked account is
   * `isActive: false`, so it never reaches `ConnectedAccountsList` and never
   * gets the row whose menu holds Disconnect — the user could see it named in
   * the banner and had no way to act on it.
   *
   * Reuses the disconnect endpoint, which now records a parked account as
   * abandoned rather than released, so clicking this and letting the sweep run
   * produce the same state and discard the same tokens.
   */
  const releasePending = async (accountId: string) => {
    if (!user) return;
    setReleasingPendingId(accountId);
    try {
      const token = await user.getIdToken();
      // POST, not DELETE. The route exports only `POST`, so `DELETE` was a 405
      // every single time — Remove could never have worked, and the failure
      // surfaced as "Couldn't remove the account. Please try again", which
      // reads like something transient rather than a method that does not
      // exist. `confirmDisconnect` above calls the same endpoint correctly.
      const response = await fetch(`/api/socials/${accountId}/disconnect`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw await apiResponseError(response, 'Could not remove pending account');
      toast.success(tPending('removed'));
      await loadSocialAccounts();
    } catch (error) {
      reportClientFailure(error, 'socials_tab.release_pending');
      toast.error(tPending('removeError'));
    } finally {
      setReleasingPendingId(null);
    }
  };

  return (
    <>
      {/* An account connected but not yet paid for. Without this the user sees
          nothing at all: it is `isActive: false`, so it is absent from the list
          below, and they are left with a platform that looks unconnected after
          they just connected it. */}
      {pendingAccounts.length > 0 && (
        <div className="mb-6 border-[1.5px] border-ink bg-flame-tint p-4 flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="grow">
            <p className="font-sans text-[13px] font-semibold text-ink">
              {tPending('title', { count: pendingAccounts.length })}
            </p>
            <p className="font-sans text-[12px] text-ink-soft mt-0.5">
              {tPending('body', {
                accounts: pendingAccounts.map((a) => a.accountName || a.platform).join(', '),
              })}
            </p>
          </div>
        </div>
      )}

      {/* One row per parked account.
          The single shared button called `resumeCheckout(pendingAccounts[0].id)`
          — always the first — so with two pending it named both and paid for
          one, with nothing saying which. Per-account rows make the target
          explicit and give each one a way out. */}
      {pendingAccounts.length > 0 && (
        <div className="mb-6 -mt-4 border-[1.5px] border-t-0 border-ink divide-y-[1.5px] divide-ink">
          {pendingAccounts.map((pending) => {
            const brand = PLATFORM_BRAND[pending.platform as keyof typeof PLATFORM_BRAND];
            const name = pending.accountName || pending.platform;
            const handle = pending.accountHandle?.replace(/^@/, '');
            return (
            <div
              key={pending.id}
              className="flex flex-col sm:flex-row sm:items-center gap-3 px-4 py-3 bg-paper"
            >
              {/* Same identity block as `ConnectedAccountsList`, deliberately.
                  These rows named the account and nothing else, so two parked
                  LinkedIn connections read as two identical lines and the only
                  way to tell which was which — or which network either was —
                  was to finish a checkout and see what appeared. The platform
                  mark is the thing you scan a connection list for; the handle
                  is what separates two accounts with the same display name. */}
              <div className="grow min-w-0 flex items-center gap-[11px]">
                <span className="w-[30px] h-[30px] shrink-0 flex items-center justify-center bg-band border border-[#D8D3C9] rounded-[4px]">
                  {brand ? (
                    <Image
                      src={brand.logo}
                      alt=""
                      width={15}
                      height={15}
                      className="object-contain w-[15px] h-[15px]"
                      unoptimized
                    />
                  ) : null}
                </span>
                <span className="flex flex-col gap-px min-w-0">
                  <span className="font-sans text-[14px] font-semibold text-ink truncate">
                    {name}
                  </span>
                  {handle && handle.toLowerCase() !== name.toLowerCase() && (
                    <span className="font-mono text-[11px] text-ink-muted truncate">@{handle}</span>
                  )}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  className="font-sans text-[12px] text-ink-soft underline underline-offset-2 hover:text-ink disabled:opacity-50"
                  disabled={releasingPendingId === pending.id}
                  onClick={() => releasePending(pending.id)}
                >
                  {releasingPendingId === pending.id
                    ? tPending('removing')
                    : tPending('remove')}
                </button>
                <RaisedButton
                  variant="primary"
                  className="px-4 py-2 text-[13px] font-semibold"
                  disabled={resumingCheckout || releasingPendingId === pending.id}
                  onClick={() => resumeCheckout(pending.id)}
                >
                  {resumingCheckout ? tPending('resuming') : tPending('cta')}
                </RaisedButton>
              </div>
            </div>
            );
          })}
        </div>
      )}

      {/* Platform Connect Strip */}
      {/* One flat row of eight, not a grid of raised cards. The picker is a
          control; the connected list below it is the content, and the cards
          made those two read the other way round. `id` is the scroll target for
          the topbar's Connect account button and the billing strip's. */}
      {facebookNoPages && (
        <FacebookPageRecovery
          reason={facebookNoPages}
          onDismiss={() => setFacebookNoPages(null)}
          onRetry={({ businessAccess }) =>
            handleConnect('facebook', { businessAccess, recovery: FACEBOOK_PAGE_RECOVERY })
          }
        />
      )}
      <p className="font-mono text-[10px] font-semibold tracking-[0.13em] uppercase text-[#8C857D] mb-3">
        {tSection('add')}
      </p>
      {/* `tabIndex={-1}`: the grid is not interactive itself — every tile inside
          is its own button — but it has to be focusable for the two "Connect
          account" controls that scroll here to land focus on it. That is what
          makes them work with a keyboard, and what announces the grid instead
          of moving the viewport in silence. `outline-none` because the ring
          flash those controls add is the visible affordance; a focus outline on
          a div nobody tabbed to reads as a rendering artefact. */}
      <div
        id="add-account"
        tabIndex={-1}
        className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-2.5 mb-4 scroll-mt-24 outline-none"
      >
        {PLATFORM_ORDER.map((platform) => (
          <SocialIconButton
            key={platform}
            platform={platform}
            onConnect={() => {
              // Said before the platform's sign-in, not after it: a refusal
              // once the user has authorised reads as a bait and switch.
              if (atPlanLimit) {
                setUpgradeReason(planLimitReason);
                return;
              }
              if (
                platform === 'instagram' &&
                instagramCheckNeeded(accounts.some((a) => a.platform === 'instagram'))
              ) {
                setInstagramCheckOpen(true);
                return;
              }
              void handleConnect(platform);
            }}
            disabled={isLimitReached}
            nextAccountPrice={nextAccountPrice}
            comingSoon={isConnectComingSoon(platform, user?.uid)}
          />
        ))}
      </div>

      {instagramCheckOpen && (
        <div className="mb-4">
          <InstagramAccountCheck
            surface="connections"
            onContinue={() => {
              setInstagramCheckOpen(false);
              void handleConnect('instagram');
            }}
            onCancel={() => setInstagramCheckOpen(false)}
          />
        </div>
      )}

      {plans && plans.accountsPaused > 0 && (
        <div
          role="status"
          className="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-[4px] border-[1.5px] border-ink bg-band px-3.5 py-3"
        >
          <p className="font-sans text-[13px] leading-[1.45] text-ink">
            {tPlans('paused.body', {
              count: plans.accountsPaused,
              limit: plans.accountLimit ?? plans.accountsUsed,
            })}
          </p>
          <RaisedButton
            variant="primary"
            onClick={() => setUpgradeReason('paused')}
            className="shrink-0 px-4 py-2 rounded-[4px] font-sans text-[13px] font-semibold"
          >
            {tPlans('paused.upgrade')}
          </RaisedButton>
        </div>
      )}

      <PlanUpgradeDialog
        open={upgradeReason !== null}
        onOpenChange={(open) => {
          if (!open) setUpgradeReason(null);
        }}
        reason={upgradeReason ?? planLimitReason}
        returnPath={`/workspace/${workspaceId}/connections`}
        currentTier={plans?.tier}
        accountsHeld={connectedCount + (plans?.accountsPaused ?? 0)}
      />

      {/* The wall, said on the page. It used to live only in the chips' hover
          tooltip, which never opens on touch — so on a phone eight greyed
          buttons did nothing and nothing said why. */}
      {isLimitReached && (
        <div
          role="status"
          className="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-[4px] border-[1.5px] border-ink bg-band px-3.5 py-3"
        >
          <p className="font-sans text-[13px] leading-[1.45] text-ink">
            {tPlatforms('accountLimitReached')}
          </p>
          <RaisedButton
            variant="primary"
            onClick={() => router.push(`/${locale}/billing`)}
            className="shrink-0 px-4 py-2 rounded-[4px] font-sans text-[13px] font-semibold"
          >
            {tPlatforms('accountLimitAction')}
          </RaisedButton>
        </div>
      )}

      {/* What each platform needs you to have ALREADY, before the button works.
          Six of the eight gate on something, and every one of those gates is
          enforced on the platform's side — so the user is redirected away,
          refused there, and never returns to see the toast we wrote. In prd
          that reads as silence: `facebook/callback` was not reached
          across several attempts, and one user tried Instagram four times in 90
          seconds with nothing telling her that a personal account cannot
          connect.

          Rendered here rather than on the chips because the chips are eight
          across at xl and two across on a phone — there is no room for a second
          line in either — and because the tooltip that carries the same copy
          does not open on touch. */}
      <div className="mb-4 rounded-[4px] border-[1.5px] border-[#D8D3C9] bg-paper px-3 py-2.5">
        <p className="font-mono text-[10px] font-semibold tracking-[0.13em] uppercase text-[#8C857D] mb-1.5">
          {tRequirements('heading')}
        </p>
        <ul className="space-y-1">
          {PLATFORMS_WITH_REQUIREMENT.filter((platform) => !isConnectComingSoon(platform, user?.uid)).map((platform) => (
            <li
              key={platform}
              className="font-sans text-[11px] leading-[1.45] text-[#6B6560]"
            >
              <span className="font-semibold text-ink">
                {PLATFORM_BRAND[platform].name}
              </span>{' '}
              {tPlatforms(`${platform}.requirement`)}
            </li>
          ))}
        </ul>
      </div>

      {/* Connected Accounts */}
      {/* Counts THIS workspace, which is the list underneath it. It used to
          print the owner-wide billing count instead, so a user with accounts
          in another workspace got "6 connected" sitting on top of "No social
          accounts connected yet". The allowance and the price are one element
          further down, in the billing strip, where they are owner-wide and say
          so. */}
      <div className="flex items-center justify-between gap-3 pt-4 border-t border-rule mb-3">
        <span className="font-mono text-[10px] font-semibold tracking-[0.13em] uppercase text-[#8C857D]">
          {tSection('connected')}
        </span>
        <span className="font-sans text-[12px] text-ink-muted tabular-nums">
          {tSection('inWorkspace', { count: accounts.length })}
        </span>
      </div>

      {accountsLoading ? (
        <div className="flex items-center justify-center py-12">
          <BrandedLoading />
        </div>
      ) : accounts.length > 0 ? (
        <>
          {/* Above the list, not inside it: a health pill in a row is something
              you find only if you go looking, and "your posts are about to stop
              going out" is the one state worth interrupting someone for. */}
          <AccountAttentionBanner
            accounts={accounts}
            onReauthenticate={handleReauthenticateAccount}
          />
          <ConnectedAccountsList
            accounts={accounts}
            onDisconnect={handleDisconnectAccount}
            onRefresh={handleRefreshAccount}
            onReauthenticate={handleReauthenticateAccount}
            onUseDifferentAccount={handleUseDifferentAccount}
            onRowClick={(accountId) => router.push(`/${locale}/workspace/${workspaceId}/socials/account/${accountId}`)}
          />
        </>
      ) : (
        <div className="border border-[#D8D3C9] rounded-[4px] bg-band py-16 text-center">
          <Share2 className="w-8 h-8 text-[#999999] mx-auto mb-4" />
          <h3 className="text-[18px] font-semibold text-[#1A1A1A] mb-1.5">
            {tEmpty('title')}
          </h3>
          <p className="font-sans text-[13px] text-[#777777] max-w-md mx-auto leading-[1.55]">
            {tEmpty('description')}
          </p>
        </div>
      )}

      <PaywallDialog
        // An unlimited allowance never parks an account, so never has a price.
        open={paywall !== null && allowance !== null}
        onOpenChange={(open) => {
          if (!open) setPaywall(null);
        }}
        pending={pendingAccounts.find((a) => a.id === paywall?.id) ?? null}
        platform={paywall?.platform ?? ''}
        allowance={allowance ?? 0}
        price={ACCOUNT_PRICE_USD}
        onAdd={() => (paywall ? resumeCheckout(paywall.id, 'paywall_prompt') : Promise.resolve())}
        onSwap={swapIntoPaywall}
      />

      {/* Disconnect Confirmation Dialog */}
      <AlertDialog open={disconnectDialogOpen} onOpenChange={setDisconnectDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {tDialog('disconnectTitle')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {tDialog('disconnectDescription', { accountName: pendingDisconnect?.accountName || '' })}
            </AlertDialogDescription>
            {strandedScheduled !== null && strandedScheduled > 0 && (
              <p className="font-sans text-[13px] leading-snug text-ink" role="note">
                {tDialog('disconnectScheduledWarning', {
                  count: strandedScheduled,
                  accountName: pendingDisconnect?.accountName || '',
                })}
              </p>
            )}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              {tDialog('cancel')}
            </AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirmDisconnect}>
              {tActions('disconnect')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
