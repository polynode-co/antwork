'use client';

import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { ApiResponseError, apiResponseError, reportClientFailure } from '@/lib/client-failure';
import { useSearchParams, useRouter, useParams } from 'next/navigation';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { toast } from 'sonner';
import { Check, Plus, Info, ArrowLeft } from 'lucide-react';
import Image from 'next/image';
import { useAuth } from '@/components/auth/auth-context';
import { useTranslations } from 'next-intl';
import { trackFlowFailure } from '@/lib/analytics';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useSubscription } from '@/hooks/use-subscription';
import { FREE_ACCOUNT_ALLOWANCE } from '@/lib/plan-limits';
import { ACCOUNT_PRICE_USD } from '@/components/pricing/plan-data';

type Platform = 'youtube' | 'facebook' | 'linkedin';
type AccountType = 'personal' | 'organization' | 'page';

interface SocialAccount {
  id: string;
  name: string;
  handle?: string;
  type: AccountType;
  profileImageUrl?: string | null;
  isConnected?: boolean;
}

interface StaticPlatformConfig {
  name: string;
  dotColor: string;
  avatarBg: string;
  avatarContent: React.ReactNode;
  supportsAccountTypes: boolean;
}

interface PlatformConfig extends StaticPlatformConfig {
  accountLabel: string;
  accountLabelPlural: string;
  noAccountsTitle: string;
  noAccountsMessage: string;
  selectAtLeastOne: string;
}

const ACCOUNTS_FETCH_TIMEOUT_MS = 20_000;

const PLATFORM_CONFIGS: Record<Platform, StaticPlatformConfig> = {
  youtube: {
    name: 'YouTube',
    dotColor: '#FF0000',
    avatarBg: 'bg-[#FF0000]',
    avatarContent: (
      <svg className="w-[18px] h-[18px] text-white" fill="currentColor" viewBox="0 0 24 24">
        <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>
      </svg>
    ),
    supportsAccountTypes: false,
  },
  facebook: {
    name: 'Facebook',
    dotColor: '#1877F2',
    avatarBg: 'bg-[#1877F2]',
    avatarContent: <span className="text-white font-bold text-base">f</span>,
    supportsAccountTypes: false,
  },
  linkedin: {
    name: 'LinkedIn',
    dotColor: '#0A66C2',
    avatarBg: 'bg-[#0A66C2]',
    avatarContent: (
      <svg className="w-[18px] h-[18px] text-white" fill="currentColor" viewBox="0 0 24 24">
        <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/>
      </svg>
    ),
    supportsAccountTypes: true,
  },
};

function AccountCard({
  account,
  isSelected,
  config,
  platform,
  onToggle,
}: {
  account: SocialAccount;
  isSelected: boolean;
  config: PlatformConfig;
  platform: Platform;
  onToggle: (id: string, isConnected: boolean) => void;
}) {
  const isConnected = account.isConnected || false;
  const dimmed = !isSelected && !isConnected;

  const getAccountDisplayName = () => {
    if (platform === 'youtube' && account.handle) return `ID: ${account.handle}`;
    if (platform === 'facebook' && account.handle && account.handle !== account.name) return account.handle;
    if (platform === 'linkedin' && account.handle) return `@${account.handle}`;
    return null;
  };

  const getTypeLabel = () => {
    if (platform === 'linkedin') {
      return account.type === 'personal' ? 'Personal Profile' : 'Organization Page';
    }
    if (platform === 'youtube') return 'Channel';
    if (platform === 'facebook') return 'Page';
    return account.type;
  };

  return (
    <div
      className={`
        flex flex-col gap-3 p-4 transition-colors cursor-pointer border
        ${isConnected
          ? 'bg-[#F1F8F4] border-[#BBE3C9]'
          : isSelected
            ? 'bg-[#FFF1E6] border-[#FF6D1F]'
            : 'bg-[#FDFCF9] border-[#E5E2DC] hover:border-[#D6D2CA]'
        }
      `}
      onClick={() => onToggle(account.id, isConnected)}
    >
      {/* Top: Avatar + Info + Checkbox */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3 min-w-0">
          {/* Avatar */}
          {account.profileImageUrl ? (
            <div className="relative w-9 h-9 rounded-full overflow-hidden flex-shrink-0 bg-[#F0EBE0]">
              <Image
                src={account.profileImageUrl}
                alt={account.name}
                fill
                className="object-cover"
              />
            </div>
          ) : (
            <div className={`w-9 h-9 rounded-full ${config.avatarBg} flex items-center justify-center flex-shrink-0`}>
              {config.avatarContent}
            </div>
          )}
          {/* Info */}
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className={`font-sans text-[13px] font-semibold truncate ${dimmed ? 'text-[#777777]' : 'text-[#1A1A1A]'}`}>
              {account.name}
            </span>
            <span className={`font-sans text-[11px] ${dimmed ? 'text-[#999999]' : 'text-[#777777]'}`}>
              {getTypeLabel()}
              {getAccountDisplayName() && ` · ${getAccountDisplayName()}`}
            </span>
          </div>
        </div>

        {/* Checkbox / Connected Badge */}
        {isConnected ? (
          <div className="w-5 h-5 bg-[#16A34A] flex items-center justify-center flex-shrink-0">
            <Check className="w-3 h-3 text-[#FDFCF9]" />
          </div>
        ) : isSelected ? (
          <div className="w-5 h-5 bg-[#FF6D1F] flex items-center justify-center flex-shrink-0">
            <Check className="w-3 h-3 text-[#FDFCF9]" />
          </div>
        ) : (
          <div className="w-5 h-5 border border-[#D6D2CA] bg-[#FDFCF9] flex-shrink-0" />
        )}
      </div>

      {/* Connected label */}
      {isConnected && (
        <span className="font-sans text-[11px] text-[#16A34A] font-medium">
          Already connected
        </span>
      )}
    </div>
  );
}

export default function SocialAccountSelectPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const params = useParams();
  const { user, loading: authLoading } = useAuth();
  const workspaceId = params.workspaceId as string;
  const platform = params.platform as Platform;
  const t = useTranslations('common');

  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [selectedAccounts, setSelectedAccounts] = useState<Set<string>>(new Set());
  const { subscription } = useSubscription();
  const isUsageBilled = subscription?.billingModel === 'usage';
  /**
   * Accounts already connected anywhere. The allowance is per USER, not per
   * platform, so a second platform starts where the first left off — pricing
   * this page as if it were the user's first two would understate the cost.
   */
  const [existingAccountCount, setExistingAccountCount] = useState(0);
  useEffect(() => {
    if (!user?.uid || !isUsageBilled) return;
    let cancelled = false;
    (async () => {
      try {
        const snapshot = await getDocs(
          query(
            collection(db, 'social_accounts'),
            where('ownerId', '==', user.uid),
            where('isActive', '==', true)
          )
        );
        if (!cancelled) setExistingAccountCount(snapshot.size);
      } catch (error) {
        // error-reporting: log-only — the count only drives a price hint. A
        // failure shows the conservative "everything is billed" figure rather
        // than blocking the page, and the server is the authority regardless.
        console.error('Could not count existing accounts:', error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.uid, isUsageBilled]);
  /**
   * How many of the ticked accounts fall inside the allowance, and how many are
   * billed. `existingCount` is what the user already has connected elsewhere —
   * the allowance is per user, not per platform, so a second platform starts
   * where the first left off.
   */
  const includedRemaining = Math.max(0, FREE_ACCOUNT_ALLOWANCE - existingAccountCount);
  const billedCount = isUsageBilled
    ? Math.max(0, selectedAccounts.size - includedRemaining)
    : 0;
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [isOnboarding, setIsOnboarding] = useState(false);
  const isOnboardingRef = useRef(false);
  const fetchedSessionRef = useRef<string | null>(null);

  const isValidPlatform = platform && ['youtube', 'facebook', 'linkedin'].includes(platform);
  const staticConfig = isValidPlatform ? PLATFORM_CONFIGS[platform as Platform] : null;
  const tPlatform = useTranslations(
    `onboardingSocials.platforms.${isValidPlatform ? platform : 'youtube'}`
  );
  // Must be memoized: this object is a dependency of fetchAccountData and of the fetch
  // effect below. Rebuilding it every render gave the callback a new identity every render,
  // which re-fired the effect, which refetched and re-set state — an endless fetch loop that
  // held `loading` true forever and pinned the page on the "Loading channels..." screen.
  const config: PlatformConfig | null = useMemo(
    () =>
      staticConfig
        ? {
            ...staticConfig,
            accountLabel: tPlatform('accountLabel'),
            accountLabelPlural: tPlatform('accountLabelPlural'),
            noAccountsTitle: tPlatform('noAccountsTitle'),
            noAccountsMessage: tPlatform('noAccountsMessage'),
            selectAtLeastOne: tPlatform('selectAtLeastOne'),
          }
        : null,
    [staticConfig, tPlatform]
  );

  useEffect(() => {
    isOnboardingRef.current = isOnboarding;
  }, [isOnboarding]);

  const fetchAccountData = useCallback(async (sessionId: string) => {
    if (!config) return;
    if (!user) {
      toast.error('Authentication required. Please log in again.');
      router.push('/login');
      return;
    }

    // Without a deadline a hung request leaves the page on the loading screen with no
    // error and no way out. Abort, tell the user, and emit a queryable failure event.
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), ACCOUNTS_FETCH_TIMEOUT_MS);

    try {
      setLoading(true);
      const token = await user.getIdToken();
      const response = await fetch(`/api/socials/${platform}/accounts?sessionId=${sessionId}`, {
        headers: { 'Authorization': `Bearer ${token}` },
        signal: controller.signal,
      });

      if (!response.ok) throw new Error(`Failed to fetch account data (${response.status})`);

      const data = await response.json();
      const connectedIds = new Set(
        (data.connectedAccountIds || []).map((id: string | number) => String(id))
      );

      const accountsWithStatus = (data.accounts || []).map((acc: SocialAccount) => {
        const normalizedId = String(acc.id);
        return { ...acc, id: normalizedId, isConnected: connectedIds.has(normalizedId) };
      });

      setAccounts(accountsWithStatus);
      setIsOnboarding(data.onboarding || false);

      const nonConnectedIds = new Set<string>(
        accountsWithStatus
          .filter((acc: SocialAccount) => !acc.isConnected)
          .map((acc: SocialAccount) => acc.id)
      );
      setSelectedAccounts(nonConnectedIds);
    } catch (error) {
      // error-reporting: log-only — an aborted request is the user navigating
      // away
      const timedOut = error instanceof Error && error.name === 'AbortError';
      console.error('Error fetching account data:', error);
      trackFlowFailure('social_connect', timedOut ? 'accounts_fetch_timeout' : 'accounts_fetch_failed', {
        platform,
        sessionId,
      });
      toast.error(`Failed to load ${config.accountLabelPlural.toLowerCase()}. Please try connecting again.`);
      router.push(`/workspace/${workspaceId}/analytics`);
    } finally {
      clearTimeout(timeout);
      setLoading(false);
    }
  }, [router, workspaceId, platform, config, user]);

  useEffect(() => {
    if (!isValidPlatform) {
      toast.error('Invalid platform');
      router.push(`/workspace/${workspaceId}/analytics`);
    }
  }, [isValidPlatform, router, workspaceId]);

  useEffect(() => {
    if (!config) return;
    // Wait for auth to resolve before deciding there's no user
    if (authLoading) return;

    const sessionIdParam = searchParams.get('sessionId');
    if (!sessionIdParam) {
      toast.error('Invalid session. Please try connecting again.');
      router.push(`/workspace/${workspaceId}/analytics`);
      return;
    }

    // Auth resolved with no user. Previously this returned early without clearing
    // `loading`, leaving the page spinning indefinitely with no error shown.
    if (!user) {
      setLoading(false);
      trackFlowFailure('social_connect', 'unauthenticated_on_select', { platform });
      toast.error('Authentication required. Please log in again.');
      router.push('/login');
      return;
    }

    // Fetch exactly once per session, independent of how often this effect re-runs
    if (fetchedSessionRef.current === sessionIdParam) return;
    fetchedSessionRef.current = sessionIdParam;

    setSessionId(sessionIdParam);
    fetchAccountData(sessionIdParam);
  }, [searchParams, workspaceId, router, fetchAccountData, config, user, authLoading, platform]);

  if (!isValidPlatform || !config) {
    return <BrandedLoading message={t('redirecting')} />;
  }

  const handleToggleAccount = (accountId: string, isConnected: boolean) => {
    if (isConnected) return;
    const newSelected = new Set(selectedAccounts);
    if (newSelected.has(accountId)) {
      newSelected.delete(accountId);
    } else {
      newSelected.add(accountId);
    }
    setSelectedAccounts(newSelected);
  };

  const handleSave = async () => {
    if (selectedAccounts.size === 0) {
      toast.error(config.selectAtLeastOne);
      return;
    }
    if (!sessionId) {
      toast.error('Invalid session. Please try connecting again.');
      return;
    }
    if (!user) {
      toast.error('Authentication required. Please log in again.');
      return;
    }

    try {
      setSaving(true);
      const token = await user.getIdToken();
      const response = await fetch(`/api/socials/${platform}/select`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          sessionId,
          selectedAccountIds: Array.from(selectedAccounts),
        }),
      });

      // 402: the selection is beyond the included accounts and is a purchase.
      // Navigate to checkout rather than showing an error — the user picked
      // these accounts deliberately and is being asked to pay, not refused.
      if (response.status === 402) {
        // error-reporting: log-only — an unparseable 402 body just means we
        // fall through to the normal refusal below, which does report.
        const body = (await response.json().catch(() => null)) as
          | { checkoutUrl?: string | null; error?: string }
          | null;
        if (body?.checkoutUrl) {
          window.location.href = body.checkoutUrl;
          return;
        }
        // No URL means checkout could not be created. Fall through to the
        // normal refusal so the user is told something rather than nothing.
      }

      if (!response.ok) {
        // `apiResponseError` and not `(await response.json()).error`: a non-OK
        // response is not guaranteed to be JSON. When this route answered with
        // an HTML error page the bare `.json()` threw a SyntaxError, which fell
        // through to the catch below and put
        // `Unexpected token '<', "<!DOCTYPE "... is not valid JSON` in front of
        // the user instead of a reason. The helper swallows an unparseable body
        // and keeps the fallback, and preserves the status so the catch can
        // still tell a server verdict from a network failure.
        throw await apiResponseError(response, 'Failed to connect accounts');
      }

      // `social_account_connected` is emitted by /api/socials/{platform}/select,
      // which is the request that actually writes the accounts. Firing it here
      // as well would double-count, and a browser that happens to still be on
      // this page is not a reliable observer of a server-side write.
      //
      // No toast here. `SocialsTab` on the destination already announces the
      // connection from `?success=<platform>_connected`, so firing one here too
      // stacked two toasts for a single action — and this was the half that
      // rendered untranslated.
      //
      // Both branches go to Connections. The onboarding branch used to land on
      // the dashboard, which never read `?success=`, so that toast was silently
      // dropped; Connections is also simply where you want to be after
      // connecting an account.
      router.push(`/workspace/${workspaceId}/connections?success=${platform}_connected`);
    } catch (error) {
      // `trackFlowFailure` three lines down is already the product event for
      // this, and the select route rejects already-connected accounts and
      // account limits by design.
      reportClientFailure(error, 'socials_select_page.save_accounts');
      trackFlowFailure('social_connect', 'select_save_failed', {
        platform,
        sessionId,
        selectedCount: selectedAccounts.size,
        // Carried on this event too, not just the one `reportClientFailure`
        // emits. This is the half that knows `selectedCount`, and the pair
        // "refused because the plan limit was hit / with 4 selected" is the
        // whole answer — split across two events it is a join nobody runs.
        ...(error instanceof ApiResponseError && error.code
          ? { refusalCode: error.code }
          : {}),
      });
      // Only a verdict our own API actually returned is fit to show. Anything
      // else reaching here is a network failure or a bug in this file, and its
      // `message` is written for us, not for the user — that is how a JSON
      // parser's `Unexpected token '<'` ended up in a toast.
      toast.error(
        error instanceof ApiResponseError ? error.message : 'Failed to connect accounts'
      );
    } finally {
      setSaving(false);
    }
  };

  if (authLoading || loading) {
    return <BrandedLoading message={t('loadingAccounts', { accountType: config.accountLabelPlural.toLowerCase() })} />;
  }

  // Empty state
  if (accounts.length === 0) {
    return (
      <div className="min-h-screen bg-[#FDFCF9] flex items-center justify-center px-6">
        <div className="flex flex-col items-center gap-5 max-w-md text-center">
          <div className="w-12 h-12 rounded-full flex items-center justify-center" style={{ backgroundColor: config.dotColor }}>
            {config.avatarContent}
          </div>
          <div className="flex flex-col gap-1.5">
            <h2 className="font-sans text-[16px] font-semibold text-[#1A1A1A] tracking-[-0.005em]">{config.noAccountsTitle}</h2>
            <p className="font-sans text-[13px] text-[#555555] leading-relaxed">{config.noAccountsMessage}</p>
          </div>
          <button
            onClick={() => router.push(`/workspace/${workspaceId}/analytics`)}
            className="font-sans text-[13px] font-semibold text-[#FDFCF9] bg-[#1A1A1A] hover:bg-[#1A1A1A]/90 transition-colors px-4 py-2"
          >
            {isOnboarding ? 'Back to onboarding' : 'Back to social accounts'}
          </button>
        </div>
      </div>
    );
  }

  // Separate account types for LinkedIn
  const personalAccounts = config.supportsAccountTypes
    ? accounts.filter(acc => acc.type === 'personal')
    : [];
  const organizationAccounts = config.supportsAccountTypes
    ? accounts.filter(acc => acc.type === 'organization')
    : [];
  const otherAccounts = config.supportsAccountTypes ? [] : accounts;

  const nonConnectedCount = accounts.filter(a => !a.isConnected).length;

  const renderSection = (title: string, sectionAccounts: SocialAccount[], count: string) => {
    if (sectionAccounts.length === 0) return null;
    return (
      <div className="flex flex-col gap-3">
        {/* Section header */}
        <div className="flex items-center gap-2">
          <div className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: config.dotColor }} />
          <span className="font-sans text-[13px] font-semibold text-[#1A1A1A]">{title}</span>
          <span className="font-sans text-[11px] text-[#777777]">{count}</span>
        </div>
        {/* Cards grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {sectionAccounts.map((account) => (
            <AccountCard
              key={account.id}
              account={account}
              isSelected={selectedAccounts.has(account.id)}
              config={config}
              platform={platform}
              onToggle={handleToggleAccount}
            />
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#FDFCF9] text-[#1A1A1A]">
      <div className="max-w-5xl mx-auto px-6 md:px-10 py-5 md:py-6 flex flex-col gap-5">
        {/* Header */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-2.5">
              <button
                onClick={() => router.push(`/workspace/${workspaceId}/analytics`)}
                className="p-1 -ml-1 text-[#777777] hover:text-[#1A1A1A] hover:bg-[#F5F0E5] transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <h1 className="font-sans text-[18px] font-semibold text-[#1A1A1A] tracking-[-0.005em]">
                Connect {config.name} accounts
              </h1>
            </div>

            <div className="flex items-center gap-2">
              {selectedAccounts.size > 0 && (
                <span className="font-sans text-[12px] font-medium text-[#FF6D1F]">
                  {selectedAccounts.size} selected
                </span>
              )}
              <button
                onClick={handleSave}
                disabled={saving || selectedAccounts.size === 0}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#FF6D1F] hover:bg-[#FF6D1F]/90 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <Plus className="w-3.5 h-3.5 text-[#FDFCF9]" />
                <span className="font-sans text-[13px] font-semibold text-[#FDFCF9]">
                  {saving
                    ? 'Connecting…'
                    : billedCount > 0
                      ? 'Continue to payment'
                      : 'Connect selected'}
                </span>
              </button>
            </div>
          </div>

          <p className="font-sans text-[13px] text-[#555555]">
            Select the accounts you want to connect. You can choose multiple profiles from each platform.
          </p>

          {/* Priced HERE, where the quantity is chosen, rather than sprung on a
              Stripe card form afterwards. The user is already deciding how many;
              this is the only place the number is theirs to change. */}
          {isUsageBilled && selectedAccounts.size > 0 && (
            <p className="font-sans text-[13px] text-[#1A1A1A]">
              {billedCount > 0 ? (
                <>
                  <span className="font-semibold">
                    ${billedCount * ACCOUNT_PRICE_USD}/month
                  </span>{' '}
                  — {includedRemaining > 0 ? `${includedRemaining} included, ` : ''}
                  {billedCount} billed at ${ACCOUNT_PRICE_USD} each.
                </>
              ) : (
                <span className="text-[#555555]">Included — nothing to pay.</span>
              )}
            </p>
          )}
        </div>

        {/* Account sections */}
        <div className="flex flex-col gap-5">
          {config.supportsAccountTypes ? (
            <>
              {renderSection(
                'Personal account',
                personalAccounts,
                `${personalAccounts.length} found`
              )}
              {renderSection(
                'Organization pages',
                organizationAccounts,
                `${organizationAccounts.length} found`
              )}
            </>
          ) : (
            renderSection(
              config.name,
              otherAccounts,
              `${nonConnectedCount} ${config.accountLabelPlural.toLowerCase()} found`
            )
          )}
        </div>

        {/* Footer tip */}
        <div className="flex items-start gap-2 pt-2">
          <Info className="w-3.5 h-3.5 text-[#999999] mt-0.5 flex-shrink-0" />
          <span className="font-sans text-[12px] text-[#777777] leading-relaxed">
            {platform === 'linkedin'
              ? 'LinkedIn lets you connect personal profiles and organization pages separately. Select all the accounts you want to manage.'
              : platform === 'youtube'
                ? 'YouTube channels are linked through your Google account. Select the channels you want to publish to.'
                : `Select which ${config.name} ${config.accountLabelPlural.toLowerCase()} you want to manage from your workspace.`
            }
          </span>
        </div>
      </div>
    </div>
  );
}
