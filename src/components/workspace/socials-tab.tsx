'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { ApiResponseError, apiResponseError, reportClientFailure } from '@/lib/client-failure';
import { fetchConnectTicket, reauthConnectUrl } from '@/lib/socials/connect-ticket-client';
import { CHAT_ORIGIN_PARAM, readMcpConnectOrigin, takeConnectLoginType } from '@/lib/socials/connect-origin';
import { reportHandledError } from '@/lib/error-reporting';
import { trackEvent } from '@/lib/analytics';
import { EVENTS } from '@/lib/events';
import { useTranslations, useLocale } from 'next-intl';
import { useSearchParams, useRouter } from 'next/navigation';
import Image from 'next/image';
import { useWorkspace } from '@/contexts/workspace-context';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { toast } from 'sonner';
import { useAuth } from '@/components/auth/auth-context';
import { canUsePlatform } from '@/lib/platforms/gated';
import { db } from '@/lib/firebase';
import { collection, query, where, getDocs, getCountFromServer } from 'firebase/firestore';
import type { SocialAccount } from '@/types/database';
import { useSubscription } from '@/hooks/use-subscription';
import { useOwnerAccountCount } from '@/hooks/use-owner-account-count';
import { useWorkspaceLimits } from '@/hooks/use-workspace-limits';
import { Link } from '@/i18n/routing';
import { monthlyQuotaView } from '@/lib/limits/limits-view';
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
import {
  InstagramAccountCheck,
  forgetInstagramConfirmed,
  instagramCheckNeeded,
  preferInstagramLoginNext,
  takeInstagramLoginNext,
} from '@/components/socials/instagram-account-check';
import { ConnectedAccountsList } from '@/components/socials/connected-accounts-list';
import { INSTAGRAM_LOGIN_VIA_PARAM, instagramLoginProps } from '@/lib/socials/instagram-login-type';
import { browserConnectDevice, metaConnectDeviceProps } from '@/lib/socials/connect-device';
import { ADD_RETURNED_HANDLES_PARAM, ADD_RETURNED_SESSION_PARAM } from '@/lib/socials/instagram-returned-params';
import {
  FacebookPageRecovery,
  type FacebookRecoveryReason,
} from '@/components/socials/facebook-page-recovery';
import { facebookPanelRecovery } from '@/lib/socials/facebook-page-recovery';
import { FACEBOOK_NO_NEW_PAGE, LOST_PAGES_PARAM, parseLostPages } from '@/lib/socials/facebook-callback-pages';
import { FacebookKeepPagesDialog } from '@/components/socials/facebook-keep-pages-dialog';
import { YouTubeChannelRecovery } from '@/components/socials/youtube-channel-recovery';
import { YOUTUBE_CHANNEL_RECOVERY } from '@/lib/socials/youtube-channel-recovery';
import { YOUTUBE_CHANNEL_PARAM, YOUTUBE_SAME_CHANNEL_PARAM } from '@/lib/socials/youtube-direct-connect';
import { InstagramDeclineRecovery } from '@/components/socials/instagram-decline-recovery';
import { AccountSwitchNoticePanel, type AccountSwitchNotice } from '@/components/socials/account-switch-notice';
import {
  hasConnectGuide,
  localizedConnectGuideHref,
  type ConnectGuidePlatform,
  type ConnectGuideSection,
} from '@/lib/socials/connect-guides';
import { INSTAGRAM_DECLINED_VIA_PARAM } from '@/lib/socials/instagram-decline-guide';
import {
  PLATFORM_BRAND,
  PLATFORM_ORDER,
  byConnectOrder,
  type SocialPlatform,
} from '@/components/socials/platform-brand';
import { AddNetworkPanel, NetworkChips } from '@/components/connections/add-network-panel';
import { InstagramLoginChoice } from '@/components/connections/instagram-login-choice';
import { flatButtonClass } from '@/components/ui/flat-button';
import { CreditCard, PauseCircle } from 'lucide-react';
import { PaywallDialog } from '@/components/connections/paywall-dialog';
import { NextAccountDialog } from '@/components/connections/next-account-dialog';
import { ChooseActiveDialog } from '@/components/connections/choose-active-dialog';
import { useChooseActiveParam } from '@/components/connections/use-choose-active-param';
import { ConnectLimitDialog } from '@/components/connections/connect-limit-dialog';
import { normalizeAccountAllowance, isPayingForAccounts } from '@/lib/billing/account-allowance';
import { ACCOUNT_PRICE_USD } from '@/components/pricing/plan-data';
import { SELF_SERVE_ACCOUNT_CEILING } from '@/lib/plan-limits';
import { getPlatformDisplayName } from '@/lib/platform-utils';
import { accountLimitReason, billingHref, recommendedPlan, type UpgradeReason } from '@/lib/billing/billing-link';
import { isPaidPlan, onPlanBillingExtras, PAID_PLAN_NAMES } from '@/lib/billing/entitlements';
import { CONNECT_PARAM, RECONNECT_PARAM, isConnectComingSoon, parseConnectIntent, parseReconnectTarget } from '@/lib/connections/connect-intent';
import {
  clearPendingConnect,
  markConnectStarted,
  takeAbandonedConnect,
} from '@/lib/connections/pending-connect';
import { arrivedSince, hasConnectOutcome, watchConnectReturn, type AbandonedConnect } from '@/lib/connections/connect-return';
import {
  canForceLogin,
  recentlyDisconnected,
  rememberDisconnect,
  switchAccountHint,
} from '@/lib/socials/switch-account';
import { fetchWorkspaceAccounts, peekWorkspaceAccounts } from '@/lib/socials/workspace-accounts-client';
import { TROUBLESHOOTING_PAGES, connectHelpPath } from '@/lib/troubleshooting-links';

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
  /**
   * Bumped by the page's Connect an account: opens "Add a network" in place
   * of its chip row. A counter, so a second press while it is open is a no-op.
   */
  openRequest?: number;
}

export function SocialsTab({ workspaceId, onAccountsChange, openRequest = 0 }: SocialsTabProps) {
  const tActions = useTranslations('socials.actions');
  const tDialog = useTranslations('socials.dialog');
  const tToasts = useTranslations('socials.toasts');
  const tConnectedToasts = useTranslations('socials.toasts.connected');
  const tFailedToasts = useTranslations('socials.toasts.connectionFailed');
  const tConfigToasts = useTranslations('socials.toasts.configMissing');
  const tErrorToasts = useTranslations('socials.toasts.errors');
  const tConnectGuide = useTranslations('socials.connectGuide');
  const tPending = useTranslations('socials.pendingPayment');
  const tPaywall = useTranslations('socials.paywall');
  const tSwitch = useTranslations('socials.switchAccount');
  const tYouTube = useTranslations('socials.youtubeConnect');
  const tPlatforms = useTranslations('socials.platforms');
  const tPlans = useTranslations('plans');
  const tTable = useTranslations('socials.table');
  const tAdd = useTranslations('socials.addNetwork');
  const tSections = useTranslations('socials.sections');

  const { currentWorkspace } = useWorkspace();
  const { user, access } = useAuth();
  const { subscription, getSubscriptionLimits, loading: subscriptionLoading, refreshSubscription } = useSubscription();
  const tChoose = useTranslations('socials.chooseActive');
  const tLimitDialog = useTranslations('socials.connectLimit');
  const router = useRouter();
  const locale = useLocale();
  const searchParams = useSearchParams();

  // An answer already in (the workspace layout starts the read early) is the
  // first render's: the table draws at its height instead of a loader that
  // the rows then push everything below out of the way of.
  const [initialAccounts] = useState(() => peekWorkspaceAccounts(user?.uid, currentWorkspace?.id));
  const [accounts, setAccounts] = useState<SocialAccount[]>(() => initialAccounts?.accounts ?? []);
  const hasInstagram = accounts.some((a) => a.platform === 'instagram');
  // The post quota and each account's daily cap, refetched when the account
  // list changes (a connect or a disconnect adds or drops a row).
  const limits = useWorkspaceLimits(workspaceId, accounts.length);
  const quota = monthlyQuotaView(limits?.posts);
  const tLimits = useTranslations('socials.limits');
  const [accountsLoading, setAccountsLoading] = useState(initialAccounts === null);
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
  // Plans: the limit is the tier's, and reaching it sends the user to the plan
  // page rather than disabling the buttons. Agency has no limit (extras are
  // billed); Business's sends the user to Scale, and Scale's to Agency.
  const plans = subscription?.billingModel === 'plans' ? (subscription.plans ?? null) : null;
  const atPlanLimit =
    plans !== null &&
    !onPlanBillingExtras(plans) &&
    plans.accountLimit !== null &&
    connectedCount >= plans.accountLimit;
  // A trial's limit is its plan's: a Pro trial has its own line, a Business
  // or Scale trial reads as that plan's limit, and an Agency trial (no card,
  // so no billed extras) says to keep the plan.
  const planLimitReason: UpgradeReason = accountLimitReason(plans?.tier, plans?.trialPlan);
  // The plan as customers say it, for the limit dialog ("Free", "Pro", "Business trial").
  const limitPlanName =
    plans?.tier === 'trial'
      ? tLimitDialog('trialPlan', { plan: PAID_PLAN_NAMES[plans.trialPlan ?? 'builder'] })
      : plans && isPaidPlan(plans.tier)
        ? PAID_PLAN_NAMES[plans.tier]
        : 'Free';
  // No dialog: a plan prompt opens /billing on the plan that answers it.
  const openPlans = (reason: UpgradeReason) =>
    router.push(
      billingHref({
        plan: recommendedPlan(reason, connectedCount + (plans?.accountsPaused ?? 0), plans?.tier),
        reason,
        workspaceId,
      })
    );
  // The legacy plan's limit, only for someone known to be on it. Without the
  // subscription (a failed load, an answer with no billing model) it stays
  // off: the server refuses a connect past the real limit anyway
  // (`connect-limit-precheck.ts`), and guessing the legacy number disabled
  // Connect for trial users with two accounts (#2903).
  const isLegacyBilled = !!subscription && subscription.billingModel !== 'usage' && subscription.billingModel !== 'plans';
  const isLimitReached =
    isLegacyBilled && !subscriptionLoading && maxSocialAccounts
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

  // A card on file: the next connect only adds a seat to the live
  // subscription, with no checkout (`provisionPaidAccount`). Without one, the
  // account is parked and paid for through `PaywallDialog`'s Checkout.
  const payingForAccounts = subscription?.hasAccountSubscription === true;
  // The network whose connect is waiting on `NextAccountDialog`.
  const [nextAccountPlatform, setNextAccountPlatform] = useState<SocialPlatform | null>(null);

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

  const [pendingAccounts, setPendingAccounts] = useState<SocialAccount[]>(() => initialAccounts?.pending ?? []);
  // The network open in "Add a network". Until the user picks one, the first
  // the workspace has not connected yet (see `selectedPlatform` below).
  const [pickedPlatform, setPickedPlatform] = useState<SocialPlatform | null>(null);
  // Whether "Add a network" is open as the panel rather than the chip row.
  const [panelOpen, setPanelOpen] = useState(false);
  // Facebook returned no Pages. A panel rather than a toast: see
  // `FacebookPageRecovery` for why this one outcome needs room to explain.
  const [facebookRecovery, setFacebookRecovery] = useState<FacebookRecoveryReason | null>(null);
  // Facebook Pages the last grant cut off (`facebook-lost-pages.ts`). Read from
  // the URL, which keeps the param until the panel is dismissed, because this
  // page can remount on an OAuth return. Only Pages that do need a reconnect,
  // so a reload after restoring them shows nothing.
  const lostPageIds = new Set(parseLostPages(searchParams.get(LOST_PAGES_PARAM)));
  const lostFacebookPages = accounts
    .filter((a) => a.platform === 'facebook' && a.tokenHealthStatus === 'needs_reconnection' && lostPageIds.has(a.id))
    .map((a) => a.accountName);
  // A Facebook connect or reconnect waiting on `FacebookKeepPagesDialog`.
  const [keepPages, setKeepPages] = useState<{ pages: string[]; go: () => void } | null>(null);
  // YouTube found no channel on the Google account picked: the same kind of
  // panel (`YouTubeChannelRecovery`).
  const [youtubeNoChannel, setYoutubeNoChannel] = useState(false);
  // Instagram declined in Facebook's dialog (Unified Login; the callback adds
  // `declinedVia=unified`, only ever on Instagram): `InstagramDeclineRecovery`,
  // the choice in the open instead of the silent one-try fallback, which left people back in
  // the same dialog, again and again (#3067).
  // `reconnectId` is set when it was "Reconnect with Facebook login" (creator
  // reads): the way on is that same reconnect, never Instagram's own login (#496).
  const [instagramDeclined, setInstagramDeclined] = useState<{ reconnectId: string | null } | null>(null);
  // A connect or reconnect came back with an account other than the one meant
  // (`already=`, `reconnect_wrong_account`): `AccountSwitchNoticePanel`, inline
  // until dismissed or a connect starts, since a toast left with the way out.
  const [accountSwitchNotice, setAccountSwitchNotice] = useState<AccountSwitchNotice | null>(null);
  // The Professional-account question shown before an Instagram connect.
  const [instagramCheckOpen, setInstagramCheckOpen] = useState(false);
  // One more on every Connect press that lands on the check, so a press while
  // it is already open still brings it back on screen (#3451).
  const [instagramCheckNudge, setInstagramCheckNudge] = useState(0);
  // Opened by a return from Instagram with no account, not by a click.
  const [instagramReturned, setInstagramReturned] = useState(false);
  const [releasingPendingId, setReleasingPendingId] = useState<string | null>(null);
  const [resumingCheckout, setResumingCheckout] = useState(false);
  // Set from `?paywall=` when an OAuth connect came back past the allowance;
  // see `PaywallDialog`. Held in state so cleaning the URL does not close it.
  const [paywall, setPaywall] = useState<{ id: string; platform: string } | null>(null);
  // `?choose=active` (the AI's link, the plan-ended banner's) opens the picker, every time.
  const [chooseActiveOpen, setChooseActiveOpen] = useState(false);
  // Connect at the plan's limit: upgrade or swap, before the platform's sign-in (#2698).
  const [connectLimitOpen, setConnectLimitOpen] = useState(false);
  useChooseActiveParam(useCallback(() => setChooseActiveOpen(true), []));

  // Fresh by default: nearly every call follows something that changed the
  // accounts (a connect, a disconnect, an OAuth return). The first load on
  // mount passes `fresh: false` and shares the page's request.
  const loadSocialAccounts = useCallback(async ({ fresh = true }: { fresh?: boolean } = {}) => {
    if (!user?.uid || !currentWorkspace?.id) return;

    try {
      // A first read whose answer is already in (`initialAccounts`) keeps the
      // table on screen rather than flashing the loader over it.
      if (fresh || !peekWorkspaceAccounts(user.uid, currentWorkspace.id)) setAccountsLoading(true);
      // Through the server, which leaves the OAuth tokens out: a member reads
      // these too, and the documents hold the credentials for every account.
      // `pending` are the accounts waiting on a checkout (`isActive: false`),
      // shown so a user back from Stripe sees what they connected.
      const { accounts: accountsData, pending } = await fetchWorkspaceAccounts(user, currentWorkspace.id, { fresh });
      setAccounts(accountsData);
      setPendingAccounts(pending);

      // The owner-wide total lives in `useOwnerAccountCount`, which counts
      // server-side instead of reading every account document to size the
      // array. The sidebar needs the same number, and two components asking
      // Firestore the same question twice is how they drifted apart. Only
      // after a change: on the first load the hook has just read it itself.
      if (fresh) refreshOwnerAccountCount();
      return [...accountsData, ...pending];
    } catch (error) {
      // A 404 is the workspace deleted under this open page (2026-11-05): the
      // server's verdict, counted as `client_flow_failed`, and the redirect
      // away is already on its way, so no toast.
      reportClientFailure(error, 'socials_tab.load_accounts');
      if (!(error instanceof ApiResponseError && error.status === 404)) toast.error(tToasts('loadError'));
    } finally {
      setAccountsLoading(false);
    }
  }, [user, currentWorkspace?.id, tToasts, refreshOwnerAccountCount]);

  // Set below, once `handleUseDifferentAccount` exists. The success toast is
  // built inside the OAuth-callback effect, and its button is clicked long
  // after that effect ran, so it goes through the ref rather than a stale copy.
  const useDifferentAccountRef = useRef<(platform: string, options?: { hinted?: boolean }) => void>(() => {});
  // The same, for the "Connect again" button on a refused sign-in.
  const connectAgainRef = useRef<(platform: string) => void>(() => {});
  // The same, for "Log in as @handle" after a reconnect came back signed in as
  // another account: that reconnect again, with the provider's login screen.
  const reconnectWithLoginRef = useRef<(accountId: string, handle: string, platform: string) => void>(() => {});
  // The same, for "Add @B" after a reconnect came back as an Instagram account
  // not connected here (#158), and for "Choose on Facebook" after Instagram
  // handed back the account already connected.
  const addReturnedRef = useRef<(sessionId: string) => void>(() => {});
  const chooseOnFacebookRef = useRef<() => void>(() => {});

  /**
   * A connect started here came back with no outcome. Run by the mount check
   * below and, for a page that never unloaded (the network's own app opened
   * instead of a page in this tab), by `watchConnectReturn` (#3336).
   *
   * The record is this tab's, but the connect may have finished in another
   * one (#3474: a phone opened the callback in a new tab). So the accounts are
   * read fresh first, which also puts a newly connected one in the list, and
   * an account on that platform connected since the press means there is
   * nothing to report. If the read fails, the abandon is reported as before.
   */
  const showAbandonedConnect = async (abandoned: AbandonedConnect) => {
    const latest = await loadSocialAccounts();
    if (latest && arrivedSince(latest, abandoned)) return;
    trackEvent(EVENTS.SOCIAL_CONNECT_ABANDONED, {
      platform: abandoned.platform,
      seconds_away: abandoned.secondsAway,
      // Facebook's split arm, which only the connect route knew (#3255).
      ...instagramLoginProps(abandoned.platform, takeConnectLoginType(abandoned.platform)),
      // The same device fields as the server's connect events (`connect-device.ts`).
      ...metaConnectDeviceProps(abandoned.platform, browserConnectDevice()),
    });
    if (abandoned.platform === 'instagram') {
      // A personal Instagram account is a dead end here, and a toast with the
      // fix is easy to miss before pressing Instagram again into the same
      // result. Reopen the question with the switch first, and ask it again
      // next time too.
      forgetInstagramConfirmed();
      preferInstagramLoginNext();
      setInstagramReturned(true);
      setInstagramCheckOpen(true);
      setPickedPlatform('instagram');
      setPanelOpen(true);
    } else if (abandoned.platform === 'tiktok') {
      // TikTok never sent them back: they stopped on TikTok's own page, such
      // as its web log-in, and pressing TikTok again leads into the same wall
      // (#3547). So the toast says how to get past that page, not only "try
      // again".
      toast.info(tErrorToasts('connectAbandonedTiktok'), { duration: 15000 });
    } else {
      toast.info(
        tErrorToasts('connectAbandoned', {
          platform: signInName(abandoned.platform) ?? abandoned.platform,
        }),
        // Facebook: a connect left on Meta's screens, most often at "Continue
        // with your previous settings?" or the Business portfolio step.
        abandoned.platform === 'facebook'
          ? {
              duration: 12000,
              action: {
                label: tConnectGuide('readGuide'),
                onClick: () =>
                  window.open(localizedConnectGuideHref(locale, 'facebook', 'edit-settings'), '_blank', 'noopener'),
              },
            }
          : { duration: 8000 }
      );
    }
  };
  const showAbandonedConnectRef = useRef(showAbandonedConnect);
  useEffect(() => {
    showAbandonedConnectRef.current = showAbandonedConnect;
  });
  useEffect(
    () =>
      watchConnectReturn(
        { doc: document, win: window, search: () => window.location.search },
        (abandoned) => void showAbandonedConnectRef.current(abandoned),
      ),
    [],
  );

  // Handle success and error messages from OAuth callbacks
  useEffect(() => {
    /**
     * The provider picked the account, not the user: Instagram and Facebook hand
     * back whoever the browser is logged into. Saying so at the moment of
     * connecting, with the way out attached, is what the 2026-09-25 user needed —
     * they found "wrong account" by opening the detail page, and "disconnect" was
     * the only move on offer, which reconnected the same account again.
     */
    const wrongAccountToastOptions = (platform: string) => {
      // Threads and TikTok switch on their own side, so the description says
      // how; the action, where there is one, then skips repeating it.
      const hint = switchAccountHint(platform);
      return {
        duration: 10000,
        description: hint ? tSwitch(hint) : tSwitch('toastDescription'),
        ...(canForceLogin(platform)
          ? {
              action: {
                label: tSwitch('action'),
                onClick: () => useDifferentAccountRef.current(platform, { hinted: Boolean(hint) }),
              },
            }
          : {}),
      };
    };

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

    // The troubleshooting section for a connect outcome, opened in a new tab so
    // the page and its notice stay (`troubleshooting-links.ts`).
    const openHelp = (path: string) => window.open(`${locale === 'es' ? '/es' : ''}${path}`, '_blank', 'noopener');
    const helpButton = (path: string) => ({ label: tToasts('howToFix'), onClick: () => openHelp(path) });

    // The generic `<platform>_auth_failed`: the provider's leg failed and
    // nothing was saved, so the one useful move is to go again.
    const tryAgainOptions = (platform: Parameters<typeof handleConnect>[0]) => ({
      duration: 10000,
      description: tToasts('connectFailedDescription', { platform: signInName(platform) ?? platform }),
      action: { label: tToasts('tryAgain'), onClick: () => handleConnect(platform) },
      cancel: helpButton(connectHelpPath(platform)),
    });

    // "Read the guide" on an Instagram or Facebook outcome, opening the
    // connect guide at its section in a new tab (`connect-guides.ts`, #188).
    // It is the toast's second button where Try again is the first.
    const guideButton = <P extends ConnectGuidePlatform>(platform: P, section?: ConnectGuideSection<P>) => ({
      label: tConnectGuide('readGuide'),
      onClick: () => window.open(localizedConnectGuideHref(locale, platform, section), '_blank', 'noopener'),
    });
    const outcomePlatform = searchParams.get('platform');
    const outcomeGuide = hasConnectGuide(outcomePlatform) ? outcomePlatform : null;

    const success = searchParams.get('success');
    const error = searchParams.get('error');
    const notice = searchParams.get('notice');

    const paramsKey = `${success || ''}_${error || ''}_${notice || ''}`;

    // `select` is the account picker, which the page opens. It is an outcome
    // too, and this effect can run before the page's on the same commit — a
    // child's effects fire first.
    if (hasConnectOutcome(searchParams)) {
      // An outcome came back, so whatever connect was pending is accounted for.
      clearPendingConnect();
    } else if (!abandonCheckedRef.current && user?.uid && currentWorkspace?.id) {
      // Once per mount: arrived with no outcome at all. If a connect was started
      // from here in the last few minutes, the provider never called us back —
      // the user left its screen another way. Nothing server-side can see that,
      // so say it here rather than let them land on an unchanged page. Only once
      // the user and workspace are known, since the report first reads the
      // accounts (#3474); this effect runs again when they arrive.
      abandonCheckedRef.current = true;
      const abandoned = takeAbandonedConnect();
      if (abandoned) void showAbandonedConnect(abandoned);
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

    // A Facebook connect that came back with only the Pages already here: the
    // panel says why the new Page did not come and what to do, instead of a
    // "connected" toast for a connect that added nothing.
    if (notice === FACEBOOK_NO_NEW_PAGE) {
      const cleanParams = new URLSearchParams(window.location.search);
      cleanParams.delete('notice');
      const cleanSearch = cleanParams.toString();
      window.history.replaceState({}, '', window.location.pathname + (cleanSearch ? `?${cleanSearch}` : ''));

      setFacebookRecovery('no_new_page');
      loadSocialAccounts();
      return;
    }

    if (success) {
      const cleanParams = new URLSearchParams(window.location.search);
      cleanParams.delete('success');
      cleanParams.delete('error');
      cleanParams.delete('platform');
      cleanParams.delete('details');
      cleanParams.delete('already');
      cleanParams.delete('alreadyVia');
      cleanParams.delete(YOUTUBE_CHANNEL_PARAM);
      cleanParams.delete(YOUTUBE_SAME_CHANNEL_PARAM);
      const cleanSearch = cleanParams.toString();
      window.history.replaceState({}, '', window.location.pathname + (cleanSearch ? `?${cleanSearch}` : ''));

      // Instagram returned the account that was already connected: what the
      // user asked for (another one) did not happen, so it is not a success.
      // An inline notice with the way out; the callback sets `already`.
      const alreadyConnectedAs = searchParams.get('already');
      if (success === 'instagram_connected' && alreadyConnectedAs) {
        // The next step is Facebook's screen, which lists every Instagram
        // account linked to the person's Pages: Instagram's own login screen
        // does not reach a second account on a phone, where the Instagram app
        // answers for whichever account is open (#158). After Facebook's
        // screen itself (`alreadyVia=facebook`), the same with what to tick.
        const viaFacebook = searchParams.get('alreadyVia') === 'facebook';
        setAccountSwitchNotice({ kind: 'instagram_already', handle: alreadyConnectedAs, viaFacebook });
        loadSocialAccounts();
        return;
      }
      // TikTok the same: it connects whoever is logged in to it in this
      // browser. The notice says to switch there first, so its action goes
      // straight to TikTok's authorization page (`hinted`).
      if (success === 'tiktok_connected' && alreadyConnectedAs) {
        setAccountSwitchNotice({ kind: 'tiktok_already', handle: alreadyConnectedAs });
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
        case 'youtube_connected': {
          // The callback connected the one channel Google returned, with no
          // picker (#3330). A second channel is a second connect, which shows
          // Google's chooser again, so that is the toast's action.
          const channel = searchParams.get(YOUTUBE_CHANNEL_PARAM);
          const connectAnother = {
            label: tYouTube('connectAnother'),
            onClick: () => connectAgainRef.current('youtube'),
          };
          if (channel && searchParams.get(YOUTUBE_SAME_CHANNEL_PARAM)) {
            toast.info(tYouTube('alreadyConnected', { channel }), {
              duration: 15000,
              description: tYouTube('alreadyConnectedDescription'),
              action: connectAnother,
            });
          } else {
            toast.success(channel ? tYouTube('connected', { channel }) : tConnectedToasts('youtube'), {
              duration: 10000,
              description: tYouTube('connectedDescription'),
              action: connectAnother,
            });
          }
          break;
        }
        case 'instagram_connected':
          toast.success(tConnectedToasts('instagram'), wrongAccountToastOptions('instagram'));
          break;
        case 'tiktok_connected':
          // TikTok hands back whoever is logged in too; the hint is only for a
          // reconnect minutes after a disconnect: the "that was the wrong one"
          // loop of #3417.
          toast.success(
            tConnectedToasts('tiktok'),
            recentlyDisconnected('tiktok') ? wrongAccountToastOptions('tiktok') : readyToPostOptions,
          );
          break;
        case 'pinterest_connected':
          toast.success(tConnectedToasts('pinterest'), readyToPostOptions);
          break;
        case 'bluesky_connected':
          toast.success(tConnectedToasts('bluesky'), readyToPostOptions);
          break;
        case 'discord_connected':
          toast.success(tConnectedToasts('discord'), readyToPostOptions);
          break;
        case 'mastodon_connected':
          toast.success(tConnectedToasts('mastodon'), readyToPostOptions);
          break;
        case 'telegram_connected':
          toast.success(tConnectedToasts('telegram'), readyToPostOptions);
          break;
        case 'google_business_connected':
          toast.success(tConnectedToasts('google_business'), readyToPostOptions);
          break;
        case 'slack_connected':
          toast.success(tConnectedToasts('slack'), readyToPostOptions);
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
            // Cancelled Instagram: Facebook's screen asks for a Business
            // portfolio the user may not have or want to use, so the next try
            // is Instagram's own login.
            if (searchParams.get(INSTAGRAM_DECLINED_VIA_PARAM) === 'unified') {
              setInstagramDeclined({ reconnectId: parseReconnectTarget(searchParams.get('accountId')) });
              break;
            }
            if (searchParams.get('platform') === 'instagram') preferInstagramLoginNext();
            // Cancelled Facebook: Meta reports a dialog left at its Business
            // portfolio or Page step as a decline, so a plain retry can
            // "decline" again (#3055). The guide says what to pick before Try again.
            if (searchParams.get('platform') === 'facebook') {
              setFacebookRecovery('declined');
              break;
            }
            if (platformName) {
              toast.info(tErrorToasts('connectCancelled', { platform: platformName }), {
                duration: outcomeGuide ? 10000 : 6000,
                action: outcomeGuide
                  ? guideButton(outcomeGuide, 'cancelled-or-expired')
                  : helpButton(`${TROUBLESHOOTING_PAGES.connect}#denied`),
              });
            } else {
              toast.info(tErrorToasts('connectCancelledGeneric'), {
                duration: 6000,
                action: helpButton(`${TROUBLESHOOTING_PAGES.connect}#denied`),
              });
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
              {
                duration: 10000,
                action: outcomeGuide
                  ? guideButton(outcomeGuide, 'cancelled-or-expired')
                  : helpButton(`${TROUBLESHOOTING_PAGES.connect}#link-expired`),
              }
            );
            break;
          // A refusal outside the plans model (legacy limits), from a callback
          // or the connect route's pre-check (`connect-limit-precheck.ts`).
          // Same wording as `/billing`'s notice: the usage, and the way out.
          case 'account_limit_reached':
          case 'social_account_limit_reached':
            toast.error(
              maxSocialAccounts && ownerAccountCount !== null
                ? tErrorToasts('socialAccountLimitReachedUsage', {
                    used: ownerAccountCount,
                    limit: maxSocialAccounts,
                  })
                : tErrorToasts('socialAccountLimitReached'),
              {
                duration: 10000,
                action: outcomeGuide
                  ? guideButton(outcomeGuide, 'account-limit')
                  : helpButton(`${TROUBLESHOOTING_PAGES.planLimits}#accounts`),
              }
            );
            break;
          // Free, trial, Pro, Business or Scale: over the plan's limit. The answer is the next plan.
          case 'plan_account_limit':
            // The connect route's pre-check (a link from a chat, or this page):
            // the same choice as the Connect button, once the plan is known.
            if (plans) setConnectLimitOpen(true);
            else openPlans(planLimitReason);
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
          // A member connecting past the owner's free allowance. The owner
          // pays, so adding a paid account is theirs to do.
          case 'owner_must_approve':
            toast.error(tErrorToasts('ownerMustApprove'), { duration: 10000 });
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
            toast.error(tFailedToasts('facebook'), {
              ...tryAgainOptions('facebook'),
              cancel: guideButton('facebook', 'before-you-start'),
            });
            break;
          case 'facebook_invalid_scope':
            toast.error(tErrorToasts('facebookInvalidScope'));
            break;
          case 'facebook_user_denied':
            toast.error(tErrorToasts('facebookUserDenied'), {
              duration: 10000,
              action: guideButton('facebook', 'permissions'),
            });
            break;
          case 'threads_auth_failed':
            toast.error(tFailedToasts('threads'), tryAgainOptions('threads'));
            break;
          case 'mastodon_auth_failed':
            toast.error(tFailedToasts('mastodon'), tryAgainOptions('mastodon'));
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
          // A YouTube permission left unticked on Google's consent screen.
          case 'youtube_permissions_missing':
            toast.error(tErrorToasts('youtubePermissionsMissing'), {
              ...tryAgainOptions('youtube'),
              description: undefined,
            });
            break;
          // No channel on the Google account picked: the wrong account of
          // several, or none made yet. A panel with both ways out, not a toast.
          case 'no_channel_found':
            setYoutubeNoChannel(true);
            break;
          case 'google_business_auth_failed':
            toast.error(tFailedToasts('google_business'), tryAgainOptions('google_business'));
            break;
          case 'google_business_config_missing':
            toast.error(tConfigToasts('google_business'));
            break;
          case 'google_business_connection_failed':
            toast.error(tFailedToasts('google_business'));
            break;
          case 'slack_auth_failed':
          case 'slack_connection_failed':
            toast.error(tFailedToasts('slack'), tryAgainOptions('slack'));
            break;
          case 'slack_config_missing':
            toast.error(tConfigToasts('slack'));
            break;
          // A gated platform (`platforms/gated.ts`) reached by someone not on
          // its allowlist, e.g. through an old link.
          case 'platform_unavailable':
            toast.error(tErrorToasts('platformUnavailable'));
            break;
          case 'locations_fetch_failed':
            toast.error(tErrorToasts('locationsFetchFailed'));
            break;
          // Google answered with an account that manages no location: a
          // personal Google account, or the wrong one of several.
          case 'no_locations_found':
            toast.error(tErrorToasts('noLocationsFound'), { duration: 10000 });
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
            toast.error(tFailedToasts('instagram'), {
              ...tryAgainOptions('instagram'),
              cancel: guideButton('instagram', 'before-you-start'),
            });
            break;
          // Unified Login (testers only): Meta's picker came back with no
          // Instagram account ticked.
          case 'instagram_no_accounts_shared':
            toast.error(tErrorToasts('instagramNoAccountsShared'), {
              ...tryAgainOptions('instagram'),
              cancel: guideButton('instagram', 'choose-on-facebook'),
            });
            break;
          // "Add @B" pressed after its ten minutes, or twice.
          case 'instagram_add_expired':
            toast.error(tErrorToasts('instagramAddExpired'), {
              ...tryAgainOptions('instagram'),
              cancel: guideButton('instagram', 'wrong-account'),
            });
            break;
          case 'instagram_insufficient_role':
            toast.error(tErrorToasts('instagramInsufficientRole'), { duration: 8000 });
            break;
          // A reconnect came back signed in as another account (#3520), and
          // nothing was written: the account still needs reconnecting. Name
          // both, and offer the same reconnect with the login screen shown.
          case 'reconnect_wrong_account': {
            const needs = searchParams.get('needs') || '';
            const signedInAs = searchParams.get('signedInAs') || '';
            const targetId = searchParams.get('accountId');
            const platform = searchParams.get('platform') || 'instagram';
            // A real login screen only on Instagram and Facebook. Threads has
            // none, TikTok shows its page for whoever is logged in, and X,
            // Pinterest and YouTube take the browser's session (#3523): there
            // the switch happens on the provider's site first.
            const loginScreen = canForceLogin(platform) && !switchAccountHint(platform);
            // Instagram kept the account that came back, not connected here,
            // so it can be added in one press (#158). Reconnecting the one
            // asked for stays on offer as the second button.
            const addSession = searchParams.get(ADD_RETURNED_SESSION_PARAM);
            const addAs = searchParams.get(ADD_RETURNED_HANDLES_PARAM);
            setAccountSwitchNotice({
              kind: 'reconnect_wrong_account',
              platform,
              platformName: platformName ?? signInName(platform) ?? platform,
              signedInAs,
              needs,
              targetId,
              addReturned: platform === 'instagram' && addSession && addAs ? { session: addSession, addAs } : null,
              loginScreen,
            });
            loadSocialAccounts();
            break;
          }
          // A Personal account: Instagram's API serves only Professional ones.
          // The fix is a two-minute switch in the Instagram app, so say that
          // and link the guide rather than offer a retry that cannot work.
          case 'instagram_personal_account':
            toast.error(tErrorToasts('instagramPersonalAccount'), {
              duration: 15000,
              action: {
                label: tErrorToasts('instagramPersonalAccountGuide'),
                onClick: () => window.open('/docs/instagram-professional', '_blank', 'noopener'),
              },
            });
            break;
          // Facebook returned no Pages: a personal profile with
          // no Page, or a Page left unticked in Meta's "choose Pages" step. The
          // recovery panel above the picker says which and links the way out;
          // `no_facebook_pages_retry_business` additionally offers business
          // access, for a Page owned by a Meta Business portfolio that
          // `/me/accounts` cannot see without `business_management`. The
          // callback now goes on to business access by itself, so that code
          // only arrives from old links and states minted before 2026-11-06.
          case 'no_facebook_pages':
          case 'no_facebook_pages_retry_business':
            setFacebookRecovery(error);
            break;
          case 'connection_failed':
            toast.error(tErrorToasts('connectionFailed'));
            break;
          // Typically a code that expired or was already spent by an earlier
          // delivery of the same callback, so the honest advice is to go again.
          // The way out is one click on the toast, not a hunt for the network
          // in the list again (#3226).
          case 'token_exchange_failed':
          case 'no_access_token': {
            const retryPlatform = searchParams.get('platform');
            toast.error(
              platformName
                ? tErrorToasts('tokenExchangeFailedPlatform', { platform: platformName })
                : tErrorToasts('tokenExchangeFailed'),
              {
                duration: 15000,
                ...(retryPlatform
                  ? {
                      action: {
                        label: tErrorToasts('connectAgain'),
                        onClick: () => connectAgainRef.current(retryPlatform),
                      },
                    }
                  : {}),
              }
            );
            break;
          }
          // X suspended the account itself; a retry cannot work until X
          // restores it, so say that instead of "try again" (#3200).
          case 'x_account_suspended':
            toast.error(tErrorToasts('xAccountSuspended'), { duration: 12000 });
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
      cleanParams.delete(INSTAGRAM_DECLINED_VIA_PARAM);
      cleanParams.delete('needs');
      cleanParams.delete('signedInAs');
      cleanParams.delete('accountId');
      cleanParams.delete(ADD_RETURNED_SESSION_PARAM);
      cleanParams.delete(ADD_RETURNED_HANDLES_PARAM);
      const cleanSearch = cleanParams.toString();
      window.history.replaceState({}, '', window.location.pathname + (cleanSearch ? `?${cleanSearch}` : ''));
    }
  }, [searchParams, loadSocialAccounts, currentWorkspace?.id, user?.uid, tConnectedToasts, tFailedToasts, tConfigToasts, tErrorToasts, tSwitch, tYouTube, tConnectGuide, locale]);

  useEffect(() => {
    if (currentWorkspace?.id && user?.uid) {
      loadSocialAccounts({ fresh: false });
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

  // How many scheduled posts the disconnect will move back to draft. The route
  // does the move (`draftScheduledPostsForAccount`); this count only lets the
  // dialog say so before the user confirms.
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
      const result = (await response.json().catch(() => {
        // error-reporting: log-only — the disconnect already succeeded; an
        // unreadable body only loses the drafted count in the toast.
        return {};
      })) as { movedToDraft?: number };
      const movedToDraft = typeof result.movedToDraft === 'number' ? result.movedToDraft : 0;

      setAccounts(prev => prev.filter(acc => acc.id !== accountId));
      // A reconnect of this platform in the next few minutes most likely means
      // "that was the wrong account" — see handleConnect.
      rememberDisconnect(disconnectedPlatform);
      // Recount rather than decrement locally. The disconnect has already
      // committed server-side by here, and the number is owner-wide, so
      // guessing at it is how the sidebar and this page drift apart again.
      refreshOwnerAccountCount();

      toast.success(
        movedToDraft > 0
          ? tToasts('disconnectSuccessDrafted', { accountName: pendingDisconnect.accountName, count: movedToDraft })
          : tToasts('disconnectSuccess', { accountName: pendingDisconnect.accountName })
      );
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

  /** The connected Facebook Pages Meta's picker could drop, other than the one being reconnected. */
  const facebookPagesToKeep = (reconnectingId?: string) =>
    accounts.filter((a) => a.platform === 'facebook' && a.id !== reconnectingId).map((a) => a.accountName);

  // `loginVia=unified`: Instagram's opt-in move to Unified Login (`instagram-login-variant.ts`).
  // `switchAccount`: with the provider's login screen (`reconnect_wrong_account`).
  const handleReauthenticateAccount = async (
    accountId: string,
    accountName: string,
    platform: string,
    opts: { loginVia?: 'unified'; switchAccount?: boolean; chatOrigin?: boolean; pagesNoted?: boolean } = {},
  ) => {
    if (!user?.uid || !currentWorkspace?.id) {
      toast.error(tToasts('mustBeLoggedInReauth'));
      return;
    }
    // A reconnect shows the same Page picker, where the other Pages can be dropped.
    if (platform === 'facebook' && !opts.switchAccount && !opts.pagesNoted) {
      const pages = facebookPagesToKeep(accountId);
      if (pages.length > 0) {
        setKeepPages({
          pages,
          go: () => void handleReauthenticateAccount(accountId, accountName, platform, { ...opts, pagesNoted: true }),
        });
        return;
      }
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
        // The connect route authenticates the initiator with a connect ticket,
        // the same one handleConnect uses (a server redirect cannot carry it).
        const reauthUrl = reauthConnectUrl(
          data.redirectUrl,
          await fetchConnectTicket(user, currentWorkspace.id),
          { loginVia: opts.loginVia, switchAccount: opts.switchAccount, chatOrigin: opts.chatOrigin },
        );
        setAccountSwitchNotice(null);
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

  // One connect at a time. Between the ticket and the provider's page there is
  // a moment where this page is still on screen, and on iOS a second tap there
  // starts a second ticket fetch that the departing page then cancels ("Load
  // failed"). That filed `socials_tab.connect_ticket / network` and showed
  // "couldn't start" while the first connect was already on its way, a
  // fraction of a second after the server's `social_connect_started`.
  // The first-account page guards with `starting`.
  const connectInFlightRef = useRef(false);
  const CONNECT_IN_FLIGHT_MS = 8000;
  // The same in-flight connect, as state the panel's Connect button can show:
  // disabled with a spinner from the click until the provider's page. Without
  // it the ticket fetch looked like nothing happened, and people clicked again
  // (#3198: repeated dead clicks on Connect).
  const [connectingPlatform, setConnectingPlatform] = useState<SocialPlatform | null>(null);
  const endConnect = () => {
    connectInFlightRef.current = false;
    setConnectingPlatform(null);
  };
  useEffect(() => {
    // Back from the provider through the bfcache restores this page with the
    // ref still set; without this every connect button would be dead.
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        connectInFlightRef.current = false;
        setConnectingPlatform(null);
      }
    };
    // A provider link that opens the network's own app (Instagram, Facebook
    // on mobile) never unloads this page: back from the app, it is only
    // visible again. Without this the button stayed dead until a reload
    // (2026-11-17: four taps and a rage click on "Connect Instagram").
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        connectInFlightRef.current = false;
        setConnectingPlatform(null);
      }
    };
    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const handleConnect = async (
    platform: 'linkedin' | 'x' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'tiktok' | 'pinterest' | 'bluesky' | 'discord' | 'mastodon' | 'telegram' | 'google_business' | 'slack',
    // Facebook only. The default connect asks for the page scopes alone,
    // because adding `business_management` flips Meta into Business Login and
    // puts a portfolio wizard in front of every user. This is the escalation
    // for the ones whose page turns out to be owned by a portfolio, offered
    // only after a first attempt came back with no pages.
    options?: { businessAccess?: boolean; switchAccount?: boolean; recovery?: string; instagramLogin?: boolean; facebookLogin?: boolean; pagesNoted?: boolean }
  ) => {
    if (!user?.uid) {
      toast.error(tToasts('mustBeLoggedIn'));
      return;
    }
    if (connectInFlightRef.current) return;
    // Meta shows its Page picker again, and a Page left unticked there loses
    // access: say so first (`FacebookKeepPagesDialog`).
    if (platform === 'facebook' && !options?.switchAccount && !options?.pagesNoted) {
      const pages = facebookPagesToKeep();
      if (pages.length > 0) {
        setKeepPages({ pages, go: () => void handleConnect('facebook', { ...options, pagesNoted: true }) });
        return;
      }
    }
    connectInFlightRef.current = true;
    setConnectingPlatform(platform);

    const url = new URL(`/api/socials/${platform}/connect`, window.location.origin);
    url.searchParams.set('workspaceId', workspaceId);
    url.searchParams.set('userId', user.uid);
    if (options?.businessAccess) {
      url.searchParams.set('businessAccess', 'true');
    }
    // Instagram only: Instagram's own login instead of Facebook's screen,
    // which asks for a Meta Business portfolio (`instagram-login-variant.ts`).
    // Chosen under the Connect button, or the automatic fallback after a
    // return without an account (`preferInstagramLoginNext`).
    if (platform === 'instagram' && options?.facebookLogin) {
      // Facebook's screen, which lists every Instagram account linked to the
      // person's Pages: the way to a second account on a phone (#158).
      url.searchParams.set(INSTAGRAM_LOGIN_VIA_PARAM, 'unified');
    } else if (platform === 'instagram') {
      const fallback = takeInstagramLoginNext();
      if (options?.instagramLogin || fallback) {
        url.searchParams.set(INSTAGRAM_LOGIN_VIA_PARAM, 'instagram');
        if (!options?.recovery) {
          url.searchParams.set('recovery', options?.instagramLogin ? 'instagram_login_chosen' : 'instagram_login_fallback');
        }
      }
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
      endConnect();
      reportClientFailure(error, 'socials_tab.connect_ticket', { platform });
      toast.error(tToasts('connectStartFailed'));
      return;
    }

    setAccountSwitchNotice(null);
    markConnectStarted(platform);
    window.location.href = url.toString();
    // Past the double-tap window, a page still here gets its buttons back
    // whatever happened to the navigation.
    window.setTimeout(endConnect, CONNECT_IN_FLIGHT_MS);
  };

  /**
   * Connect another account on a platform whose login is session-bound.
   *
   * Threads has no forced-login parameter, so the honest answer there is how
   * to switch on Threads' side. TikTok shows its authorization page again but
   * offers no account chooser, so it gets the same instructions first and the
   * connect after the user has switched (`hinted`: a toast already said it).
   * Instagram and Facebook go straight back with their login screen shown.
   */
  const handleUseDifferentAccount = (platform: string, options?: { hinted?: boolean }) => {
    const hint = switchAccountHint(platform);
    if (!canForceLogin(platform)) {
      toast.info(tSwitch(hint ?? 'threadsHint'), { duration: 10000 });
      return;
    }
    const connect = () => void handleConnect(platform as 'instagram' | 'facebook' | 'tiktok', { switchAccount: true });
    if (hint && !options?.hinted) {
      toast.info(tSwitch(hint), {
        duration: 15000,
        action: { label: tSwitch('connectAgain'), onClick: connect },
      });
      return;
    }
    connect();
  };
  useEffect(() => {
    useDifferentAccountRef.current = handleUseDifferentAccount;
    reconnectWithLoginRef.current = (accountId, handle, platform) =>
      void handleReauthenticateAccount(accountId, handle ? `@${handle}` : platform, platform, { switchAccount: true });
    chooseOnFacebookRef.current = () => void handleConnect('instagram', { facebookLogin: true });
    addReturnedRef.current = (sessionId) => void handleAddReturned(sessionId);
  });

  /**
   * "Add @B": the Instagram account a reconnect came back with, kept by the
   * callback, added with the same token (#158). A navigation like a connect,
   * so the route can land on Connections, or the paywall past the allowance.
   */
  const handleAddReturned = async (sessionId: string) => {
    if (!user?.uid) {
      toast.error(tToasts('mustBeLoggedIn'));
      return;
    }
    const url = new URL('/api/socials/instagram/add-returned', window.location.origin);
    url.searchParams.set('workspaceId', workspaceId);
    url.searchParams.set('session', sessionId);
    try {
      url.searchParams.set('ticket', await fetchConnectTicket(user, workspaceId));
    } catch (error) {
      reportClientFailure(error, 'socials_tab.add_returned_ticket', { platform: 'instagram' });
      toast.error(tToasts('connectStartFailed'));
      return;
    }
    setAccountSwitchNotice(null);
    window.location.href = url.toString();
  };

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
  //
  // An expired reconnect link adds `?reconnect=<accountId>` (`RECONNECT_PARAM`).
  // When it names an account of this workspace on that platform, the restart is
  // that account's reconnect, exactly as its Reconnect button: no Instagram
  // question and no account-limit check, which a reconnect never gets. Any
  // other id falls through to the plain connect. It waits for the account list.
  const connectIntentRef = useRef(false);
  const chatOriginRef = useRef(false);
  useEffect(() => {
    if (connectIntentRef.current || !user?.uid) return;
    const platform = parseConnectIntent(searchParams.get(CONNECT_PARAM));
    if (!platform) return;
    const reconnectId = parseReconnectTarget(searchParams.get(RECONNECT_PARAM));
    if ((platform === 'instagram' || platform === 'facebook' || reconnectId) && accountsLoading) return;
    connectIntentRef.current = true;
    chatOriginRef.current = readMcpConnectOrigin();
    const cleanParams = new URLSearchParams(window.location.search);
    cleanParams.delete(CONNECT_PARAM);
    cleanParams.delete(RECONNECT_PARAM);
    const cleanSearch = cleanParams.toString();
    window.history.replaceState({}, '', window.location.pathname + (cleanSearch ? `?${cleanSearch}` : ''));
    const reconnectTarget = reconnectId
      ? accounts.find((account) => account.id === reconnectId && account.platform === platform)
      : undefined;
    if (reconnectTarget) {
      void handleReauthenticateAccount(
        reconnectTarget.id,
        reconnectTarget.accountName || platform,
        platform,
        { chatOrigin: chatOriginRef.current },
      );
      return;
    }
    if (platform === 'instagram' && (hasInstagram || instagramCheckNeeded(false))) {
      setInstagramCheckOpen(true);
      setPickedPlatform('instagram');
      setPanelOpen(true);
      return;
    }
    void handleConnect(platform);
    // handleConnect is recreated every render; this is a once-per-mount trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, searchParams, accountsLoading, accounts]);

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

  // The Connect button on the network pane, and its Instagram second choice.
  const connectFromPanel = (platform: SocialPlatform, choice?: { instagramLogin?: boolean }) => {
    // Remembered for the connect this starts, whichever step comes first (the
    // price, the plan, the Instagram check): `handleConnect` reads it.
    if (choice?.instagramLogin) preferInstagramLoginNext();

    // Plans: past the tier's limit, the upgrade first. Said before
    // the platform's sign-in, not after it: a refusal once the
    // user has authorised reads as a bait and switch.
    if (atPlanLimit) {
      setConnectLimitOpen(true);
      return;
    }
    // Past the allowance, the price first (`NextAccountDialog`),
    // before the platform's sign-in. Inside it, straight on.
    if (nextAccountPrice !== null) {
      setNextAccountPlatform(platform);
      return;
    }
    startConnect(platform);
  };

  // Instagram first asks whether the account is a professional one; every
  // other network goes straight to its sign-in.
  // A second Instagram always gets the check (its "another" version): Instagram
  // would otherwise hand back the account already connected.
  const startConnect = (platform: SocialPlatform) => {
    if (platform === 'instagram' && (hasInstagram || instagramCheckNeeded(false))) {
      setInstagramCheckOpen(true);
      setInstagramCheckNudge((n) => n + 1);
      setPickedPlatform('instagram');
      setPanelOpen(true);
      return;
    }
    void handleConnect(platform);
  };

  // The networks this user is offered, ordered by `CONNECT_CHIP_ORDER`,
  // the same order in the chips and the panel's list. A gated network
  // (`platforms/gated.ts`) only for the people allowed to use it.
  const offeredPlatforms = byConnectOrder(PLATFORM_ORDER.filter((platform) => canUsePlatform(platform, access)));
  // The first network this workspace has not connected yet (and can), or the
  // first in the list once every one is.
  const firstMissing: SocialPlatform =
    offeredPlatforms.find(
      (platform) => !accounts.some((a) => a.platform === platform) && !isConnectComingSoon(platform, access.comingSoonExempt)
    ) ?? offeredPlatforms[0];
  const selectedPlatform: SocialPlatform =
    (pickedPlatform && offeredPlatforms.includes(pickedPlatform) ? pickedPlatform : null) ?? firstMissing;

  // Only a network this user is offered: the toast's `platform` is a URL param.
  useEffect(() => {
    connectAgainRef.current = (platform: string) => {
      const offered = offeredPlatforms.find((p) => p === platform);
      if (offered) connectFromPanel(offered);
    };
  });

  // "Add a network" is a chip row until a chip, "All networks" or the page's
  // Connect an account opens the panel in its place (antwork.pen lidk8 [A]).
  // With no account yet the panel is the whole section, so it stays open.
  const noAccountsYet = !accountsLoading && accounts.length === 0;
  const showPanel = panelOpen || instagramCheckOpen || noAccountsYet;
  const instagramDeclinePanel = (
    <InstagramDeclineRecovery
      creatorReads={Boolean(instagramDeclined?.reconnectId)}
      onDismiss={() => setInstagramDeclined(null)}
      onInstagramLogin={() => {
        setInstagramDeclined(null);
        void handleConnect('instagram', { instagramLogin: true });
      }}
      onFacebookAgain={() => {
        const reconnectId = instagramDeclined?.reconnectId;
        setInstagramDeclined(null);
        if (reconnectId) {
          const name = accounts.find((account) => account.id === reconnectId)?.accountName || 'Instagram';
          // A reconnect link from an AI's chat still ends on "go back to your AI".
          void handleReauthenticateAccount(reconnectId, name, 'instagram', {
            loginVia: 'unified',
            chatOrigin: readMcpConnectOrigin(),
          });
          return;
        }
        void handleConnect('instagram');
      }}
    />
  );
  const openPanel = (platform?: SocialPlatform) => {
    if (platform) setPickedPlatform(platform);
    setPanelOpen(true);
  };
  const lastOpenRequest = useRef(openRequest);
  useEffect(() => {
    if (openRequest === lastOpenRequest.current) return;
    lastOpenRequest.current = openRequest;
    setPanelOpen(true);
  }, [openRequest]);

  // "6 of 10 · Business": the plan's account limit, owner-wide like Stripe
  // bills it. Usage billing has no limit, so only the count.
  const planName = plans ? limitPlanName : null;
  const usage =
    plans && plans.accountLimit !== null
      ? tTable('headCount', { used: plans.accountsUsed, limit: plans.accountLimit })
      : !plans && !isUsageBilled && maxSocialAccounts
        ? tTable('headCount', { used: connectedCount, limit: maxSocialAccounts })
        : tTable('headAccounts', { count: plans ? plans.accountsUsed : connectedCount });
  const connectedPlatforms = offeredPlatforms.filter((p) => accounts.some((a) => a.platform === p)).length;

  return (
    <>
      {/* antwork.pen a9ILvN: the accounts first, as one table with the ones
          that need you on top, then "Add a network". */}
      {(accountsLoading || accounts.length > 0 || pendingAccounts.length > 0) && (
        <section className="flex flex-col gap-2.5" aria-labelledby="social-accounts-title">
          <SectionHead
            id="social-accounts-title"
            title={tTable('sectionTitle')}
            meta={[usage, planName].filter(Boolean).join(' · ')}
            hint={accounts.length > 0 ? tTable('rowHint') : undefined}
          />

          {/* An account connected but not yet paid for. Without this the user
              sees nothing at all: it is `isActive: false`, so it is absent from
              the table, and they are left with a platform that looks
              unconnected after they just connected it. One row per parked
              account, each with its own Finish setup and Remove (antwork.pen
              lidk8 [B]). */}
          {pendingAccounts.length > 0 && (
            <div className="rounded-[6px] border border-rule bg-white overflow-hidden" role="status">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2 bg-[#FFF8F6]">
                <span className="flex items-center gap-2 font-mono text-[10px] tracking-[0.12em] uppercase text-[#C2410C]">
                  <CreditCard className="w-3 h-3" aria-hidden />
                  {tPending('label', { count: pendingAccounts.length })}
                </span>
                <span className="font-sans text-[12px] text-ink-soft">{tPending('price', { price: ACCOUNT_PRICE_USD, allowance: allowance ?? 0 })}</span>
              </div>
              {pendingAccounts.map((pending) => {
                const brand = PLATFORM_BRAND[pending.platform as keyof typeof PLATFORM_BRAND];
                const name = pending.accountName || pending.platform;
                const handle = pending.accountHandle?.replace(/^@/, '');
                return (
                  <div
                    key={pending.id}
                    className="flex flex-col sm:flex-row sm:items-center gap-3 px-4 py-3 border-t border-rule"
                  >
                    {/* Platform mark and handle: two parked LinkedIn
                        connections must not read as two identical lines. */}
                    <div className="grow min-w-0 flex items-center gap-2.5">
                      {brand ? (
                        <Image
                          src={brand.logo}
                          alt=""
                          width={18}
                          height={18}
                          className="object-contain w-[18px] h-[18px] shrink-0"
                          unoptimized
                        />
                      ) : null}
                      <span className="flex flex-col gap-px min-w-0">
                        <span className="flex items-baseline gap-2 min-w-0">
                          <span className="font-sans text-[13.5px] font-medium text-ink truncate">{name}</span>
                          {handle && handle.toLowerCase() !== name.toLowerCase() && (
                            <span className="font-mono text-[11px] text-ink-muted truncate">@{handle}</span>
                          )}
                        </span>
                        <span className="font-sans text-[12px] text-ink-soft">{tPending('rowBody', { name })}</span>
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        className="px-2 font-sans text-[12.5px] text-ink-soft hover:text-ink disabled:opacity-50"
                        disabled={releasingPendingId === pending.id}
                        onClick={() => releasePending(pending.id)}
                      >
                        {releasingPendingId === pending.id ? tPending('removing') : tPending('remove')}
                      </button>
                      <button
                        type="button"
                        className={flatButtonClass('primary')}
                        disabled={resumingCheckout || releasingPendingId === pending.id}
                        onClick={() => resumeCheckout(pending.id)}
                      >
                        {resumingCheckout ? tPending('resuming') : tPending('cta')}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Lost Pages first: with them, "no new Page" or "no Page" is the lesser news. */}
          {lostFacebookPages.length > 0 && (
            <FacebookPageRecovery
              reason="pages_lost"
              lostPages={lostFacebookPages}
              onDismiss={() => {
                setFacebookRecovery(null);
                const params = new URLSearchParams(window.location.search);
                params.delete(LOST_PAGES_PARAM);
                const search = params.toString();
                window.history.replaceState({}, '', window.location.pathname + (search ? `?${search}` : ''));
              }}
              onRetry={({ businessAccess }) =>
                // The panel's own steps say to tick every Page.
                handleConnect('facebook', {
                  businessAccess,
                  recovery: facebookPanelRecovery('pages_lost'),
                  pagesNoted: true,
                })
              }
            />
          )}

          {facebookRecovery && lostFacebookPages.length === 0 && (
            <FacebookPageRecovery
              reason={facebookRecovery}
              onDismiss={() => setFacebookRecovery(null)}
              onRetry={({ businessAccess }) =>
                handleConnect('facebook', {
                  businessAccess,
                  recovery: facebookPanelRecovery(facebookRecovery),
                })
              }
            />
          )}

          {youtubeNoChannel && (
            <YouTubeChannelRecovery
              onDismiss={() => setYoutubeNoChannel(false)}
              onRetry={() => handleConnect('youtube', { recovery: YOUTUBE_CHANNEL_RECOVERY })}
            />
          )}

          {instagramDeclined && instagramDeclinePanel}

          {accountSwitchNotice && (
            <AccountSwitchNoticePanel
              notice={accountSwitchNotice}
              onDismiss={() => setAccountSwitchNotice(null)}
              onChooseOnFacebook={() => chooseOnFacebookRef.current()}
              onInstagramLoginAgain={() => useDifferentAccountRef.current('instagram')}
              onTikTokAgain={() => useDifferentAccountRef.current('tiktok', { hinted: true })}
              onAddReturned={(session) => addReturnedRef.current(session)}
              onReconnect={(accountId, needs, platform) => reconnectWithLoginRef.current(accountId, needs, platform)}
            />
          )}

          {accountsLoading ? (
            <div className="flex items-center justify-center py-12 rounded-[6px] border border-rule bg-white">
              <BrandedLoading />
            </div>
          ) : accounts.length > 0 ? (
            <ConnectedAccountsList
              accounts={accounts}
              onDisconnect={handleDisconnectAccount}
              onRefresh={handleRefreshAccount}
              onReauthenticate={handleReauthenticateAccount}
              onUseDifferentAccount={handleUseDifferentAccount}
              onConnectAnotherChannel={() => connectFromPanel('youtube')}
              onReconnectWithFacebook={(id, name, platform) => void handleReauthenticateAccount(id, name, platform, { loginVia: 'unified' })}
              onRowClick={(accountId) => router.push(`/${locale}/workspace/${workspaceId}/socials/account/${accountId}`)}
              limits={limits}
              footer={
                quota ? (
                  <p className="font-sans text-[12.5px] text-ink-soft">
                    {quota.kind === 'none'
                      ? tLimits('noMonthlyLimit')
                      : tLimits('monthlyUsed', { used: quota.used, limit: quota.limit })}{' '}
                    {tLimits('dailyHint')}{' '}
                    <Link href="/docs/limits" className="text-[#C2410C] hover:underline underline-offset-2">
                      {tLimits('docsLink')}
                    </Link>
                  </p>
                ) : undefined
              }
            />
          ) : null}
        </section>
      )}

      <section className="flex flex-col gap-2.5" aria-labelledby="add-network-title">
        <SectionHead
          id="add-network-title"
          title={tAdd('label')}
          meta={[
            tAdd('networksCount', { count: offeredPlatforms.length }),
            connectedPlatforms > 0 ? tAdd('connectedCount', { count: connectedPlatforms }) : null,
          ]
            .filter(Boolean)
            .join(' · ')}
          hint={tSections('addHint')}
        />

        {/* No account yet: the facebook and youtube recoveries still need a
            place, and the accounts section above is not drawn. */}
        {noAccountsYet && pendingAccounts.length === 0 && facebookRecovery && (
          <FacebookPageRecovery
            reason={facebookRecovery}
            onDismiss={() => setFacebookRecovery(null)}
            onRetry={({ businessAccess }) =>
              handleConnect('facebook', {
                  businessAccess,
                  recovery: facebookPanelRecovery(facebookRecovery),
                })
            }
          />
        )}
        {noAccountsYet && pendingAccounts.length === 0 && youtubeNoChannel && (
          <YouTubeChannelRecovery
            onDismiss={() => setYoutubeNoChannel(false)}
            onRetry={() => handleConnect('youtube', { recovery: YOUTUBE_CHANNEL_RECOVERY })}
          />
        )}
        {noAccountsYet && pendingAccounts.length === 0 && instagramDeclined && instagramDeclinePanel}

        {/* Paused accounts: a thin line over the networks (antwork.pen lidk8 [C]). */}
        {plans && plans.accountsPaused > 0 && (
          <div role="status" className="rounded-[6px] border border-rule bg-white overflow-hidden">
            <div className="flex items-center gap-2 px-4 py-2 bg-band font-mono text-[10px] tracking-[0.12em] uppercase text-ink-soft">
              <PauseCircle className="w-3 h-3" aria-hidden />
              {tPlans('paused.label', { count: plans.accountsPaused })}
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 border-t border-rule">
              <p className="font-sans text-[13px] leading-[1.45] text-ink">
                {tPlans('paused.body', {
                  count: plans.accountsPaused,
                  limit: plans.accountLimit ?? plans.accountsUsed,
                })}
              </p>
              <div className="flex shrink-0 gap-2">
                <button type="button" onClick={() => setChooseActiveOpen(true)} className={flatButtonClass()}>
                  {tChoose('open')}
                </button>
                <button type="button" onClick={() => openPlans('paused')} className={flatButtonClass()}>
                  {tPlans('paused.upgrade')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* The wall, said on the page: a disabled button alone does not
            say why, and its tooltip never opens on touch. */}
        {isLimitReached && (
          <div
            role="status"
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-[6px] border border-rule bg-white px-4 py-3"
          >
            <p className="font-sans text-[13px] leading-[1.45] text-ink">{tPlatforms('accountLimitReached')}</p>
            <button
              type="button"
              onClick={() => router.push(`/${locale}/billing`)}
              className={flatButtonClass('primary', 'sm', 'shrink-0')}
            >
              {tPlatforms('accountLimitAction')}
            </button>
          </div>
        )}

        {/* `id` is the scroll target for the page's Connect an account
            button, and `tabIndex={-1}` lets that control land focus here.
            `outline-none` because the ring flash it adds is the visible cue. */}
        <div id="add-account" tabIndex={-1} className="scroll-mt-24 outline-none">
          {showPanel ? (
            <AddNetworkPanel
              accounts={accounts}
              selected={selectedPlatform}
              onSelect={setPickedPlatform}
              limitReached={isLimitReached}
              isComingSoon={(platform) => isConnectComingSoon(platform, access.comingSoonExempt)}
              platforms={offeredPlatforms}
              onConnect={(platform) => connectFromPanel(platform)}
              connecting={connectingPlatform === selectedPlatform}
              onClose={
                noAccountsYet
                  ? undefined
                  : () => {
                      setPanelOpen(false);
                      setInstagramCheckOpen(false);
                      setInstagramReturned(false);
                    }
              }
              belowConnect={
                selectedPlatform === 'instagram' && !isConnectComingSoon('instagram', access.comingSoonExempt) ? (
                  <InstagramLoginChoice
                    disabled={isLimitReached || connectingPlatform !== null}
                    onChoose={() => connectFromPanel('instagram', { instagramLogin: true })}
                  />
                ) : null
              }
              notice={
                instagramCheckOpen && selectedPlatform === 'instagram' ? (
                  <InstagramAccountCheck
                    surface="connections"
                    returned={instagramReturned}
                    another={hasInstagram}
                    nudge={instagramCheckNudge}
                    onContinue={() => {
                      setInstagramCheckOpen(false);
                      setInstagramReturned(false);
                      // A second account needs the login screen, not the
                      // session already logged in (`switch-account.ts`).
                      void handleConnect('instagram', hasInstagram ? { switchAccount: true } : undefined);
                    }}
                    onCancel={() => {
                      setInstagramCheckOpen(false);
                      setInstagramReturned(false);
                    }}
                  />
                ) : null
              }
            />
          ) : (
            <NetworkChips
              accounts={accounts}
              platforms={offeredPlatforms}
              isComingSoon={(platform) => isConnectComingSoon(platform, access.comingSoonExempt)}
              onPick={(platform) => openPanel(platform)}
              onAll={() => openPanel(firstMissing)}
            />
          )}
        </div>
      </section>

      <FacebookKeepPagesDialog
        pages={keepPages?.pages ?? null}
        onCancel={() => setKeepPages(null)}
        onContinue={() => {
          const go = keepPages?.go;
          setKeepPages(null);
          go?.();
        }}
      />

      <NextAccountDialog
        open={nextAccountPlatform !== null}
        onOpenChange={(open) => {
          if (!open) setNextAccountPlatform(null);
        }}
        platform={nextAccountPlatform}
        paying={payingForAccounts}
        connectedCount={connectedCount}
        allowance={allowance ?? 0}
        price={nextAccountPrice ?? ACCOUNT_PRICE_USD}
        onContinue={() => {
          const platform = nextAccountPlatform;
          setNextAccountPlatform(null);
          if (platform) startConnect(platform);
        }}
      />

      {plans && plans.accountLimit !== null && (
        <ConnectLimitDialog
          open={connectLimitOpen}
          onOpenChange={setConnectLimitOpen}
          plan={limitPlanName}
          used={plans.accountsUsed}
          limit={plans.accountLimit}
          upgradePlan={PAID_PLAN_NAMES[recommendedPlan(planLimitReason, connectedCount + plans.accountsPaused, plans.tier)]}
          onUpgrade={() => {
            setConnectLimitOpen(false);
            openPlans(planLimitReason);
          }}
          onChoose={() => {
            setConnectLimitOpen(false);
            setChooseActiveOpen(true);
          }}
        />
      )}
      <ChooseActiveDialog
        open={chooseActiveOpen}
        onOpenChange={setChooseActiveOpen}
        onDone={async () => {
          await Promise.all([loadSocialAccounts(), refreshSubscription()]);
        }}
      />

      <PaywallDialog
        // An unlimited allowance never parks an account, so never has a price.
        open={paywall !== null && allowance !== null}
        onOpenChange={(open) => {
          if (!open) setPaywall(null);
        }}
        pending={pendingAccounts.find((a) => a.id === paywall?.id) ?? null}
        waiting={pendingAccounts.length}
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

/** A section's head row, as antwork.pen a9ILvN draws it: title, a mono count, a hint on the right. */
function SectionHead({ id, title, meta, hint }: { id: string; title: string; meta?: string; hint?: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <div className="flex items-baseline gap-3 min-w-0">
        <h2 id={id} className="font-sans text-[14px] font-semibold text-ink">
          {title}
        </h2>
        {meta && <span className="font-mono text-[10px] tracking-[0.12em] uppercase text-ink-soft">{meta}</span>}
      </div>
      {hint && <p className="hidden sm:block font-sans text-[12.5px] text-ink-soft">{hint}</p>}
    </div>
  );
}
