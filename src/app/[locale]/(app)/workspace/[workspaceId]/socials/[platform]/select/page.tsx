'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { useSearchParams, useRouter, useParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { toast } from 'sonner';
import { Checkbox } from '@/components/ui/checkbox';
import { Building2, User, CheckCircle2, Video } from 'lucide-react';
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
  bgGradient: string;
  primaryColorClasses: {
    bg: string;
    hover: string;
    border: string;
    borderHover: string;
    text: string;
    icon: string;
    headerBg: string;
    avatarGradient: string;
  };
  icon: React.ReactNode;
  headerIcon: React.ReactNode;
  supportsAccountTypes: boolean; // LinkedIn has personal/organization sections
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
    bgGradient: 'from-background to-muted',
    primaryColorClasses: {
      bg: 'bg-primary',
      hover: 'hover:bg-primary/90',
      border: 'border-primary',
      borderHover: 'hover:border-primary/70',
      text: 'text-primary',
      icon: 'text-[#FF0000]',
      headerBg: 'bg-[#FF0000]',
      avatarGradient: 'from-[#FF0000] to-[#CC0000]',
    },
    icon: <Video className="w-6 h-6 text-[#FF0000]" />,
    headerIcon: (
      <svg className="w-9 h-9 text-white" fill="currentColor" viewBox="0 0 24 24">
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
    bgGradient: 'from-background to-muted',
    primaryColorClasses: {
      bg: 'bg-primary',
      hover: 'hover:bg-primary/90',
      border: 'border-primary',
      borderHover: 'hover:border-primary/70',
      text: 'text-primary',
      icon: 'text-[#1877F2]',
      headerBg: 'bg-[#1877F2]',
      avatarGradient: 'from-[#1877F2] to-[#1565C0]',
    },
    icon: <Building2 className="w-6 h-6 text-[#1877F2]" />,
    headerIcon: <Building2 className="w-8 h-8 text-white" />,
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
    bgGradient: 'from-background to-muted',
    primaryColorClasses: {
      bg: 'bg-primary',
      hover: 'hover:bg-primary/90',
      border: 'border-primary',
      borderHover: 'hover:border-primary/70',
      text: 'text-primary',
      icon: 'text-[#0A66C2]',
      headerBg: 'bg-[#0A66C2]',
      avatarGradient: 'from-[#0A66C2] to-[#084C94]',
    },
    icon: <Building2 className="w-6 h-6 text-[#0A66C2]" />,
    headerIcon: (
      <svg className="w-9 h-9 text-white" fill="currentColor" viewBox="0 0 24 24">
        <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/>
      </svg>
    ),
    supportsAccountTypes: true,
  },
};

export default function SocialAccountSelectPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const params = useParams();
  const { user, loading: authLoading } = useAuth();
  const workspaceId = params.workspaceId as string;
  const platform = params.platform as Platform;
  const t = useTranslations('common');

  // All hooks must be called before any early returns
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [selectedAccounts, setSelectedAccounts] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [isOnboarding, setIsOnboarding] = useState(false);
  const isOnboardingRef = useRef(false);

  // Validate platform
  const isValidPlatform = platform && ['youtube', 'facebook', 'linkedin'].includes(platform);
  const config = isValidPlatform ? PLATFORM_CONFIGS[platform as Platform] : null;

  useEffect(() => {
    isOnboardingRef.current = isOnboarding;
  }, [isOnboarding]);

  const fetchAccountData = useCallback(async (sessionId: string) => {
    if (!config) return; // Guard against null config
    if (!user) {
      toast.error('Authentication required. Please log in again.');
      router.push('/login');
      return;
    }

    try {
      setLoading(true);
      const token = await user.getIdToken();
      const response = await fetch(`/api/socials/${platform}/accounts?sessionId=${sessionId}`, {
        headers: {
          'Authorization': `Bearer ${token}`,
        },
      });
      
      if (!response.ok) {
        throw new Error('Failed to fetch account data');
      }

      const data = await response.json();
      
      // Normalize all IDs to strings for consistent comparison
      const connectedIds = new Set(
        (data.connectedAccountIds || []).map((id: string | number) => String(id))
      );
      
      console.log('Connected account IDs:', Array.from(connectedIds));
      console.log('Session accounts:', (data.accounts || []).map((acc: SocialAccount) => ({
        id: acc.id,
        name: acc.name,
        type: typeof acc.id
      })));
      
      // Mark accounts as connected - normalize account IDs to strings
      const accountsWithStatus = (data.accounts || []).map((acc: SocialAccount) => {
        const normalizedId = String(acc.id);
        const isConnected = connectedIds.has(normalizedId);
        console.log(`Account "${acc.name}" (ID: ${normalizedId}, type: ${typeof acc.id}) - Connected: ${isConnected}`);
        return {
          ...acc,
          id: normalizedId, // Ensure ID is a string
          isConnected,
        };
      });
      
      setAccounts(accountsWithStatus);

      // Track onboarding mode
      setIsOnboarding(data.onboarding || false);

      // Pre-select all non-connected accounts by default
      const nonConnectedIds = new Set<string>(
        accountsWithStatus
          .filter((acc: SocialAccount) => !acc.isConnected)
          .map((acc: SocialAccount) => acc.id)
      );
      setSelectedAccounts(nonConnectedIds);
    } catch (error) {
      console.error('Error fetching account data:', error);
      toast.error(`Failed to load ${config.accountLabelPlural.toLowerCase()}. Please try connecting again.`);
      // Redirect based on onboarding mode
      router.push(isOnboardingRef.current ? '/onboarding' : `/workspace/${workspaceId}/socials`);
    } finally {
      setLoading(false);
    }
  }, [router, workspaceId, platform, config, user]);

  // useEffect hooks must be called before any early returns
  useEffect(() => {
    if (!isValidPlatform) {
      toast.error('Invalid platform');
      router.push(`/workspace/${workspaceId}/socials`);
    }
  }, [isValidPlatform, router, workspaceId]);

  useEffect(() => {
    if (!config) return; // Don't fetch if platform is invalid
    if (!user) return; // Wait for user to be available

    const sessionIdParam = searchParams.get('sessionId');
    if (!sessionIdParam) {
      toast.error('Invalid session. Please try connecting again.');
      router.push(`/workspace/${workspaceId}/socials`);
      return;
    }
    setSessionId(sessionIdParam);
    fetchAccountData(sessionIdParam);
  }, [searchParams, workspaceId, router, fetchAccountData, config, user]);

  // Early return after all hooks are called
  if (!isValidPlatform || !config) {
    return <BrandedLoading message={t('redirecting')} />;
  }

  const handleToggleAccount = (accountId: string, isConnected: boolean) => {
    if (isConnected) return; // Don't allow toggling connected accounts
    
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
      
      // Redirect based on onboarding flag
      // Note: Toast will be shown on the destination page using translated messages
      if (responseData.onboarding) {
        router.push(`/onboarding?success=${platform}_connected`);
      } else {
        router.push(`/workspace/${workspaceId}/socials?success=${platform}_connected`);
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

  if (accounts.length === 0) {
    return (
      <div className={`min-h-screen bg-white dark:bg-palette-dark ${isOnboarding ? 'dark' : ''}`}>
        <div className="container mx-auto px-4 py-8">
          <div className="mb-8">
            <h1 className="text-3xl font-bold text-palette-navy dark:text-palette-cream">{config.noAccountsTitle}</h1>
            <p className="text-muted-foreground dark:text-palette-cream/70 mt-2">{config.noAccountsMessage}</p>
          </div>
          <div className="mt-8 flex justify-center">
            <Button
              onClick={() => router.push(isOnboarding ? '/onboarding' : `/workspace/${workspaceId}/socials`)}
              className={isOnboarding ? 'bg-palette-orange hover:bg-palette-orange/90 text-white' : ''}
            >
              {isOnboarding ? 'Back to Onboarding' : 'Back to Social Accounts'}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // For LinkedIn, separate personal and organization accounts
  const personalAccounts = config.supportsAccountTypes 
    ? accounts.filter(acc => acc.type === 'personal')
    : [];
  const organizationAccounts = config.supportsAccountTypes
    ? accounts.filter(acc => acc.type === 'organization')
    : [];
  const otherAccounts = config.supportsAccountTypes
    ? []
    : accounts;

  const getAccountDisplayName = (account: SocialAccount) => {
    if (platform === 'youtube' && account.handle) {
      return `ID: ${account.handle}`;
    }
    if (platform === 'facebook' && account.handle && account.handle !== account.name) {
      return account.handle;
    }
    if (platform === 'linkedin' && account.handle) {
      return `@${account.handle}`;
    }
    return null;
  };

  const renderAccountCard = (account: SocialAccount) => {
    const isSelected = selectedAccounts.has(account.id);
    let cardClasses = '';
    if (account.isConnected) {
      cardClasses = 'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-700 cursor-not-allowed opacity-90';
    } else if (isSelected) {
      cardClasses = `${config.primaryColorClasses.border} !bg-white dark:!bg-palette-dark cursor-pointer shadow-md`;
    } else {
      cardClasses = '!border-gray-300 dark:!border-palette-cream/20 !bg-white dark:!bg-palette-dark hover:!border-gray-400 dark:hover:!border-palette-cream/40 hover:shadow-md cursor-pointer';
    }

    return (
      <div
        key={account.id}
        className={`p-5 border-2 rounded-xl transition-all shadow ${cardClasses}`}
        style={account.isConnected ? {} : undefined}
        onClick={() => handleToggleAccount(account.id, account.isConnected || false)}
      >
        <div className="flex items-center gap-4">
          {account.isConnected ? (
            <div className="flex-shrink-0">
              <CheckCircle2 className="w-6 h-6 text-green-600 dark:text-green-400" />
            </div>
          ) : (
            <Checkbox
              checked={isSelected}
              onCheckedChange={() => handleToggleAccount(account.id, account.isConnected || false)}
              onClick={(e) => e.stopPropagation()}
              className="flex-shrink-0"
            />
          )}
          {account.profileImageUrl ? (
            <div className="relative w-14 h-14 rounded-full overflow-hidden border-2 border-gray-300 dark:border-palette-cream/30 flex-shrink-0 shadow-sm">
              <Image
                src={account.profileImageUrl}
                alt={account.name}
                fill
                className="object-cover"
              />
            </div>
          ) : (
            <div className={`w-14 h-14 rounded-full bg-gradient-to-br ${config.primaryColorClasses.avatarGradient} flex items-center justify-center text-white font-bold text-xl flex-shrink-0 shadow-sm`}>
              {account.name.charAt(0).toUpperCase()}
            </div>
          )}
          <div className="flex-1 min-w-0">
            <div className="font-semibold text-palette-navy dark:text-palette-cream text-lg truncate">{account.name}</div>
            {getAccountDisplayName(account) && (
              <div className={`text-sm text-muted-foreground dark:text-palette-cream/70 truncate ${platform === 'youtube' ? 'font-mono' : ''}`}>
                {getAccountDisplayName(account)}
              </div>
            )}
          </div>
          {account.isConnected && (
            <div className="flex-shrink-0">
              <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold bg-green-100 dark:bg-green-900/40 text-green-800 dark:text-green-300">
                Connected
              </span>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className={`min-h-screen bg-white dark:bg-palette-dark ${isOnboarding ? 'dark' : ''}`}>
      <div className="container mx-auto px-4 py-12 max-w-4xl">
        {/* Header */}
        <div className="mb-10 text-center">
          <div className={`inline-flex items-center justify-center w-16 h-16 ${config.primaryColorClasses.headerBg} rounded-full mb-4`}>
            {config.headerIcon}
          </div>
          <h1 className="text-4xl font-bold text-palette-navy dark:text-palette-cream mb-3">Select {config.name} {config.accountLabelPlural}</h1>
          <p className="text-lg text-muted-foreground dark:text-palette-cream/70 max-w-2xl mx-auto">
            {platform === 'linkedin' 
              ? 'Choose your personal profile and/or business pages to connect to your workspace. Already connected accounts will be shown below.'
              : `Choose which ${config.name} ${config.accountLabelPlural.toLowerCase()} you'd like to connect to your workspace. Already connected ${config.accountLabelPlural.toLowerCase()} will be shown below.`
            }
          </p>
        </div>

        {/* Accounts Section */}
        {config.supportsAccountTypes ? (
          <div className="space-y-6">
            {/* Personal Accounts Section */}
            {personalAccounts.length > 0 && (
              <div className="bg-white dark:bg-palette-dark rounded-xl shadow-sm border-2 border-gray-200 dark:border-palette-cream/20 p-6">
                <h2 className="text-xl font-semibold mb-6 flex items-center gap-2 text-palette-navy dark:text-palette-cream">
                  <User className="w-6 h-6 text-secondary" />
                  Personal Account
                </h2>
                <div className="space-y-3">
                  {personalAccounts.map(renderAccountCard)}
                </div>
              </div>
            )}

            {/* Organization Accounts Section */}
            {organizationAccounts.length > 0 && (
              <div className="bg-white dark:bg-palette-dark rounded-xl shadow-sm border-2 border-gray-200 dark:border-palette-cream/20 p-6">
                <h2 className="text-xl font-semibold mb-6 flex items-center gap-2 text-palette-navy dark:text-palette-cream">
                  <Building2 className="w-6 h-6 text-secondary" />
                  Business Accounts ({organizationAccounts.length})
                </h2>
                <div className="space-y-3">
                  {organizationAccounts.map(renderAccountCard)}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="bg-white dark:bg-palette-dark rounded-xl shadow-sm border-2 border-gray-200 dark:border-palette-cream/20 p-6 mb-8">
            <h2 className="text-xl font-semibold mb-6 flex items-center gap-2 text-palette-navy dark:text-palette-cream">
              {config.icon}
              {config.name} {config.accountLabelPlural} ({accounts.length})
            </h2>
            <div className="space-y-3">
              {otherAccounts.map(renderAccountCard)}
            </div>
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex gap-4 justify-end mt-8 sticky bottom-6">
          <Button
            variant="outline"
            size="lg"
            onClick={() => router.push(isOnboarding ? '/onboarding' : `/workspace/${workspaceId}/socials`)}
            disabled={saving}
            className="px-8 shadow-md bg-white dark:bg-palette-dark hover:bg-gray-50 dark:hover:bg-palette-cream/5 border-gray-300 dark:border-palette-cream/20"
          >
            {isOnboarding ? 'Back to Onboarding' : 'Cancel'}
          </Button>
          <Button
            size="lg"
            onClick={handleSave}
            disabled={saving || selectedAccounts.size === 0}
            className="px-8 shadow-md bg-palette-gold hover:bg-palette-gold/90 text-white"
          >
            {saving ? 'Connecting...' : `Connect ${selectedAccounts.size} ${config.accountLabel}${selectedAccounts.size === 1 ? '' : '(s)'}`}
          </Button>
        </div>
      </div>
    </div>
  );
}

