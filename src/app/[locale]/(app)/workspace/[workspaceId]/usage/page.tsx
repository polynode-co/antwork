'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/components/auth/auth-context';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  AlertCircle,
  Crown,
  Check,
  Info
} from 'lucide-react';
import { toast } from 'sonner';
import { Skeleton } from '@/components/ui/skeleton';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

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
    monthlyPosts: {
      current: number;
      limit: number | null;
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

  const getUsagePercentage = (current: number, limit: number | null): number => {
    if (limit === null) return 0;
    return Math.min((current / limit) * 100, 100);
  };

  const getUsageColor = (percentage: number): string => {
    if (percentage >= 90) return 'bg-red-500';
    if (percentage >= 75) return 'bg-palette-orange';
    return 'bg-emerald-500';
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

  // Loading state
  if (!mounted || authLoading || isLoading) {
    return (
      <div className="flex-1 overflow-auto bg-[#0A0A0A]">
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
      <div className="flex-1 overflow-auto bg-[#0A0A0A]">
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
    <div className="flex-1 overflow-auto bg-[#0A0A0A]">
      <div className="max-w-7xl mx-auto px-6 py-6 md:px-8 md:py-8">
        {/* Header */}
        <div className="flex items-start justify-between mb-8">
          <div>
            <h1 className="font-jetbrains text-xl font-bold text-[#FAFAFA]">
              {'// '}{t('title').toLowerCase()}
            </h1>
            <p className="font-jetbrains text-xs text-[#6B7280] mt-1">
              {t('subtitle').toLowerCase()}
            </p>
          </div>
          <div className="flex items-center gap-2 px-4 py-2 border border-[#2a2a2a]">
            <Crown className="w-3.5 h-3.5 text-palette-orange" />
            <span className="font-jetbrains text-xs font-semibold text-[#FAFAFA]">
              {getPlanDisplayName(plan)} {t('plan').toLowerCase()}
            </span>
            <span className="font-jetbrains text-[10px] font-semibold text-emerald-500">
              {subscriptionStatus === 'active' ? 'active' : subscriptionStatus}
            </span>
            {isTrialing && trialEnd && (
              <span className="font-jetbrains text-[10px] text-[#4B5563]">
                · {t('trialBanner.daysLeft', { days: Math.ceil((new Date(trialEnd).getTime() - Date.now()) / (1000 * 60 * 60 * 24)) })}
              </span>
            )}
          </div>
        </div>

        {/* Plan Limits Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-8">
          {/* Social Accounts */}
          <div className="bg-[#0F0F0F] border border-[#1a1a1a] p-5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-jetbrains text-[10px] font-semibold text-[#4B5563] tracking-wider uppercase">{t('socialAccounts.title')}</span>
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Info className="w-3 h-3 text-[#4B5563] cursor-help" />
                  </TooltipTrigger>
                  <TooltipContent side="top" className="max-w-xs bg-[#0F0F0F] border border-[#2a2a2a]">
                    <p className="font-jetbrains text-xs text-[#9CA3AF]">
                      {t('tooltips.socialAccountsLimit', { limit: usage.socialAccounts.limit })}
                    </p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </div>
            <div className="flex items-end gap-1.5">
              <span className="font-jetbrains text-2xl font-bold text-[#FAFAFA]">{usage.socialAccounts.current}</span>
              <span className="font-jetbrains text-sm text-[#4B5563] mb-0.5">/ {usage.socialAccounts.limit}</span>
            </div>
            <div className="w-full h-1 bg-[#1a1a1a] rounded-full overflow-hidden">
              <div className={`h-full rounded-full transition-all ${getUsageColor(socialPercentage)}`} style={{ width: `${Math.max(socialPercentage, 2)}%` }} />
            </div>
          </div>

          {/* Posts This Month */}
          <div className="bg-[#0F0F0F] border border-[#1a1a1a] p-5 space-y-2">
            <span className="font-jetbrains text-[10px] font-semibold text-[#4B5563] tracking-wider uppercase block">{t('monthlyPosts.title')}</span>
            {usage.monthlyPosts.limit === null ? (
              <div className="flex items-end gap-1.5">
                <span className="font-jetbrains text-2xl font-bold text-emerald-500">{t('monthlyPosts.unlimited')}</span>
                <Check className="w-4 h-4 text-emerald-500 mb-1" />
              </div>
            ) : (
              <>
                <div className="flex items-end gap-1.5">
                  <span className="font-jetbrains text-2xl font-bold text-[#FAFAFA]">{usage.monthlyPosts.current}</span>
                  <span className="font-jetbrains text-sm text-[#4B5563] mb-0.5">/ {usage.monthlyPosts.limit}</span>
                </div>
                <div className="w-full h-1 bg-[#1a1a1a] rounded-full overflow-hidden">
                  <div className={`h-full rounded-full transition-all ${getUsageColor(getUsagePercentage(usage.monthlyPosts.current, usage.monthlyPosts.limit))}`} style={{ width: `${Math.max(getUsagePercentage(usage.monthlyPosts.current, usage.monthlyPosts.limit), 2)}%` }} />
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
