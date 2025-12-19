'use client';

import React from 'react';
import { useSubscription } from '@/hooks/use-subscription';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Lock, Star, Zap } from 'lucide-react';
import { useTranslations } from 'next-intl';

interface SubscriptionGateProps {
  children: React.ReactNode;
  feature: 'maxWorkspaces' | 'hasAdvancedAnalytics' | 'hasPrioritySupport' | 'hasWhiteLabelReports' | 'hasCustomIntegrations';
  fallback?: React.ReactNode;
  showUpgradePrompt?: boolean;
  className?: string;
}

export function SubscriptionGate({ 
  children, 
  feature, 
  fallback, 
  showUpgradePrompt = true,
  className 
}: SubscriptionGateProps) {
  const { hasAccess, isActive } = useSubscription();
  const t = useTranslations('subscription.gates');

  if (hasAccess(feature)) {
    return <>{children}</>;
  }

  if (fallback) {
    return <>{fallback}</>;
  }

  if (!showUpgradePrompt) {
    return null;
  }

  const getFeatureInfo = () => {
    switch (feature) {
      case 'maxWorkspaces':
        return {
          title: t('maxWorkspaces.title'),
          description: t('maxWorkspaces.description'),
          icon: Star,
        };
      case 'hasAdvancedAnalytics':
        return {
          title: t('hasAdvancedAnalytics.title'),
          description: t('hasAdvancedAnalytics.description'),
          icon: Zap,
        };
      case 'hasPrioritySupport':
        return {
          title: t('hasPrioritySupport.title'),
          description: t('hasPrioritySupport.description'),
          icon: Star,
        };
      case 'hasWhiteLabelReports':
        return {
          title: t('hasWhiteLabelReports.title'),
          description: t('hasWhiteLabelReports.description'),
          icon: Zap,
        };
      case 'hasCustomIntegrations':
        return {
          title: t('hasCustomIntegrations.title'),
          description: t('hasCustomIntegrations.description'),
          icon: Zap,
        };
      default:
        return {
          title: t('default.title'),
          description: t('default.description'),
          icon: Lock,
        };
    }
  };

  const featureInfo = getFeatureInfo();
  const Icon = featureInfo.icon;

  return (
    <Card className={`border-dashed border-2 ${className}`}>
      <CardHeader className="text-center">
        <div className="mx-auto w-12 h-12 bg-gray-100 rounded-full flex items-center justify-center mb-4">
          <Icon className="w-6 h-6 text-gray-600" />
        </div>
        <CardTitle className="text-lg">{featureInfo.title}</CardTitle>
        <p className="text-gray-600 text-sm">{featureInfo.description}</p>
      </CardHeader>
      <CardContent className="text-center">
        {!isActive() ? (
          <div className="space-y-3">
            <p className="text-sm text-gray-500">
              {t('startFreeTrial')}
            </p>
            <Button onClick={() => window.location.href = '/#pricing'}>
              {t('startFreeTrialButton')}
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-gray-500">
              {t('upgradeToPro')}
            </p>
            <Button onClick={() => window.location.href = '/#pricing'}>
              {t('upgradeToProButton')}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// Convenience components for common features
export function WorkspaceLimitGate({ children }: { children: React.ReactNode }) {
  const { canCreateWorkspace } = useSubscription();
  
  if (canCreateWorkspace()) {
    return <>{children}</>;
  }

  return (
    <SubscriptionGate feature="maxWorkspaces">
      {children}
    </SubscriptionGate>
  );
}

export function AnalyticsGate({ children }: { children: React.ReactNode }) {
  return (
    <SubscriptionGate feature="hasAdvancedAnalytics">
      {children}
    </SubscriptionGate>
  );
}

export function PrioritySupportGate({ children }: { children: React.ReactNode }) {
  return (
    <SubscriptionGate feature="hasPrioritySupport">
      {children}
    </SubscriptionGate>
  );
} 