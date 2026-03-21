'use client';

import { useEffect, useState, useMemo } from 'react';
import { useAuth } from '@/components/auth/auth-context';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  Users,
  Calendar,
  AlertCircle,
  Crown,
  Check,
  Info
} from 'lucide-react';
import { toast } from 'sonner';
import { Skeleton } from '@/components/ui/skeleton';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AICreditUsageTable } from '@/components/usage/ai-credit-usage-table';
import { AICreditUsageRecord } from '@/app/api/user/ai-credit-usage/route';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';

interface UsageData {
  plan: 'starter' | 'pro' | 'business';
  effectivePlan?: 'starter' | 'pro' | 'business';
  subscriptionStatus: string;
  billingCycleResetDate?: string | null;
  trialEnd?: string | null;
  usage: {
    socialAccounts: {
      current: number;
      limit: number;
    };
    scheduledPosts: {
      current: number;
      limit: number | null;
    };
    aiCredits: {
      current: number;
      limit: number;
      overage?: number;
      estimatedCharge?: number;
    };
  };
}

export default function UsagePage() {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const t = useTranslations('usage');
  const tPlans = useTranslations('usage.plans');
  const [usageData, setUsageData] = useState<UsageData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [mounted, setMounted] = useState(false);
  const [aiCreditUsage, setAiCreditUsage] = useState<AICreditUsageRecord[]>([]);
  const [isLoadingUsageHistory, setIsLoadingUsageHistory] = useState(false);
  const [workspaceFilter, setWorkspaceFilter] = useState<string[]>([]);
  const [operationFilter, setOperationFilter] = useState<string[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(25);
  const [payAsYouGoEnabled, setPayAsYouGoEnabled] = useState(false);
  const [isTogglingPayAsYouGo, setIsTogglingPayAsYouGo] = useState(false);
  const [isEndingTrial, setIsEndingTrial] = useState(false);
  const tAiCredits = useTranslations('common.aiCredits');

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted || authLoading) return;

    if (!user) {
      router.push('/login?returnUrl=/usage');
      return;
    }

    fetchUsageData();
    fetchAICreditUsageHistory();
    fetchPayAsYouGoStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, router, authLoading, mounted]);

  const fetchUsageData = async () => {
    if (!user) return;

    setIsLoading(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/user/usage', {
        headers: {
          'Authorization': `Bearer ${token}`,
        },
      });
      if (!response.ok) {
        throw new Error('Failed to fetch usage data');
      }
      const data = await response.json();
      setUsageData(data);
    } catch (error) {
      console.error('Error fetching usage data:', error);
      toast.error(t('failedToLoad'));
    } finally {
      setIsLoading(false);
    }
  };

  const fetchAICreditUsageHistory = async () => {
    if (!user) return;

    setIsLoadingUsageHistory(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/user/ai-credit-usage?limit=50', {
        headers: {
          'Authorization': `Bearer ${token}`,
        },
      });
      if (!response.ok) {
        throw new Error('Failed to fetch AI credit usage history');
      }
      const data = await response.json();
      if (data.success && data.records) {
        const records = data.records.map((record: Omit<AICreditUsageRecord, 'createdAt'> & { createdAt?: string | Date }) => ({
          ...record,
          createdAt: record.createdAt ? new Date(record.createdAt) : new Date(),
        }));
        setAiCreditUsage(records);
      }
    } catch (error) {
      console.error('Error fetching AI credit usage history:', error);
    } finally {
      setIsLoadingUsageHistory(false);
    }
  };

  const fetchPayAsYouGoStatus = async () => {
    if (!user) return;

    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/user/pay-as-you-go', {
        headers: {
          'Authorization': `Bearer ${token}`,
        },
      });
      if (response.ok) {
        const data = await response.json();
        setPayAsYouGoEnabled(data.payAsYouGoEnabled || false);
      }
    } catch (error) {
      console.error('Error fetching pay-as-you-go status:', error);
    }
  };

  const handlePayAsYouGoChange = async (enabled: boolean) => {
    if (!user) return;

    setIsTogglingPayAsYouGo(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/user/pay-as-you-go', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({ enabled }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to update pay-as-you-go');
      }

      setPayAsYouGoEnabled(enabled);
      toast.success(data.message);
    } catch (error) {
      console.error('Error updating pay-as-you-go:', error);
      toast.error(error instanceof Error ? error.message : 'Failed to update pay-as-you-go');
    } finally {
      setIsTogglingPayAsYouGo(false);
    }
  };

  const handleEndTrialEarly = async () => {
    if (!user) return;

    setIsEndingTrial(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/stripe/end-trial', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
      });

      const data = await response.json();

      if (!response.ok) {
        if (data.errorCode === 'NOT_ON_TRIAL') {
          toast.error(tAiCredits('notOnTrial'));
          return;
        }
        if (data.errorCode === 'NO_SUBSCRIPTION') {
          toast.error(tAiCredits('noSubscription'));
          return;
        }
        throw new Error(data.error || 'Failed to activate subscription');
      }

      toast.success(tAiCredits('subscriptionActivated'), {
        description: tAiCredits('subscriptionActivatedDescription'),
      });

      setTimeout(() => {
        window.location.reload();
      }, 1500);
    } catch (error) {
      console.error('Error ending trial:', error);
      toast.error(tAiCredits('activateSubscriptionError'));
    } finally {
      setIsEndingTrial(false);
    }
  };

  const getUsagePercentage = (current: number, limit: number | null): number => {
    if (limit === null) return 0;
    return Math.min((current / limit) * 100, 100);
  };

  const getUsageColor = (percentage: number): string => {
    if (percentage >= 90) return 'bg-red-500';
    if (percentage >= 75) return 'bg-yellow-500';
    return 'bg-green-500';
  };

  const getPlanDisplayName = (plan: string): string => {
    const planNames: Record<string, string> = {
      starter: tPlans('starter'),
      pro: tPlans('pro'),
      business: tPlans('business'),
      free: tPlans('free')
    };
    return planNames[plan] || tPlans('free');
  };

  const availableWorkspaces = useMemo(() => {
    const workspaces = new Set<string>();
    aiCreditUsage.forEach(record => {
      if (record.workspaceName) {
        workspaces.add(record.workspaceName);
      }
    });
    return Array.from(workspaces).sort();
  }, [aiCreditUsage]);

  const availableOperations = useMemo(() => {
    const operations = new Set<string>();
    aiCreditUsage.forEach(record => {
      if (record.operation) {
        operations.add(record.operation);
      }
    });
    return Array.from(operations).sort();
  }, [aiCreditUsage]);

  const filteredAiCreditUsage = useMemo(() => {
    return aiCreditUsage.filter(record => {
      if (workspaceFilter.length > 0) {
        if (!record.workspaceName || !workspaceFilter.includes(record.workspaceName)) {
          return false;
        }
      }
      if (operationFilter.length > 0) {
        if (!record.operation || !operationFilter.includes(record.operation)) {
          return false;
        }
      }
      return true;
    });
  }, [aiCreditUsage, workspaceFilter, operationFilter]);

  const totalPages = Math.ceil(filteredAiCreditUsage.length / rowsPerPage);
  const startIndex = (currentPage - 1) * rowsPerPage;
  const endIndex = startIndex + rowsPerPage;
  const paginatedAiCreditUsage = filteredAiCreditUsage.slice(startIndex, endIndex);

  useEffect(() => {
    setCurrentPage(1);
  }, [workspaceFilter, operationFilter, rowsPerPage]);

  // Loading state
  if (!mounted || authLoading || isLoading) {
    return (
      <div className="flex-1 overflow-auto bg-white dark:bg-palette-dark">
        <div className="max-w-7xl mx-auto p-6 md:p-8">
          <Skeleton className="h-8 w-48 mb-2" />
          <Skeleton className="h-5 w-80 mb-8" />
          <Skeleton className="h-14 w-full mb-8" />
          <Skeleton className="h-96 w-full" />
        </div>
      </div>
    );
  }

  if (!usageData) {
    return (
      <div className="flex-1 overflow-auto bg-white dark:bg-palette-dark">
        <div className="max-w-7xl mx-auto p-6 md:p-8">
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>
              {t('failedToLoad')}
            </AlertDescription>
          </Alert>
        </div>
      </div>
    );
  }

  const { plan, usage, subscriptionStatus, trialEnd } = usageData;
  const isTrialing = subscriptionStatus === 'trialing';
  const socialPercentage = getUsagePercentage(usage.socialAccounts.current, usage.socialAccounts.limit);

  return (
    <div className="flex-1 overflow-auto bg-white dark:bg-palette-dark">
      <div className="max-w-7xl mx-auto px-6 py-6 md:px-8 md:py-8">
        {/* Header */}
        <div className="flex items-start justify-between mb-8">
          <div>
            <h1 className="text-2xl font-semibold text-gray-900 dark:text-palette-cream tracking-tight">
              {t('title')}
            </h1>
            <p className="text-sm text-gray-500 dark:text-palette-cream/60 mt-1">
              {t('subtitle')}
            </p>
          </div>
          <div className="flex items-center gap-2 px-4 py-2 bg-gray-900 dark:bg-palette-dark rounded-md border border-gray-900 dark:border-palette-cream/20">
            <Crown className="w-4 h-4 text-white dark:text-palette-orange" />
            <span className="text-sm font-medium text-white dark:text-palette-cream">
              {getPlanDisplayName(plan)} {t('plan')}
            </span>
            <span className="text-xs text-gray-400 dark:text-palette-cream/50">
              {subscriptionStatus === 'active' ? 'Active' : subscriptionStatus}
            </span>
          </div>
        </div>

        {/* Trial Notice */}
        {isTrialing && trialEnd && (
          <Alert className="mb-6 border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-900/20">
            <AlertCircle className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <AlertDescription className="text-sm text-blue-800 dark:text-blue-300">
              <strong>{t('trialBanner.title', { plan: getPlanDisplayName(plan) })}</strong>{' '}
              {t('trialBanner.description', { plan: getPlanDisplayName(plan) })} {t('trialBanner.daysLeft', { days: Math.ceil((new Date(trialEnd).getTime() - Date.now()) / (1000 * 60 * 60 * 24)) })}
            </AlertDescription>
          </Alert>
        )}

        {/* Plan Limits Bar */}
        <div className="flex items-center border border-gray-200 dark:border-palette-cream/10 rounded-md divide-x divide-gray-200 dark:divide-palette-cream/10 mb-8">
          {/* Social Accounts */}
          <div className="flex items-center gap-3 flex-1 px-5 py-3.5">
            <Users className="w-4.5 h-4.5 text-gray-400 dark:text-palette-cream/50 flex-shrink-0" />
            <span className="text-sm text-gray-500 dark:text-palette-cream/60">{t('socialAccounts.title')}</span>
            <span className="text-sm font-semibold text-gray-900 dark:text-palette-cream">
              {usage.socialAccounts.current} / {usage.socialAccounts.limit}
            </span>
            <div className="w-16 h-1 bg-gray-100 dark:bg-palette-cream/10 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${getUsageColor(socialPercentage)}`}
                style={{ width: `${Math.max(socialPercentage, 2)}%` }}
              />
            </div>
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Info className="w-3.5 h-3.5 text-gray-300 dark:text-palette-cream/30 cursor-help flex-shrink-0" />
                </TooltipTrigger>
                <TooltipContent side="top" className="max-w-xs bg-white dark:bg-palette-dark border border-gray-200 dark:border-palette-cream/10">
                  <p className="text-sm text-gray-700 dark:text-palette-cream">
                    {t('tooltips.socialAccountsLimit', { limit: usage.socialAccounts.limit })}
                  </p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>

          {/* Scheduled Posts */}
          <div className="flex items-center gap-3 flex-1 px-5 py-3.5">
            <Calendar className="w-4.5 h-4.5 text-gray-400 dark:text-palette-cream/50 flex-shrink-0" />
            <span className="text-sm text-gray-500 dark:text-palette-cream/60">{t('scheduledPosts.title')}</span>
            {usage.scheduledPosts.limit === null ? (
              <>
                <span className="text-sm font-semibold text-green-600 dark:text-green-400">
                  {t('scheduledPosts.unlimited')}
                </span>
                <Check className="w-4 h-4 text-green-600 dark:text-green-400" />
              </>
            ) : (
              <>
                <span className="text-sm font-semibold text-gray-900 dark:text-palette-cream">
                  {usage.scheduledPosts.current} / {usage.scheduledPosts.limit}
                </span>
                <div className="w-16 h-1 bg-gray-100 dark:bg-palette-cream/10 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${getUsageColor(getUsagePercentage(usage.scheduledPosts.current, usage.scheduledPosts.limit))}`}
                    style={{ width: `${Math.max(getUsagePercentage(usage.scheduledPosts.current, usage.scheduledPosts.limit), 2)}%` }}
                  />
                </div>
              </>
            )}
          </div>
        </div>

        {/* AI Credit Usage Section */}
        <div>
          <AICreditUsageTable
            records={paginatedAiCreditUsage}
            isLoading={isLoadingUsageHistory}
            title={t('aiCreditHistory.title') || 'AI Credit Usage History'}
            description={t('aiCreditHistory.description') || 'Recent operations that consumed AI credits'}
            workspaceFilter={workspaceFilter}
            operationFilter={operationFilter}
            onWorkspaceFilterChange={setWorkspaceFilter}
            onOperationFilterChange={setOperationFilter}
            availableWorkspaces={availableWorkspaces}
            availableOperations={availableOperations}
            aiCredits={usage.aiCredits}
            billingCycleResetDate={usageData.billingCycleResetDate}
            payAsYouGoEnabled={payAsYouGoEnabled}
            isTrialing={isTrialing}
            isTogglingPayAsYouGo={isTogglingPayAsYouGo}
            onPayAsYouGoChange={handlePayAsYouGoChange}
            isEndingTrial={isEndingTrial}
            onEndTrialEarly={handleEndTrialEarly}
            footer={!isLoadingUsageHistory && filteredAiCreditUsage.length > 0 ? (
              <div className="flex items-center justify-between border-t border-gray-200 dark:border-palette-cream/10 px-6 py-3.5">
                <span className="text-[13px] text-gray-500 dark:text-palette-cream/60">
                  {t('pagination.showing', {
                    start: startIndex + 1,
                    end: Math.min(endIndex, filteredAiCreditUsage.length),
                    total: filteredAiCreditUsage.length,
                    record: filteredAiCreditUsage.length === 1 ? t('pagination.record') : t('pagination.records')
                  })}
                </span>
                <div className="flex items-center gap-2">
                  <span className="text-[13px] text-gray-500 dark:text-palette-cream/60">{t('pagination.rowsPerPage')}</span>
                  <Select value={rowsPerPage.toString()} onValueChange={(value) => setRowsPerPage(Number(value))}>
                    <SelectTrigger className="w-16 h-7 text-[13px] border-gray-200 dark:border-palette-cream/20 bg-transparent text-gray-900 dark:text-palette-cream rounded-sm gap-1 px-2.5">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="25">25</SelectItem>
                      <SelectItem value="50">50</SelectItem>
                      <SelectItem value="100">100</SelectItem>
                      <SelectItem value="200">200</SelectItem>
                    </SelectContent>
                  </Select>
                  {totalPages > 1 && (
                    <div className="flex items-center ml-2 gap-1">
                      <button
                        onClick={() => { if (currentPage > 1) setCurrentPage(currentPage - 1); }}
                        disabled={currentPage === 1}
                        className={cn(
                          "p-1 rounded-sm transition-colors",
                          currentPage === 1
                            ? "text-gray-300 dark:text-palette-cream/20 cursor-not-allowed"
                            : "text-gray-500 dark:text-palette-cream/60 hover:bg-gray-100 dark:hover:bg-palette-dark-lighter cursor-pointer"
                        )}
                      >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
                      </button>
                      <span className="text-[13px] text-gray-500 dark:text-palette-cream/60 min-w-[3ch] text-center">
                        {currentPage}/{totalPages}
                      </span>
                      <button
                        onClick={() => { if (currentPage < totalPages) setCurrentPage(currentPage + 1); }}
                        disabled={currentPage === totalPages}
                        className={cn(
                          "p-1 rounded-sm transition-colors",
                          currentPage === totalPages
                            ? "text-gray-300 dark:text-palette-cream/20 cursor-not-allowed"
                            : "text-gray-500 dark:text-palette-cream/60 hover:bg-gray-100 dark:hover:bg-palette-dark-lighter cursor-pointer"
                        )}
                      >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ) : undefined}
          />
        </div>
      </div>
    </div>
  );
}
