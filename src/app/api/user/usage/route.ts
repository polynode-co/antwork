import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { PLAN_LIMITS } from '@/lib/plan-limits';
import { TRIAL_AI_CREDITS } from '@/lib/subscription-limits';
import { SubscriptionService } from '@/services/subscription-service';

// Force dynamic rendering
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    // Verify authentication
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) {
      return authResult; // Return error response
    }

    const { userId } = authResult;

    // Get user subscription data
    const userDoc = await adminDb.collection('users').doc(userId).get();
    
    if (!userDoc.exists) {
      return NextResponse.json(
        { error: 'User not found' },
        { status: 404 }
      );
    }

    const userData = userDoc.data();
    const userPlan = (userData?.plan as 'starter' | 'growth' | 'business' | 'agency') || 'starter'; // User's chosen plan
    const subscriptionStatus = userData?.subscriptionStatus || 'inactive';
    const aiCreditsUsed = (userData?.aiCreditsUsed as number) || 0;

    // Get billing cycle reset date and trial end date from subscription
    let billingCycleResetDate: Date | null = null;
    let trialEnd: Date | null = null;
    try {
      const subscription = await SubscriptionService.getUserSubscription(userId);
      if (subscription?.currentPeriodEnd) {
        billingCycleResetDate = subscription.currentPeriodEnd;
      }
      if (subscription?.trialEnd) {
        trialEnd = subscription.trialEnd;
      }
    } catch (error) {
      console.error('Error fetching subscription for billing cycle date:', error);
      // Continue without billing cycle date if subscription fetch fails
    }

    // Get effective plan (user's chosen plan, even during trial)
    const effectivePlan = await SubscriptionService.getEffectivePlan(userId);
    
    // Get plan limits based on effective plan
    const limits = PLAN_LIMITS[effectivePlan];
    
    // Trial users get fixed trial credits, non-trial users get their plan's credits
    const isTrialing = subscriptionStatus === 'trialing';
    const monthlyAllocation = isTrialing ? TRIAL_AI_CREDITS : limits.aiCredits;
    
    // Calculate overage credits (credits beyond monthly allocation)
    // Only count overage if user has an active subscription
    const overageCredits = subscriptionStatus === 'active' 
      ? Math.max(0, aiCreditsUsed - monthlyAllocation)
      : 0;
    
    // Calculate estimated charge for overage (€0.02 per credit)
    const estimatedOverageCharge = overageCredits * 0.02;

    // Count social accounts owned by the user
    const socialAccountsSnapshot = await adminDb
      .collection('social_accounts')
      .where('ownerId', '==', userId)
      .where('isActive', '==', true)
      .get();
    const socialAccountsCount = socialAccountsSnapshot.size;

    // Count scheduled posts (scheduled or draft status) owned by the user
    const scheduledPostsSnapshot = await adminDb
      .collection('posts')
      .where('ownerId', '==', userId)
      .where('status', 'in', ['scheduled', 'draft'])
      .get();
    const scheduledPostsCount = scheduledPostsSnapshot.size;

    // Count workspaces owned by the user
    const workspacesSnapshot = await adminDb
      .collection('workspaces')
      .where('ownerId', '==', userId)
      .get();
    const workspacesCount = workspacesSnapshot.size;

    // Build response
    const usageData = {
      plan: userPlan, // User's chosen plan
      effectivePlan, // Effective plan used for limits (same as plan now, trial users get their plan's limits except AI credits)
      subscriptionStatus,
      billingCycleResetDate: billingCycleResetDate ? billingCycleResetDate.toISOString() : null,
      trialEnd: trialEnd ? trialEnd.toISOString() : null,
      usage: {
        socialAccounts: {
          current: socialAccountsCount,
          limit: limits.socialAccounts,
        },
        scheduledPosts: {
          current: scheduledPostsCount,
          limit: limits.scheduledPosts,
        },
        aiCredits: {
          current: aiCreditsUsed, // Amount of credits used
          limit: monthlyAllocation, // Total credits available (300 for trial, plan's credits for non-trial)
          overage: overageCredits, // Credits beyond monthly allocation
          estimatedCharge: estimatedOverageCharge, // Estimated charge for overage (in EUR)
        },
        workspaces: {
          current: workspacesCount,
          limit: limits.workspaces,
        },
      },
    };

    return NextResponse.json(usageData, { status: 200 });

  } catch (error) {
    console.error('Error fetching usage data:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

