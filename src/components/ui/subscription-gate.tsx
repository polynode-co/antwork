'use client';

import React from 'react';
import { useSubscription } from '@/hooks/use-subscription';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Lock, Star, Zap } from 'lucide-react';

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
          title: 'Multiple Workspaces',
          description: 'Create unlimited workspaces to scale your business',
          icon: Star,
        };
      case 'hasAdvancedAnalytics':
        return {
          title: 'Advanced Analytics',
          description: 'Get detailed insights and performance metrics',
          icon: Zap,
        };
      case 'hasPrioritySupport':
        return {
          title: 'Priority Support',
          description: 'Get faster responses and dedicated assistance',
          icon: Star,
        };
      case 'hasWhiteLabelReports':
        return {
          title: 'White Label Reports',
          description: 'Customize reports with your branding',
          icon: Zap,
        };
      case 'hasCustomIntegrations':
        return {
          title: 'Custom Integrations',
          description: 'Connect with your favorite tools and services',
          icon: Zap,
        };
      default:
        return {
          title: 'Premium Feature',
          description: 'This feature requires a Pro subscription',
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
              Start your free trial to access this feature
            </p>
            <Button onClick={() => window.location.href = '/#pricing'}>
              Start Free Trial
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-gray-500">
              Upgrade to Pro to unlock this feature
            </p>
            <Button onClick={() => window.location.href = '/#pricing'}>
              Upgrade to Pro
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