'use client';

import { useEffect, useState, useMemo } from 'react';
import { useAuth } from '@/components/auth/auth-context';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { PageHeader } from '@/components/ui/page-header';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { 
  Users, 
  Calendar, 
  Sparkles, 
  Briefcase,
  TrendingUp,
  AlertCircle,
  Crown,
  Clock,
  Info
} from 'lucide-react';
import { toast } from 'sonner';
import { Skeleton } from '@/components/ui/skeleton';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AICreditUsageTable } from '@/components/usage/ai-credit-usage-table';
import { AICreditUsageRecord } from '@/app/api/user/ai-credit-usage/route';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from '@/components/ui/pagination';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';

interface UsageData {
  plan: 'starter' | 'growth' | 'business' | 'agency';
  effectivePlan?: 'starter' | 'growth' | 'business' | 'agency'; // Plan used for limits (starter during trial)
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
      limit: number | null; // null means unlimited
    };
    aiCredits: {
      current: number;
      limit: number;
      overage?: number;
      estimatedCharge?: number;
    };
    workspaces: {
      current: number;
      limit: number;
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

  // Ensure component is mounted (client-side only)
  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    // Wait for component to mount and auth to finish loading
    if (!mounted || authLoading) return;
    
    if (!user) {
      router.push('/login?returnUrl=/usage');
      return;
    }

    fetchUsageData();
    fetchAICreditUsageHistory();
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
        // Convert createdAt strings to Date objects
        const records = data.records.map((record: Omit<AICreditUsageRecord, 'createdAt'> & { createdAt?: string | Date }) => ({
          ...record,
          createdAt: record.createdAt ? new Date(record.createdAt) : new Date(),
        }));
        setAiCreditUsage(records);
      }
    } catch (error) {
      console.error('Error fetching AI credit usage history:', error);
      // Don't show error toast for usage history - it's not critical
    } finally {
      setIsLoadingUsageHistory(false);
    }
  };

  const getUsagePercentage = (current: number, limit: number | null): number => {
    if (limit === null) return 0; // Unlimited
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
      growth: tPlans('growth'),
      business: tPlans('business'),
      agency: tPlans('agency'),
      free: tPlans('free')
    };
    return planNames[plan] || tPlans('free');
  };

  // Extract unique workspaces and operations from records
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

  // Filter records based on workspace and operation filters
  const filteredAiCreditUsage = useMemo(() => {
    return aiCreditUsage.filter(record => {
      // Workspace filter
      if (workspaceFilter.length > 0) {
        if (!record.workspaceName || !workspaceFilter.includes(record.workspaceName)) {
          return false;
        }
      }

      // Operation filter
      if (operationFilter.length > 0) {
        if (!record.operation || !operationFilter.includes(record.operation)) {
          return false;
        }
      }

      return true;
    });
  }, [aiCreditUsage, workspaceFilter, operationFilter]);

  // Pagination calculations
  const totalPages = Math.ceil(filteredAiCreditUsage.length / rowsPerPage);
  const startIndex = (currentPage - 1) * rowsPerPage;
  const endIndex = startIndex + rowsPerPage;
  const paginatedAiCreditUsage = filteredAiCreditUsage.slice(startIndex, endIndex);

  // Reset to page 1 when filters change or rows per page changes
  useEffect(() => {
    setCurrentPage(1);
  }, [workspaceFilter, operationFilter, rowsPerPage]);

  // Show loading state until component is mounted and auth is ready
  if (!mounted || authLoading || isLoading) {
    return (
      <div className="flex-1 overflow-auto bg-white dark:bg-palette-dark">
        <div className="max-w-7xl mx-auto p-6 md:p-8">
          <div className="mb-8">
            <Skeleton className="h-10 w-32 mb-4" />
            <Skeleton className="h-12 w-64 mb-2" />
            <Skeleton className="h-6 w-96" />
          </div>
          <div className="grid gap-6 md:grid-cols-2">
            {[1, 2, 3, 4].map((i) => (
              <Card key={i} className="bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-gray-700">
                <CardHeader>
                  <Skeleton className="h-6 w-48" />
                </CardHeader>
                <CardContent>
                  <Skeleton className="h-24 w-full" />
                </CardContent>
              </Card>
            ))}
          </div>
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

  const { plan, effectivePlan, usage, subscriptionStatus, trialEnd } = usageData;
  const isTrialing = subscriptionStatus === 'trialing';
  const hasEffectivePlanRestriction = effectivePlan && effectivePlan !== plan && isTrialing;

  return (
    <div className="min-h-screen bg-white dark:bg-palette-dark">
      <div className="max-w-7xl mx-auto px-6 py-6 md:px-8 md:py-8">
        {/* Header */}
        <PageHeader
          title={t('title')}
          subtitle={t('subtitle')}
          icon={TrendingUp}
          action={
              <div className="px-4 py-2 rounded-lg bg-gradient-to-r from-palette-gold/20 to-palette-blue/20 dark:from-palette-orange/20 dark:to-palette-orange/10 border border-palette-gold/30 dark:border-palette-orange/30">
                <div className="flex items-center gap-2">
                  <Crown className="w-5 h-5 text-palette-navy dark:text-palette-orange" />
                  <span className="font-semibold text-palette-navy dark:text-palette-cream">
                    {getPlanDisplayName(plan)} {t('plan')}
                  </span>
                </div>
                <p className="text-xs text-palette-navy/60 dark:text-palette-cream/60 mt-0.5">
                  {t('status')}: {subscriptionStatus}
                </p>
              </div>
          }
          backButton={{
            label: t('back'),
            onClick: () => router.back()
          }}
        />

        {/* Trial Notice */}
        {hasEffectivePlanRestriction && trialEnd && (
          <Alert className="mb-6 border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-900/20">
            <AlertCircle className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <AlertDescription className="text-sm text-blue-800 dark:text-blue-300">
              <strong>Trial Period - {getPlanDisplayName(plan)} Plan with 300 AI Credits:</strong> During your trial, you have access to your <strong>{getPlanDisplayName(plan)} plan limits</strong> shown below, 
              with <strong>300 AI credits</strong>. After your trial ends and payment is confirmed, 
              you&apos;ll get the full AI credit allocation for your {getPlanDisplayName(plan)} plan. You still have {Math.ceil((new Date(trialEnd).getTime() - Date.now()) / (1000 * 60 * 60 * 24))} days left in your trial.
            </AlertDescription>
          </Alert>
        )}

        {/* Usage Cards */}
        <div className="grid gap-4 md:gap-5 lg:gap-6 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 mb-6">
          {/* Social Accounts */}
          <Card className="group bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-gray-700 shadow-sm hover:shadow-md transition-all duration-300 hover:border-palette-navy/30 dark:hover:border-palette-orange/30">
            <CardHeader className="border-b border-gray-200 dark:border-gray-700 bg-gradient-to-br from-palette-cream/40 dark:from-palette-orange/15 via-palette-cream/20 dark:via-palette-orange/10 to-transparent pb-5">
              <div className="flex flex-col gap-3">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-gradient-to-br from-palette-navy/10 to-palette-navy/5 dark:from-palette-orange/20 dark:to-palette-orange/10 shadow-sm group-hover:scale-110 transition-transform duration-300">
                    <Users className="w-5 h-5 text-palette-navy dark:text-palette-orange" />
                  </div>
                  <div className="flex items-center gap-2">
                    <CardTitle className="text-xl font-bold text-palette-navy dark:text-palette-cream leading-tight">{t('socialAccounts.title')}</CardTitle>
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Info className="h-4 w-4 text-gray-400 dark:text-palette-cream/50 cursor-help" />
                        </TooltipTrigger>
                        <TooltipContent side="top" className="max-w-xs bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
                          <p className="text-sm text-gray-700 dark:text-palette-cream">
                            {t('tooltips.socialAccountsLimit', { limit: usage.socialAccounts.limit })}
                          </p>
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  </div>
                </div>
                <CardDescription className="text-sm leading-relaxed dark:text-palette-cream/70 line-clamp-2">
                  {t('socialAccounts.description')}
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="pt-5">
              <div className="space-y-4">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-4xl font-bold text-palette-navy dark:text-palette-cream tracking-tight">
                    {usage.socialAccounts.current}
                  </span>
                  <span className="text-sm text-palette-navy/60 dark:text-palette-cream/60 font-medium">
                    / {usage.socialAccounts.limit} {t('socialAccounts.accounts')}
                  </span>
                </div>
                <Progress 
                  value={getUsagePercentage(usage.socialAccounts.current, usage.socialAccounts.limit)} 
                  className="h-2.5 rounded-full"
                  indicatorClassName={`${getUsageColor(getUsagePercentage(usage.socialAccounts.current, usage.socialAccounts.limit))} rounded-full transition-all duration-500`}
                />
                {usage.socialAccounts.current >= usage.socialAccounts.limit && (
                  <Alert variant="destructive" className="mt-3 py-2">
                    <AlertCircle className="h-3.5 w-3.5" />
                    <AlertDescription className="text-xs">
                      {t('socialAccounts.limitReached')}
                    </AlertDescription>
                  </Alert>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Scheduled Posts */}
          <Card className="group bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-gray-700 shadow-sm hover:shadow-md transition-all duration-300 hover:border-palette-navy/30 dark:hover:border-palette-orange/30">
            <CardHeader className="border-b border-gray-200 dark:border-gray-700 bg-gradient-to-br from-palette-cream/40 dark:from-palette-orange/15 via-palette-cream/20 dark:via-palette-orange/10 to-transparent pb-5">
              <div className="flex flex-col gap-3">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-gradient-to-br from-palette-navy/10 to-palette-navy/5 dark:from-palette-orange/20 dark:to-palette-orange/10 shadow-sm group-hover:scale-110 transition-transform duration-300">
                    <Calendar className="w-5 h-5 text-palette-navy dark:text-palette-orange" />
                  </div>
                  <div className="flex items-center gap-2">
                    <CardTitle className="text-xl font-bold text-palette-navy dark:text-palette-cream leading-tight">{t('scheduledPosts.title')}</CardTitle>
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Info className="h-4 w-4 text-gray-400 dark:text-palette-cream/50 cursor-help" />
                        </TooltipTrigger>
                        <TooltipContent side="top" className="max-w-xs bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
                          <p className="text-sm text-gray-700 dark:text-palette-cream">
                            {usage.scheduledPosts.limit === null ? t('tooltips.scheduledPostsUnlimited') : t('tooltips.scheduledPostsLimit', { limit: usage.scheduledPosts.limit })}
                          </p>
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  </div>
                </div>
                <CardDescription className="text-sm leading-relaxed dark:text-palette-cream/70 line-clamp-2">
                  {t('scheduledPosts.description')}
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="pt-5">
              <div className="space-y-4">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-4xl font-bold text-palette-navy dark:text-palette-cream tracking-tight">
                    {usage.scheduledPosts.current}
                  </span>
                  <span className="text-sm text-palette-navy/60 dark:text-palette-cream/60 font-medium">
                    / {usage.scheduledPosts.limit === null ? '∞' : usage.scheduledPosts.limit} {t('scheduledPosts.posts')}
                  </span>
                </div>
                {usage.scheduledPosts.limit !== null ? (
                  <>
                    <Progress 
                      value={getUsagePercentage(usage.scheduledPosts.current, usage.scheduledPosts.limit)} 
                      className="h-2.5 rounded-full"
                      indicatorClassName={`${getUsageColor(getUsagePercentage(usage.scheduledPosts.current, usage.scheduledPosts.limit))} rounded-full transition-all duration-500`}
                    />
                    {usage.scheduledPosts.current >= usage.scheduledPosts.limit && (
                      <Alert variant="destructive" className="mt-3 py-2">
                        <AlertCircle className="h-3.5 w-3.5" />
                        <AlertDescription className="text-xs">
                          {t('scheduledPosts.limitReached')}
                        </AlertDescription>
                      </Alert>
                    )}
                  </>
                ) : (
                  <div className="bg-gradient-to-r from-green-50 to-emerald-50 dark:from-green-900/20 dark:to-emerald-900/20 border border-green-200 dark:border-green-700 rounded-lg p-3.5">
                    <p className="text-xs text-green-800 dark:text-green-400 font-semibold flex items-center gap-1.5">
                      <span className="text-base">✓</span> {t('scheduledPosts.unlimited')}
                    </p>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* AI Credits */}
          <Card className="group bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-gray-700 shadow-sm hover:shadow-md transition-all duration-300 hover:border-palette-navy/30 dark:hover:border-palette-orange/30">
            <CardHeader className="border-b border-gray-200 dark:border-gray-700 bg-gradient-to-br from-palette-cream/40 dark:from-palette-orange/15 via-palette-cream/20 dark:via-palette-orange/10 to-transparent pb-5">
              <div className="flex flex-col gap-3">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-gradient-to-br from-palette-navy/10 to-palette-navy/5 dark:from-palette-orange/20 dark:to-palette-orange/10 shadow-sm group-hover:scale-110 transition-transform duration-300">
                    <Sparkles className="w-5 h-5 text-palette-navy dark:text-palette-orange" />
                  </div>
                  <div className="flex items-center gap-2">
                    <CardTitle className="text-xl font-bold text-palette-navy dark:text-palette-cream leading-tight">{t('aiCredits.title')}</CardTitle>
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Info className="h-4 w-4 text-gray-400 dark:text-palette-cream/50 cursor-help" />
                        </TooltipTrigger>
                        <TooltipContent side="top" className="max-w-xs bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
                          <p className="text-sm text-gray-700 dark:text-palette-cream">
                            {usage.aiCredits.overage && usage.aiCredits.overage > 0 ? 
                              t('tooltips.aiCreditsOverage') :
                              usageData.billingCycleResetDate ? 
                                t('tooltips.aiCredits', { date: new Date(usageData.billingCycleResetDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) }) :
                                t('tooltips.aiCredits', { date: 'your billing cycle date' })}
                          </p>
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  </div>
                </div>
                <CardDescription className="text-sm leading-relaxed dark:text-palette-cream/70 line-clamp-2">
                  {t('aiCredits.description')}
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="pt-5">
              <div className="space-y-4">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-4xl font-bold text-palette-navy dark:text-palette-cream tracking-tight">
                    {(usage.aiCredits.limit - usage.aiCredits.current).toLocaleString()}
                  </span>
                  <span className="text-sm text-palette-navy/60 dark:text-palette-cream/60 font-medium">
                    / {usage.aiCredits.limit.toLocaleString()} {t('aiCredits.credits')}
                  </span>
                </div>
                <Progress 
                  value={getUsagePercentage(usage.aiCredits.current, usage.aiCredits.limit)} 
                  className="h-2.5 rounded-full"
                  indicatorClassName={`${getUsageColor(getUsagePercentage(usage.aiCredits.current, usage.aiCredits.limit))} rounded-full transition-all duration-500`}
                />
                <div className="space-y-1.5">
                  <div className="text-xs text-palette-navy/60 dark:text-palette-cream/60 font-medium">
                    {t('aiCredits.used', { count: usage.aiCredits.current.toLocaleString() })}
                  </div>
                  {usageData.billingCycleResetDate && (
                    <div className="text-xs text-palette-navy/60 dark:text-palette-cream/60 flex items-center gap-1.5">
                      <Clock className="w-3 h-3" />
                      {t('aiCredits.resetsOn', { 
                        date: new Date(usageData.billingCycleResetDate).toLocaleDateString(undefined, { 
                          month: 'short', 
                          day: 'numeric', 
                          year: 'numeric' 
                        })
                      })}
                    </div>
                  )}
                  {usage.aiCredits.overage && usage.aiCredits.overage > 0 && (
                    <div className="space-y-1">
                      <div className="text-xs font-semibold text-orange-600 dark:text-orange-400">
                        {t('aiCredits.overage', { count: usage.aiCredits.overage.toLocaleString() })}
                      </div>
                      {usage.aiCredits.estimatedCharge !== undefined && usage.aiCredits.estimatedCharge > 0 && (
                        <div className="text-xs text-palette-navy/60 dark:text-palette-cream/60">
                          {t('aiCredits.estimatedCharge', { amount: usage.aiCredits.estimatedCharge.toFixed(2) })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
                {usage.aiCredits.current >= usage.aiCredits.limit && (
                  <Alert variant="destructive" className="mt-3 py-2">
                    <AlertCircle className="h-3.5 w-3.5" />
                    <AlertDescription className="text-xs">
                      {usage.aiCredits.overage && usage.aiCredits.overage > 0 ? (
                        <>
                          {usage.aiCredits.estimatedCharge !== undefined && usage.aiCredits.estimatedCharge > 0 ? (
                            t('aiCredits.exceededWithCharge', { amount: usage.aiCredits.estimatedCharge.toFixed(2) })
                          ) : (
                            t('aiCredits.exceeded')
                          )}
                        </>
                      ) : (
                        t('aiCredits.allUsed')
                      )}
                    </AlertDescription>
                  </Alert>
                )}
                {usage.aiCredits.current >= usage.aiCredits.limit * 0.9 && usage.aiCredits.current < usage.aiCredits.limit && (
                  <Alert className="mt-3 py-2 border-yellow-200 dark:border-orange-700 bg-yellow-50 dark:bg-orange-900/20">
                    <AlertCircle className="h-3.5 w-3.5 text-yellow-600 dark:text-orange-400" />
                    <AlertDescription className="text-xs text-yellow-800 dark:text-orange-400">
                      {t('aiCredits.runningLow')}
                    </AlertDescription>
                  </Alert>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Workspaces */}
          <Card className="group bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-gray-700 shadow-sm hover:shadow-md transition-all duration-300 hover:border-palette-navy/30 dark:hover:border-palette-orange/30">
            <CardHeader className="border-b border-gray-200 dark:border-gray-700 bg-gradient-to-br from-palette-cream/40 dark:from-palette-orange/15 via-palette-cream/20 dark:via-palette-orange/10 to-transparent pb-5">
              <div className="flex flex-col gap-3">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-gradient-to-br from-palette-navy/10 to-palette-navy/5 dark:from-palette-orange/20 dark:to-palette-orange/10 shadow-sm group-hover:scale-110 transition-transform duration-300">
                    <Briefcase className="w-5 h-5 text-palette-navy dark:text-palette-orange" />
                  </div>
                  <CardTitle className="text-xl font-bold text-palette-navy dark:text-palette-cream leading-tight">{t('workspaces.title')}</CardTitle>
                </div>
                <CardDescription className="text-sm leading-relaxed dark:text-palette-cream/70 line-clamp-2">
                  {t('workspaces.description')}
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="pt-5">
              <div className="space-y-4">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-4xl font-bold text-palette-navy dark:text-palette-cream tracking-tight">
                    {usage.workspaces.current}
                  </span>
                  <span className="text-sm text-palette-navy/60 dark:text-palette-cream/60 font-medium">
                    / {usage.workspaces.limit} {t('workspaces.workspaces')}
                  </span>
                </div>
                <Progress 
                  value={getUsagePercentage(usage.workspaces.current, usage.workspaces.limit)} 
                  className="h-2.5 rounded-full"
                  indicatorClassName={`${getUsageColor(getUsagePercentage(usage.workspaces.current, usage.workspaces.limit))} rounded-full transition-all duration-500`}
                />
                {usage.workspaces.current >= usage.workspaces.limit && (
                  <Alert variant="destructive" className="mt-3 py-2">
                    <AlertCircle className="h-3.5 w-3.5" />
                    <AlertDescription className="text-xs">
                      {t('workspaces.limitReached')}
                    </AlertDescription>
                  </Alert>
                )}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* AI Credit Usage History */}
        <div className="mt-6">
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
          />

          {/* Pagination */}
          {!isLoadingUsageHistory && filteredAiCreditUsage.length > 0 && (
            <div className="mt-6 flex items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="text-sm text-palette-dark/70 dark:text-palette-cream/70 font-medium whitespace-nowrap">
                  {t('pagination.showing', {
                    start: startIndex + 1,
                    end: Math.min(endIndex, filteredAiCreditUsage.length),
                    total: filteredAiCreditUsage.length,
                    record: filteredAiCreditUsage.length === 1 ? t('pagination.record') : t('pagination.records')
                  })}
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-sm text-palette-dark/70 dark:text-palette-cream/70 whitespace-nowrap">{t('pagination.rowsPerPage')}</span>
                  <Select value={rowsPerPage.toString()} onValueChange={(value) => setRowsPerPage(Number(value))}>
                    <SelectTrigger className="w-20 h-8 text-sm border-gray-200 dark:border-palette-cream/20 hover:border-gray-300 dark:hover:border-palette-cream/30 transition-colors bg-white dark:bg-palette-dark-lighter text-palette-dark dark:text-palette-cream">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="25">25</SelectItem>
                      <SelectItem value="50">50</SelectItem>
                      <SelectItem value="100">100</SelectItem>
                      <SelectItem value="200">200</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {totalPages > 1 && (
                <div className="flex items-center">
                  <Pagination>
                    <PaginationContent>
                      <PaginationItem>
                        <PaginationPrevious
                          href="#"
                          onClick={(e) => {
                            e.preventDefault();
                            if (currentPage > 1) setCurrentPage(currentPage - 1);
                          }}
                          className={cn(
                            currentPage === 1 ? 'pointer-events-none opacity-50' : 'cursor-pointer',
                            "text-palette-dark dark:text-palette-cream hover:bg-gray-100 dark:hover:bg-accent"
                          )}
                        />
                      </PaginationItem>
                      
                      {(() => {
                        const pages: (number | 'ellipsis')[] = [];
                        
                        // Always show first page
                        pages.push(1);
                        
                        // Add ellipsis if there's a gap after page 1
                        if (currentPage > 3) {
                          pages.push('ellipsis');
                        }
                        
                        // Add pages around current page
                        for (let i = Math.max(2, currentPage - 1); i <= Math.min(totalPages - 1, currentPage + 1); i++) {
                          if (i !== 1 && i !== totalPages) {
                            pages.push(i);
                          }
                        }
                        
                        // Add ellipsis if there's a gap before last page
                        if (currentPage < totalPages - 2) {
                          pages.push('ellipsis');
                        }
                        
                        // Always show last page (if more than 1 page)
                        if (totalPages > 1) {
                          pages.push(totalPages);
                        }
                        
                        // Remove duplicates
                        const uniquePages: (number | 'ellipsis')[] = [];
                        let lastWasEllipsis = false;
                        pages.forEach((page) => {
                          if (page === 'ellipsis') {
                            if (!lastWasEllipsis) {
                              uniquePages.push('ellipsis');
                              lastWasEllipsis = true;
                            }
                          } else {
                            if (!uniquePages.includes(page)) {
                              uniquePages.push(page);
                              lastWasEllipsis = false;
                            }
                          }
                        });
                        
                        return uniquePages.map((page, idx) => {
                          if (page === 'ellipsis') {
                            return (
                              <PaginationItem key={`ellipsis-${idx}`}>
                                <PaginationEllipsis className="text-palette-dark/70 dark:text-palette-cream/70" />
                              </PaginationItem>
                            );
                          }
                          return (
                            <PaginationItem key={page}>
                              <PaginationLink
                                href="#"
                                onClick={(e) => {
                                  e.preventDefault();
                                  setCurrentPage(page);
                                }}
                                isActive={currentPage === page}
                                className={cn(
                                  "cursor-pointer",
                                  currentPage === page 
                                    ? "bg-palette-orange text-white dark:text-palette-cream border-0 shadow-sm hover:bg-palette-orange/90 dark:bg-palette-orange dark:hover:bg-palette-orange/90 font-semibold" 
                                    : "hover:bg-gray-100 dark:hover:bg-palette-dark-lighter text-palette-dark/70 dark:text-palette-cream/70"
                                )}
                              >
                                {page}
                              </PaginationLink>
                            </PaginationItem>
                          );
                        });
                      })()}
                      
                      <PaginationItem>
                        <PaginationNext
                          href="#"
                          onClick={(e) => {
                            e.preventDefault();
                            if (currentPage < totalPages) setCurrentPage(currentPage + 1);
                          }}
                          className={cn(
                            currentPage === totalPages ? 'pointer-events-none opacity-50' : 'cursor-pointer',
                            "text-palette-dark dark:text-palette-cream hover:bg-gray-100 dark:hover:bg-accent"
                          )}
                        />
                      </PaginationItem>
                    </PaginationContent>
                  </Pagination>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

