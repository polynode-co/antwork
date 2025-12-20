'use client';

import { useEffect, useState, useCallback, Suspense } from 'react';
import { useSearchParams, useRouter, useParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import { Checkbox } from '@/components/ui/checkbox';
import { Building2, User, CheckCircle2, Video } from 'lucide-react';
import Image from 'next/image';
import { ChevronLeft } from 'lucide-react';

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
  supportsAccountTypes: boolean;
}

// Platform configs will be created dynamically using translations inside component

function OnboardingSocialAccountSelectContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const params = useParams();
  const platform = params.platform as Platform;
  const t = useTranslations('onboardingSocials');
  const tOnboarding = useTranslations('onboarding');
  const tCommon = useTranslations('common');

  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [selectedAccounts, setSelectedAccounts] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);

  const isValidPlatform = platform && ['youtube', 'facebook', 'linkedin'].includes(platform);
  
  // Create platform configs dynamically using translations
  const platformConfigs: Record<Platform, PlatformConfig> = {
    youtube: {
      name: 'YouTube',
      accountLabel: t('platforms.youtube.accountLabel'),
      accountLabelPlural: t('platforms.youtube.accountLabelPlural'),
      noAccountsTitle: t('platforms.youtube.noAccountsTitle'),
      noAccountsMessage: t('platforms.youtube.noAccountsMessage'),
      selectAtLeastOne: t('platforms.youtube.selectAtLeastOne'),
      successMessage: (count) => {
        const plural = count === 1 ? '' : 's';
        return t('platforms.youtube.successMessage', { count, plural });
      },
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
      accountLabel: t('platforms.facebook.accountLabel'),
      accountLabelPlural: t('platforms.facebook.accountLabelPlural'),
      noAccountsTitle: t('platforms.facebook.noAccountsTitle'),
      noAccountsMessage: t('platforms.facebook.noAccountsMessage'),
      selectAtLeastOne: t('platforms.facebook.selectAtLeastOne'),
      successMessage: (count) => {
        const plural = count === 1 ? '' : 's';
        return t('platforms.facebook.successMessage', { count, plural });
      },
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
      accountLabel: t('platforms.linkedin.accountLabel'),
      accountLabelPlural: t('platforms.linkedin.accountLabelPlural'),
      noAccountsTitle: t('platforms.linkedin.noAccountsTitle'),
      noAccountsMessage: t('platforms.linkedin.noAccountsMessage'),
      selectAtLeastOne: t('platforms.linkedin.selectAtLeastOne'),
      successMessage: (count) => {
        const plural = count === 1 ? '' : 's';
        return t('platforms.linkedin.successMessage', { count, plural });
      },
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
  
  const config = isValidPlatform ? platformConfigs[platform as Platform] : null;

  const fetchAccountData = useCallback(async (sessionId: string) => {
    if (!config) return;
    
    try {
      setLoading(true);
      
      // Add timeout to prevent infinite loading
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 30000); // 30 second timeout
      
      const response = await fetch(`/api/socials/${platform}/accounts?sessionId=${sessionId}`, {
        signal: controller.signal,
      });
      
      clearTimeout(timeoutId);
      
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({ error: 'Unknown error' }));
        console.error('API error response:', {
          status: response.status,
          statusText: response.statusText,
          error: errorData,
        });
        throw new Error(errorData.error || `Failed to fetch account data (${response.status})`);
      }

      const data = await response.json();
      
      // Validate response data
      if (!data || typeof data !== 'object') {
        throw new Error('Invalid response data from server');
      }
      
      // Extract workspaceId from session data if available
      // We'll get it from the accounts API response or session
      const connectedIds = new Set(
        (data.connectedAccountIds || []).map((id: string | number) => String(id))
      );
      
      // Ensure accounts is an array
      const accountsArray = Array.isArray(data.accounts) ? data.accounts : [];
      
      const accountsWithStatus = accountsArray.map((acc: SocialAccount) => {
        const normalizedId = String(acc.id);
        const isConnected = connectedIds.has(normalizedId);
        return {
          ...acc,
          id: normalizedId,
          isConnected,
        };
      });
      
      console.log(`Loaded ${accountsWithStatus.length} ${platform} accounts`);
      setAccounts(accountsWithStatus);
      
      const nonConnectedIds = new Set<string>(
        accountsWithStatus
          .filter((acc: SocialAccount) => !acc.isConnected)
          .map((acc: SocialAccount) => acc.id)
      );
      setSelectedAccounts(nonConnectedIds);
    } catch (error) {
      console.error('Error fetching account data:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      const isAborted = error instanceof Error && error.name === 'AbortError';
      
      console.error('Error details:', {
        error: errorMessage,
        platform,
        sessionId,
        isAborted,
      });
      
      if (isAborted) {
        toast.error('Request timed out. Please check your connection and try again.');
      } else if (config) {
        toast.error(t('errors.failedLoadAccounts', { accountLabelPlural: config.accountLabelPlural }) || `Failed to load ${config.accountLabelPlural.toLowerCase()}. Please try again.`);
      } else {
        toast.error(t('errors.failedConnect') || 'Failed to connect. Please try again.');
      }
      
      // Redirect after a short delay to allow user to see the error message
      setTimeout(() => {
        router.push('/onboarding');
      }, 2000);
    } finally {
      setLoading(false);
    }
  }, [router, platform, config, t]);

  useEffect(() => {
    if (!isValidPlatform) {
      toast.error(t('errors.invalidPlatform'));
      router.push('/onboarding');
    }
  }, [isValidPlatform, router, t]);

  useEffect(() => {
    if (!config) return;
    
    const sessionIdParam = searchParams.get('sessionId');
    if (!sessionIdParam) {
      toast.error(t('errors.invalidSession'));
      router.push('/onboarding');
      return;
    }
    setSessionId(sessionIdParam);
    
    fetchAccountData(sessionIdParam);
  }, [searchParams, router, fetchAccountData, config, t]);

  if (!isValidPlatform || !config) {
    return <BrandedLoading message="Redirecting..." />;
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
      toast.error(t('errors.invalidSession'));
      return;
    }

    try {
      setSaving(true);
      const response = await fetch(`/api/socials/${platform}/select`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sessionId,
          selectedAccountIds: Array.from(selectedAccounts),
        }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || t('errors.failedConnect'));
      }

      await response.json();
      toast.success(config.successMessage(selectedAccounts.size));
      
      // Always redirect back to onboarding
      router.push(`/onboarding?success=${platform}_connected`);
    } catch (error) {
      console.error('Error saving selected accounts:', error);
      toast.error(error instanceof Error ? error.message : 'Failed to connect accounts');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <BrandedLoading message={t('loading.loadingAccounts', { accountLabelPlural: config.accountLabelPlural })} />;
  }

  if (accounts.length === 0) {
    return (
      <div className="min-h-screen flex flex-col md:flex-row bg-palette-cream">
        {/* Left Sidebar */}
        <div className="hidden md:flex w-[400px] bg-palette-navy text-white p-8 flex-col relative overflow-hidden">
          <div className="absolute inset-0 opacity-5">
            <div className="absolute top-0 left-0 w-64 h-64 bg-palette-gold rounded-full -translate-x-1/2 -translate-y-1/2"></div>
            <div className="absolute bottom-0 right-0 w-96 h-96 bg-palette-blue rounded-full translate-x-1/3 translate-y-1/3"></div>
          </div>
          <div className="relative z-10 flex flex-col h-full">
            <div className="mb-12">
              <div className="mb-6">
                <Image 
                  src="/logo.svg" 
                  alt="Antwork Logo" 
                  width={48} 
                  height={48}
                  className="object-contain brightness-0 invert"
                />
              </div>
              <h1 className="text-3xl font-bold mb-2">{tOnboarding('welcome.title')}</h1>
              <p className="text-white/70 text-sm">
                {tOnboarding('welcome.subtitle')}
              </p>
            </div>
          </div>
        </div>

        {/* Mobile Header */}
        <div className="md:hidden bg-palette-navy text-white px-4 py-4">
          <div className="flex items-center gap-3 mb-3">
            <Image 
              src="/logo.svg" 
              alt="Antwork Logo" 
              width={32} 
              height={32}
              className="object-contain brightness-0 invert"
            />
            <div className="flex-1">
              <h1 className="text-lg font-bold">{tOnboarding('welcome.mobileTitle')}</h1>
            </div>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 flex flex-col">
          <div className="flex-1 flex items-center justify-center px-4 sm:px-6 md:px-12 pb-12 pt-6 md:pt-12">
            <div className="w-full max-w-2xl text-center">
              <h1 className="text-3xl font-bold text-palette-navy mb-4">{config.noAccountsTitle}</h1>
              <p className="text-palette-navy/70 mt-2 mb-8">{config.noAccountsMessage}</p>
              <Button onClick={() => router.push('/onboarding')} className="bg-[#FFC700] hover:bg-[#FFC700]/90 text-[#183b4e]">
                {t('buttons.backToOnboarding')}
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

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
      cardClasses = 'bg-green-50 border-green-200 cursor-not-allowed opacity-90';
    } else if (isSelected) {
      cardClasses = `${config.primaryColorClasses.border} !bg-white cursor-pointer shadow-md`;
    } else {
      cardClasses = '!border-gray-300 !bg-white hover:!border-gray-400 hover:shadow-md cursor-pointer';
    }

    return (
      <div
        key={account.id}
        className={`p-5 border-2 rounded-xl transition-all shadow ${cardClasses}`}
        style={account.isConnected ? {} : { backgroundColor: '#ffffff' }}
        onClick={() => handleToggleAccount(account.id, account.isConnected || false)}
      >
        <div className="flex items-center gap-4">
          {account.isConnected ? (
            <div className="flex-shrink-0">
              <CheckCircle2 className="w-6 h-6 text-green-600" />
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
            <div className="relative w-14 h-14 rounded-full overflow-hidden border-2 border-gray-300 flex-shrink-0 shadow-sm">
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
            <div className="font-semibold text-palette-navy text-lg truncate">{account.name}</div>
            {getAccountDisplayName(account) && (
              <div className={`text-sm text-palette-navy/70 truncate ${platform === 'youtube' ? 'font-mono' : ''}`}>
                {getAccountDisplayName(account)}
              </div>
            )}
          </div>
          {account.isConnected && (
            <div className="flex-shrink-0">
              <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold bg-green-100 text-green-800">
                {t('status.connected')}
              </span>
            </div>
          )}
        </div>
      </div>
    );
  };

  // Define steps outside of conditional logic
  const steps = [
    { number: 1, title: tOnboarding('steps.step1.title')},
    { number: 2, title: tOnboarding('steps.step2.title') },
    { number: 3, title: tOnboarding('steps.step3.title') },
    { number: 4, title: tOnboarding('steps.step4.title') },
    { number: 5, title: tOnboarding('steps.step5.title') },
  ];
  const currentStep = 4;

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-palette-cream">
      {/* Left Sidebar - Navy Blue with Progress - Hidden on Mobile */}
      <div className="hidden md:flex w-[400px] bg-palette-navy text-white p-8 flex-col relative overflow-hidden">
        {/* Decorative background pattern */}
        <div className="absolute inset-0 opacity-5">
          <div className="absolute top-0 left-0 w-64 h-64 bg-palette-gold rounded-full -translate-x-1/2 -translate-y-1/2"></div>
          <div className="absolute bottom-0 right-0 w-96 h-96 bg-palette-blue rounded-full translate-x-1/3 translate-y-1/3"></div>
        </div>

        <div className="relative z-10 flex flex-col h-full">
          {/* Logo and Welcome */}
          <div className="mb-12">
            <div className="mb-6">
              <Image 
                src="/logo.svg" 
                alt="Antwork Logo" 
                width={48} 
                height={48}
                className="object-contain brightness-0 invert"
              />
            </div>
            <h1 className="text-3xl font-bold mb-2">{tOnboarding('welcome.title')}</h1>
            <p className="text-white/70 text-sm">
              {tOnboarding('welcome.subtitleExtended')}
            </p>
          </div>

          {/* Setup Progress */}
          <div className="mb-6">
            <h3 className="text-sm font-semibold mb-4 text-white/90">{tOnboarding('steps.setupProgress')}</h3>
            <div className="space-y-3">
              {steps.map((step) => (
                <div 
                  key={step.number}
                  className={`flex items-center gap-3 transition-all ${
                    currentStep === step.number ? 'bg-white/10' : ''
                  }`}
                >
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold transition-all ${
                    currentStep === step.number 
                      ? 'bg-white text-palette-navy' 
                      : currentStep > step.number
                      ? 'bg-white/30 text-white'
                      : 'bg-white/10 text-white/50'
                  }`}>
                    {step.number}
                  </div>
                  <div className="flex-1">
                    <div className={`text-sm font-medium transition-all ${
                      currentStep === step.number 
                        ? 'text-white' 
                        : currentStep > step.number
                        ? 'text-white/80'
                        : 'text-white/50'
                    }`}>
                      {step.title}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Progress Bar */}
          <div className="mt-auto">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm text-white/70">{tOnboarding('steps.progress')}</span>
              <span className="text-sm font-semibold text-white">{currentStep} of {steps.length}</span>
            </div>
            <div className="h-2 bg-white/10 rounded-full overflow-hidden">
              <div 
                className="h-full bg-palette-gold rounded-full transition-all duration-500 ease-out"
                style={{ width: `${(currentStep / steps.length) * 100}%` }}
              ></div>
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Progress Header - Shown only on Mobile */}
      <div className="md:hidden bg-palette-navy text-white px-4 py-4">
        <div className="flex items-center gap-3 mb-3">
          <Image 
            src="/logo.svg" 
            alt="Antwork Logo" 
            width={32} 
            height={32}
            className="object-contain brightness-0 invert"
          />
          <div className="flex-1">
            <h1 className="text-lg font-bold">Welcome! 👋</h1>
            <p className="text-xs text-white/70">
              {tOnboarding('steps.progress')} {currentStep} {tCommon('of')} {steps.length}
            </p>
          </div>
        </div>
        <div className="h-2 bg-white/10 rounded-full overflow-hidden">
          <div 
            className="h-full bg-palette-gold rounded-full transition-all duration-500 ease-out"
            style={{ width: `${(currentStep / steps.length) * 100}%` }}
          ></div>
        </div>
        <div className="mt-3">
          <p className="text-xs text-white/80">{steps[currentStep - 1]?.title}</p>
        </div>
      </div>

      {/* Right Content Area */}
      <div className="flex-1 flex flex-col">
        {/* Main Content */}
        <div className="flex-1 flex items-center justify-center px-4 sm:px-6 md:px-12 pb-12 pt-6 md:pt-12">
          <div className="w-full max-w-4xl">
            <div className="mb-10 text-center">
              <div className={`inline-flex items-center justify-center w-16 h-16 ${config.primaryColorClasses.headerBg} rounded-full mb-4`}>
                {config.headerIcon}
              </div>
              <h1 className="text-4xl font-bold text-palette-navy mb-3">Select {config.name} {config.accountLabelPlural}</h1>
              <p className="text-lg text-palette-navy/70 max-w-2xl mx-auto">
                {platform === 'linkedin' 
                  ? 'Choose your personal profile and/or business pages to connect to your workspace. Already connected accounts will be shown below.'
                  : `Choose which ${config.name} ${config.accountLabelPlural.toLowerCase()} you'd like to connect to your workspace. Already connected ${config.accountLabelPlural.toLowerCase()} will be shown below.`
                }
              </p>
            </div>

        {config.supportsAccountTypes ? (
          <div className="space-y-6">
            {personalAccounts.length > 0 && (
              <div className="bg-white rounded-xl shadow-sm border-2 border-gray-200 p-6">
                <h2 className="text-xl font-semibold mb-6 flex items-center gap-2 text-palette-navy">
                  <User className="w-6 h-6 text-palette-navy/60" />
                  {t('sections.personalAccount')}
                </h2>
                <div className="space-y-3">
                  {personalAccounts.map(renderAccountCard)}
                </div>
              </div>
            )}

            {organizationAccounts.length > 0 && (
              <div className="bg-white rounded-xl shadow-sm border-2 border-gray-200 p-6">
                <h2 className="text-xl font-semibold mb-6 flex items-center gap-2 text-palette-navy">
                  <Building2 className="w-6 h-6 text-palette-navy/60" />
                  {t('sections.businessAccounts', { count: organizationAccounts.length })}
                </h2>
                <div className="space-y-3">
                  {organizationAccounts.map(renderAccountCard)}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="bg-white rounded-xl shadow-sm border-2 border-gray-200 p-6 mb-8">
            <h2 className="text-xl font-semibold mb-6 flex items-center gap-2 text-palette-navy">
              {config.icon}
              {config.name} {config.accountLabelPlural} ({accounts.length})
            </h2>
            <div className="space-y-3">
              {otherAccounts.map(renderAccountCard)}
            </div>
          </div>
        )}

            <div className="flex gap-4 justify-end mt-8">
              <Button
                variant="outline"
                size="lg"
                onClick={() => router.push('/onboarding')}
                disabled={saving}
                className="px-8 shadow-md bg-white hover:bg-gray-50 border-gray-300 text-palette-navy"
              >
                {t('buttons.cancel')}
              </Button>
              <Button
                size="lg"
                onClick={handleSave}
                disabled={saving || selectedAccounts.size === 0}
                className="px-8 shadow-md bg-[#FFC700] hover:bg-[#FFC700]/90 text-[#183b4e]"
              >
                {saving ? t('buttons.connecting') : t('buttons.connect', { count: selectedAccounts.size, accountLabel: config.accountLabel, plural: selectedAccounts.size === 1 ? '' : 's' })}
              </Button>
            </div>
          </div>
        </div>

        {/* Footer Navigation */}
        <div className="border-t border-gray-200 bg-palette-cream px-4 sm:px-6 md:px-12 py-4 md:py-6">
          <div className="max-w-2xl mx-auto flex items-center justify-between gap-3">
            <div>
              <Button
                variant="ghost"
                onClick={() => router.push('/onboarding')}
                className="text-palette-navy hover:bg-gray-100 gap-2 text-sm md:text-base"
                size="sm"
              >
                <ChevronLeft className="w-4 h-4" />
                <span className="hidden sm:inline">{t('buttons.back')}</span>
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function OnboardingSocialAccountSelectPage() {
  const t = useTranslations('onboardingSocials');
  return (
    <Suspense fallback={<BrandedLoading message={t('loading.loadingSelection')} />}>
      <OnboardingSocialAccountSelectContent />
    </Suspense>
  );
}
