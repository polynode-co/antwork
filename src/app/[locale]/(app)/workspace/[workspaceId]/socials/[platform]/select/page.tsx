'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { useSearchParams, useRouter, useParams } from 'next/navigation';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { toast } from 'sonner';
import { Check, Plus, Info, ArrowLeft } from 'lucide-react';
import Image from 'next/image';
import { useAuth } from '@/components/auth/auth-context';
import { useTranslations } from 'next-intl';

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

interface PlatformConfig {
  name: string;
  accountLabel: string;
  accountLabelPlural: string;
  noAccountsTitle: string;
  noAccountsMessage: string;
  selectAtLeastOne: string;
  successMessage: (count: number) => string;
  dotColor: string;
  avatarBg: string;
  avatarContent: React.ReactNode;
  supportsAccountTypes: boolean;
}

const PLATFORM_CONFIGS: Record<Platform, PlatformConfig> = {
  youtube: {
    name: 'YouTube',
    accountLabel: 'Channel',
    accountLabelPlural: 'Channels',
    noAccountsTitle: 'No Channels Found',
    noAccountsMessage: "We couldn't find any YouTube channels associated with your account.",
    selectAtLeastOne: 'Please select at least one channel to connect',
    successMessage: (count) => `Successfully connected ${count} YouTube channel${count === 1 ? '' : 's'}`,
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
    accountLabel: 'Page',
    accountLabelPlural: 'Pages',
    noAccountsTitle: 'No Pages Found',
    noAccountsMessage: "We couldn't find any Facebook pages associated with your account.",
    selectAtLeastOne: 'Please select at least one page to connect',
    successMessage: (count) => `Successfully connected ${count} Facebook page${count === 1 ? '' : 's'}`,
    dotColor: '#1877F2',
    avatarBg: 'bg-[#1877F2]',
    avatarContent: <span className="text-white font-bold text-base">f</span>,
    supportsAccountTypes: false,
  },
  linkedin: {
    name: 'LinkedIn',
    accountLabel: 'Account',
    accountLabelPlural: 'Accounts',
    noAccountsTitle: 'No Accounts Found',
    noAccountsMessage: "We couldn't find any LinkedIn accounts associated with your email.",
    selectAtLeastOne: 'Please select at least one account to connect',
    successMessage: (count) => `Successfully connected ${count} LinkedIn account${count === 1 ? '' : 's'}`,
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
        flex flex-col gap-4 rounded-[10px] p-5 transition-all cursor-pointer
        ${isConnected
          ? 'bg-[#141418] border border-emerald-600/50'
          : isSelected
            ? 'bg-[#141418] border-[1.5px] border-[#FF6D1F]'
            : 'bg-[#141418] border border-[#222222] hover:border-[#333333]'
        }
      `}
      onClick={() => onToggle(account.id, isConnected)}
    >
      {/* Top: Avatar + Info + Checkbox */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          {/* Avatar */}
          {account.profileImageUrl ? (
            <div className="relative w-10 h-10 rounded-full overflow-hidden flex-shrink-0">
              <Image
                src={account.profileImageUrl}
                alt={account.name}
                fill
                className="object-cover"
              />
            </div>
          ) : (
            <div className={`w-10 h-10 rounded-full ${config.avatarBg} flex items-center justify-center flex-shrink-0`}>
              {config.avatarContent}
            </div>
          )}
          {/* Info */}
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className={`font-inter text-[13px] font-semibold truncate ${dimmed ? 'text-[#888888]' : 'text-[#F5F0E8]'}`}>
              {account.name}
            </span>
            <span className={`font-jetbrains text-[10px] ${dimmed ? 'text-[#444444]' : 'text-[#555555]'}`}>
              {getTypeLabel()}
              {getAccountDisplayName() && ` · ${getAccountDisplayName()}`}
            </span>
          </div>
        </div>

        {/* Checkbox / Connected Badge */}
        {isConnected ? (
          <div className="w-[22px] h-[22px] rounded-md bg-emerald-600 flex items-center justify-center flex-shrink-0">
            <Check className="w-3.5 h-3.5 text-white" />
          </div>
        ) : isSelected ? (
          <div className="w-[22px] h-[22px] rounded-md bg-[#FF6D1F] flex items-center justify-center flex-shrink-0">
            <Check className="w-3.5 h-3.5 text-[#0A0A0A]" />
          </div>
        ) : (
          <div className="w-[22px] h-[22px] rounded-md border-[1.5px] border-[#333333] flex-shrink-0" />
        )}
      </div>

      {/* Connected label */}
      {isConnected && (
        <span className="font-jetbrains text-[10px] text-emerald-500 font-semibold">
          already connected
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
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [isOnboarding, setIsOnboarding] = useState(false);
  const isOnboardingRef = useRef(false);

  const isValidPlatform = platform && ['youtube', 'facebook', 'linkedin'].includes(platform);
  const config = isValidPlatform ? PLATFORM_CONFIGS[platform as Platform] : null;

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

    try {
      setLoading(true);
      const token = await user.getIdToken();
      const response = await fetch(`/api/socials/${platform}/accounts?sessionId=${sessionId}`, {
        headers: { 'Authorization': `Bearer ${token}` },
      });

      if (!response.ok) throw new Error('Failed to fetch account data');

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
      console.error('Error fetching account data:', error);
      toast.error(`Failed to load ${config.accountLabelPlural.toLowerCase()}. Please try connecting again.`);
      router.push(`/workspace/${workspaceId}/dashboard`);
    } finally {
      setLoading(false);
    }
  }, [router, workspaceId, platform, config, user]);

  useEffect(() => {
    if (!isValidPlatform) {
      toast.error('Invalid platform');
      router.push(`/workspace/${workspaceId}/dashboard`);
    }
  }, [isValidPlatform, router, workspaceId]);

  useEffect(() => {
    if (!config) return;
    if (!user) return;

    const sessionIdParam = searchParams.get('sessionId');
    if (!sessionIdParam) {
      toast.error('Invalid session. Please try connecting again.');
      router.push(`/workspace/${workspaceId}/dashboard`);
      return;
    }
    setSessionId(sessionIdParam);
    fetchAccountData(sessionIdParam);
  }, [searchParams, workspaceId, router, fetchAccountData, config, user]);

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

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to connect accounts');
      }

      const responseData = await response.json();
      if (responseData.onboarding) {
        router.push(`/workspace/${workspaceId}/dashboard?success=${platform}_connected`);
      } else {
        router.push(`/workspace/${workspaceId}/dashboard?success=${platform}_connected`);
      }
    } catch (error) {
      console.error('Error saving selected accounts:', error);
      toast.error(error instanceof Error ? error.message : 'Failed to connect accounts');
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
      <div className="min-h-screen bg-[#0A0A0A] flex items-center justify-center">
        <div className="flex flex-col items-center gap-6 max-w-md text-center">
          <div className="w-12 h-12 rounded-full flex items-center justify-center" style={{ backgroundColor: config.dotColor }}>
            {config.avatarContent}
          </div>
          <div className="flex flex-col gap-2">
            <h2 className="font-jetbrains text-lg font-bold text-[#F5F0E8]">{config.noAccountsTitle}</h2>
            <p className="font-inter text-sm text-[#666666]">{config.noAccountsMessage}</p>
          </div>
          <button
            onClick={() => router.push(`/workspace/${workspaceId}/dashboard`)}
            className="font-jetbrains text-xs font-semibold text-[#0A0A0A] bg-[#FF6D1F] hover:bg-[#FF6D1F]/90 transition-colors px-6 py-2.5 rounded-lg"
          >
            {isOnboarding ? 'back to onboarding' : 'back to social accounts'}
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
      <div className="flex flex-col gap-4">
        {/* Section header */}
        <div className="flex items-center gap-2.5">
          <div className="w-2 h-2 rounded-full" style={{ backgroundColor: config.dotColor }} />
          <span className="font-jetbrains text-sm font-semibold text-[#F5F0E8]">{title}</span>
          <span className="font-jetbrains text-[11px] text-[#555555]">{count}</span>
        </div>
        {/* Cards grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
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
    <div className="min-h-screen bg-[#0A0A0A]">
      <div className="max-w-5xl mx-auto px-8 py-10 flex flex-col gap-8">
        {/* Header */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <button
                onClick={() => router.push(`/workspace/${workspaceId}/dashboard`)}
                className="text-[#666666] hover:text-[#999999] transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <h1 className="font-jetbrains text-xl font-bold text-[#F5F0E8]">
                {'// '}select_{platform}_accounts
              </h1>
            </div>

            <div className="flex items-center gap-3">
              {selectedAccounts.size > 0 && (
                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#1A1A1F] border border-[#2A2A35]">
                  <span className="font-jetbrains text-[11px] font-semibold text-[#FF6D1F]">
                    {selectedAccounts.size} selected
                  </span>
                </div>
              )}
              <button
                onClick={handleSave}
                disabled={saving || selectedAccounts.size === 0}
                className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#FF6D1F] hover:bg-[#FF6D1F]/90 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <Plus className="w-3.5 h-3.5 text-[#0A0A0A]" />
                <span className="font-jetbrains text-xs font-semibold text-[#0A0A0A]">
                  {saving ? 'Connecting...' : 'Connect Selected'}
                </span>
              </button>
            </div>
          </div>

          <p className="font-inter text-[13px] text-[#666666]">
            Select the accounts you want to connect. You can choose multiple profiles from each platform.
          </p>
        </div>

        {/* Account sections */}
        <div className="flex flex-col gap-8">
          {config.supportsAccountTypes ? (
            <>
              {renderSection(
                'Personal Account',
                personalAccounts,
                `${personalAccounts.length} found`
              )}
              {renderSection(
                'Organization Pages',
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
        <div className="flex items-start gap-2 pt-4">
          <Info className="w-3.5 h-3.5 text-[#444444] mt-0.5 flex-shrink-0" />
          <span className="font-inter text-xs text-[#444444]">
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
