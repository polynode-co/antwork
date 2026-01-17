'use client';

import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { CustomerPortalButton } from '@/components/ui/customer-portal-button';
import { useSubscription } from '@/hooks/use-subscription';
import { CreditCard, AlertCircle, CheckCircle } from 'lucide-react';

interface SubscriptionManagerProps {
  className?: string;
}

export function SubscriptionManager({ className }: SubscriptionManagerProps) {
  const { subscription, loading, error, isTrialing, getCurrentPlan } = useSubscription();

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'active':
        return 'bg-green-100 text-green-800 border-green-200';
      case 'trialing':
        return 'bg-blue-100 text-blue-800 border-blue-200';
      case 'past_due':
        return 'bg-yellow-100 text-yellow-800 border-yellow-200';
      case 'canceled':
        return 'bg-gray-100 text-gray-800 border-gray-200';
      default:
        return 'bg-red-100 text-red-800 border-red-200';
    }
  };



  if (loading) {
    return (
      <Card className={className}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CreditCard className="w-5 h-5" />
            Subscription
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="animate-pulse">
            <div className="h-4 bg-gray-200 rounded w-3/4 mb-4"></div>
            <div className="h-4 bg-gray-200 rounded w-1/2"></div>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (error) {
    return (
      <Card className={className}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <AlertCircle className="w-5 h-5 text-red-500" />
            Subscription
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="text-red-600 mb-4">{error}</div>
          <Button onClick={() => window.location.reload()} variant="outline">
            Reload Page
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (!subscription) {
    return (
      <Card className={className}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CreditCard className="w-5 h-5" />
            Subscription
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="text-center py-8">
            <CreditCard className="w-12 h-12 text-gray-400 mx-auto mb-4" />
            <h3 className="text-lg font-semibold mb-2">No Active Subscription</h3>
            <p className="text-gray-600 mb-4">
              You don&apos;t have an active subscription. Choose a plan to get started.
            </p>
            <Button onClick={() => window.location.href = '/#pricing'}>
              View Plans
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CreditCard className="w-5 h-5" />
          Subscription
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Current Plan */}
        <div className="flex items-center justify-between">
          <div>
                            <h3 className="font-semibold text-lg">{subscription.plan.charAt(0).toUpperCase() + subscription.plan.slice(1)}</h3>
                <p className="text-gray-600">
                  {subscription.plan === 'starter' ? '$19/month' : '$38/month'}
                </p>
          </div>
          <Badge className={getStatusColor(subscription.subscriptionStatus)}>
            {subscription.subscriptionStatus === 'active' && <CheckCircle className="w-3 h-3 mr-1" />}
            {subscription.subscriptionStatus.charAt(0).toUpperCase() + subscription.subscriptionStatus.slice(1)}
          </Badge>
        </div>

        {/* Trial Notice */}
        {isTrialing() && subscription.trialEnd && (
          <div className="rounded-lg bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 p-4">
            <div className="flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-blue-600 dark:text-blue-400 mt-0.5 flex-shrink-0" />
              <div className="flex-1">
                <h4 className="font-semibold text-blue-900 dark:text-blue-100 mb-1">
                  Trial Period - {getCurrentPlan()} Plan with 300 AI Credits
                </h4>
                <p className="text-sm text-blue-800 dark:text-blue-300">
                  During your trial, you have access to <strong>{getCurrentPlan()} plan limits</strong> with <strong>300 AI credits</strong>.
                  After your trial ends and payment is confirmed, you&apos;ll get the full AI credit allocation for your {getCurrentPlan()} plan. You still have {Math.ceil((subscription.trialEnd.getTime() - Date.now()) / (1000 * 60 * 60 * 24))} days left in your trial.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Subscription ID */}
        <div className="flex items-center gap-2 text-sm text-gray-600">
          <CreditCard className="w-4 h-4" />
          <span>
            Subscription ID: {subscription.subscriptionId}
          </span>
        </div>

        {/* Actions */}
        <div className="flex gap-3">
          {subscription.stripeCustomerId && (
            <CustomerPortalButton
              customerId={subscription.stripeCustomerId}
              className="flex-1"
              onError={(error) => console.error('Customer portal error:', error)}
            >
              Manage Billing
            </CustomerPortalButton>
          )}
          <Button variant="outline" onClick={() => window.location.href = '/#pricing'}>
            Change Plan
          </Button>
        </div>
      </CardContent>
    </Card>
  );
} 