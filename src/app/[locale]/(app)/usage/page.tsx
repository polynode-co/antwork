'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/components/auth/auth-context';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Button } from '@/components/ui/button';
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
  RefreshCw
} from 'lucide-react';
import { toast } from 'sonner';
import { Skeleton } from '@/components/ui/skeleton';
import { Alert, AlertDescription } from '@/components/ui/alert';

interface UsageData {
  plan: 'starter' | 'growth' | 'business' | 'agency';
  subscriptionStatus: string;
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
    knowledgeBaseSyncs: {
      current: number;
      limit: number;
      perWorkspace: number;
      workspacesCount: number;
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

  // Show loading state until component is mounted and auth is ready
  if (!mounted || authLoading || isLoading) {
    return (
      <div className="flex-1 overflow-auto bg-white">
        <div className="max-w-7xl mx-auto p-6 md:p-8">
          <div className="mb-8">
            <Skeleton className="h-10 w-32 mb-4" />
            <Skeleton className="h-12 w-64 mb-2" />
            <Skeleton className="h-6 w-96" />
          </div>
          <div className="grid gap-6 md:grid-cols-2">
            {[1, 2, 3, 4].map((i) => (
              <Card key={i} className="bg-white border-gray-300">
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
      <div className="flex-1 overflow-auto bg-white">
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

  const { plan, usage, subscriptionStatus } = usageData;

  return (
    <div className="min-h-screen bg-white">
      <div className="max-w-7xl mx-auto px-6 py-6 md:px-8 md:py-8">
        {/* Header */}
        <PageHeader
          title={t('title')}
          subtitle={t('subtitle')}
          icon={TrendingUp}
          action={
              <div className="px-4 py-2 rounded-lg bg-gradient-to-r from-palette-gold/20 to-palette-blue/20 border border-palette-gold/30">
                <div className="flex items-center gap-2">
                  <Crown className="w-5 h-5 text-palette-navy" />
                  <span className="font-semibold text-palette-navy">
                    {getPlanDisplayName(plan)} {t('plan')}
                  </span>
                </div>
                <p className="text-xs text-palette-navy/60 mt-0.5">
                  {t('status')}: {subscriptionStatus}
                </p>
              </div>
          }
          backButton={{
            label: t('back'),
            onClick: () => router.back()
          }}
        />

        {/* Usage Cards */}
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3 mb-6">
          {/* Social Accounts */}
          <Card className="bg-white border-gray-300 shadow-sm">
            <CardHeader className="border-b border-gray-200 bg-gradient-to-r from-palette-cream/30 to-transparent pb-6">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-palette-navy/5">
                  <Users className="w-6 h-6 text-palette-navy" />
                </div>
                <div>
                  <CardTitle className="text-2xl text-palette-navy">{t('socialAccounts.title')}</CardTitle>
                  <CardDescription className="text-base mt-1">
                    {t('socialAccounts.description')}
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-6">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-3xl font-bold text-palette-navy">
                    {usage.socialAccounts.current}
                  </span>
                  <span className="text-lg text-palette-navy/60">
                    / {usage.socialAccounts.limit} {t('socialAccounts.accounts')}
                  </span>
                </div>
                <Progress 
                  value={getUsagePercentage(usage.socialAccounts.current, usage.socialAccounts.limit)} 
                  className="h-3"
                  indicatorClassName={getUsageColor(getUsagePercentage(usage.socialAccounts.current, usage.socialAccounts.limit))}
                />
                {usage.socialAccounts.current >= usage.socialAccounts.limit && (
                  <Alert variant="destructive" className="mt-4">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>
                      {t('socialAccounts.limitReached')}
                    </AlertDescription>
                  </Alert>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Scheduled Posts */}
          <Card className="bg-white border-gray-300 shadow-sm">
            <CardHeader className="border-b border-gray-200 bg-gradient-to-r from-palette-cream/30 to-transparent pb-6">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-palette-navy/5">
                  <Calendar className="w-6 h-6 text-palette-navy" />
                </div>
                <div>
                  <CardTitle className="text-2xl text-palette-navy">{t('scheduledPosts.title')}</CardTitle>
                  <CardDescription className="text-base mt-1">
                    {t('scheduledPosts.description')}
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-6">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-3xl font-bold text-palette-navy">
                    {usage.scheduledPosts.current}
                  </span>
                  <span className="text-lg text-palette-navy/60">
                    / {usage.scheduledPosts.limit === null ? '∞' : usage.scheduledPosts.limit} {t('scheduledPosts.posts')}
                  </span>
                </div>
                {usage.scheduledPosts.limit !== null ? (
                  <>
                    <Progress 
                      value={getUsagePercentage(usage.scheduledPosts.current, usage.scheduledPosts.limit)} 
                      className="h-3"
                      indicatorClassName={getUsageColor(getUsagePercentage(usage.scheduledPosts.current, usage.scheduledPosts.limit))}
                    />
                    {usage.scheduledPosts.current >= usage.scheduledPosts.limit && (
                      <Alert variant="destructive" className="mt-4">
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription>
                          {t('scheduledPosts.limitReached')}
                        </AlertDescription>
                      </Alert>
                    )}
                  </>
                ) : (
                  <div className="bg-green-50 border border-green-200 rounded-lg p-4">
                    <p className="text-sm text-green-800 font-medium">
                      ✓ {t('scheduledPosts.unlimited')}
                    </p>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* AI Credits */}
          <Card className="bg-white border-gray-300 shadow-sm">
            <CardHeader className="border-b border-gray-200 bg-gradient-to-r from-palette-cream/30 to-transparent pb-6">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-palette-navy/5">
                  <Sparkles className="w-6 h-6 text-palette-navy" />
                </div>
                <div>
                  <CardTitle className="text-2xl text-palette-navy">{t('aiCredits.title')}</CardTitle>
                  <CardDescription className="text-base mt-1">
                    {t('aiCredits.description')}
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-6">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-3xl font-bold text-palette-navy">
                    {(usage.aiCredits.limit - usage.aiCredits.current).toLocaleString()}
                  </span>
                  <span className="text-lg text-palette-navy/60">
                    / {usage.aiCredits.limit.toLocaleString()} {t('aiCredits.credits')}
                  </span>
                </div>
                <Progress 
                  value={getUsagePercentage(usage.aiCredits.current, usage.aiCredits.limit)} 
                  className="h-3"
                  indicatorClassName={getUsageColor(getUsagePercentage(usage.aiCredits.current, usage.aiCredits.limit))}
                />
                <div className="space-y-2">
                  <div className="text-sm text-palette-navy/60">
                    {t('aiCredits.used', { count: usage.aiCredits.current.toLocaleString() })}
                  </div>
                  {usage.aiCredits.overage && usage.aiCredits.overage > 0 && (
                    <div className="space-y-1">
                      <div className="text-sm font-medium text-orange-600">
                        {t('aiCredits.overage', { count: usage.aiCredits.overage.toLocaleString() })}
                      </div>
                      {usage.aiCredits.estimatedCharge !== undefined && usage.aiCredits.estimatedCharge > 0 && (
                        <div className="text-sm text-palette-navy/60">
                          {t('aiCredits.estimatedCharge', { amount: usage.aiCredits.estimatedCharge.toFixed(2) })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
                {usage.aiCredits.current >= usage.aiCredits.limit && (
                  <Alert variant="destructive" className="mt-4">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>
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
                  <Alert className="mt-4 border-yellow-200 bg-yellow-50">
                    <AlertCircle className="h-4 w-4 text-yellow-600" />
                    <AlertDescription className="text-yellow-800">
                      {t('aiCredits.runningLow')}
                    </AlertDescription>
                  </Alert>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Workspaces */}
          <Card className="bg-white border-gray-300 shadow-sm">
            <CardHeader className="border-b border-gray-200 bg-gradient-to-r from-palette-cream/30 to-transparent pb-6">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-palette-navy/5">
                  <Briefcase className="w-6 h-6 text-palette-navy" />
                </div>
                <div>
                  <CardTitle className="text-2xl text-palette-navy">{t('workspaces.title')}</CardTitle>
                  <CardDescription className="text-base mt-1">
                    {t('workspaces.description')}
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-6">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-3xl font-bold text-palette-navy">
                    {usage.workspaces.current}
                  </span>
                  <span className="text-lg text-palette-navy/60">
                    / {usage.workspaces.limit} {t('workspaces.workspaces')}
                  </span>
                </div>
                <Progress 
                  value={getUsagePercentage(usage.workspaces.current, usage.workspaces.limit)} 
                  className="h-3"
                  indicatorClassName={getUsageColor(getUsagePercentage(usage.workspaces.current, usage.workspaces.limit))}
                />
                {usage.workspaces.current >= usage.workspaces.limit && (
                  <Alert variant="destructive" className="mt-4">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>
                      {t('workspaces.limitReached')}
                    </AlertDescription>
                  </Alert>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Knowledge Base Syncs */}
          <Card className="bg-white border-gray-300 shadow-sm">
            <CardHeader className="border-b border-gray-200 bg-gradient-to-r from-palette-cream/30 to-transparent pb-6">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-palette-navy/5">
                  <RefreshCw className="w-6 h-6 text-palette-navy" />
                </div>
                <div>
                  <CardTitle className="text-2xl text-palette-navy">{t('knowledgeBaseSyncs.title')}</CardTitle>
                  <CardDescription className="text-base mt-1">
                    {t('knowledgeBaseSyncs.description')}
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-6">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-3xl font-bold text-palette-navy">
                    {usage.knowledgeBaseSyncs.current}
                  </span>
                  <span className="text-lg text-palette-navy/60">
                    / {usage.knowledgeBaseSyncs.limit} {t('knowledgeBaseSyncs.syncs')}
                  </span>
                </div>
                <Progress 
                  value={getUsagePercentage(usage.knowledgeBaseSyncs.current, usage.knowledgeBaseSyncs.limit)} 
                  className="h-3"
                  indicatorClassName={getUsageColor(getUsagePercentage(usage.knowledgeBaseSyncs.current, usage.knowledgeBaseSyncs.limit))}
                />
                <div className="text-sm text-palette-navy/60">
                  {usage.knowledgeBaseSyncs.perWorkspace === 1 
                    ? t('knowledgeBaseSyncs.perWorkspace', { count: usage.knowledgeBaseSyncs.perWorkspace })
                    : t('knowledgeBaseSyncs.perWorkspacePlural', { count: usage.knowledgeBaseSyncs.perWorkspace })
                  }
                  {usage.knowledgeBaseSyncs.workspacesCount > 0 && (
                    <span className="ml-1">
                      {usage.knowledgeBaseSyncs.workspacesCount === 1
                        ? t('knowledgeBaseSyncs.workspacesCount', { count: usage.knowledgeBaseSyncs.workspacesCount })
                        : t('knowledgeBaseSyncs.workspacesCountPlural', { count: usage.knowledgeBaseSyncs.workspacesCount })
                      }
                    </span>
                  )}
                </div>
                {usage.knowledgeBaseSyncs.current >= usage.knowledgeBaseSyncs.limit && (
                  <Alert variant="destructive" className="mt-4">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>
                      {t('knowledgeBaseSyncs.allUsed')}
                    </AlertDescription>
                  </Alert>
                )}
                {usage.knowledgeBaseSyncs.current >= usage.knowledgeBaseSyncs.limit * 0.9 && usage.knowledgeBaseSyncs.current < usage.knowledgeBaseSyncs.limit && (
                  <Alert className="mt-4 border-yellow-200 bg-yellow-50">
                    <AlertCircle className="h-4 w-4 text-yellow-600" />
                    <AlertDescription className="text-yellow-800">
                      {t('knowledgeBaseSyncs.runningLow')}
                    </AlertDescription>
                  </Alert>
                )}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Upgrade CTA */}
        <Card className="bg-gradient-to-r from-palette-gold/10 to-palette-blue/10 border-palette-gold/30 shadow-lg mb-0">
          <CardContent className="pt-6 pb-6">
            <div className="flex flex-col md:flex-row items-center justify-between gap-6">
              <div className="flex items-center gap-4">
                <div className="p-3 rounded-lg bg-palette-gold/20">
                  <Crown className="w-8 h-8 text-palette-navy" />
                </div>
                <div>
                  <h3 className="text-2xl font-bold text-palette-navy mb-1">{t('upgrade.title')}</h3>
                  <p className="text-palette-navy/70">
                    {t('upgrade.description')}
                  </p>
                </div>
              </div>
              <Button
                onClick={() => router.push('/pricing')}
                className="bg-palette-dark hover:bg-palette-dark/90 text-white font-semibold px-8 py-6 text-lg"
              >
                {t('upgrade.viewPlans')}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

