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
    const userPlan = (userData?.plan as 'starter' | 'pro' | 'business') || 'starter'; // User's chosen plan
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
    
    // Calculate estimated charge for overage ($0.02 per credit)

    // Count social accounts owned by the user
    const socialAccountsSnapshot = await adminDb
      .collection('social_accounts')
      .where('ownerId', '==', userId)
      .where('isActive', '==', true)
      .get();
    const socialAccountsCount = socialAccountsSnapshot.size;

    // Count posts published/scheduled in current billing cycle
    let cycleStart: Date;
    if (userData?.currentPeriodStart) {
      const ts = userData.currentPeriodStart;
      cycleStart = typeof ts.toDate === 'function' ? ts.toDate() : new Date(ts);
    } else {
      const now = new Date();
      cycleStart = new Date(now.getFullYear(), now.getMonth(), 1);
    }

    const monthlyPostsSnapshot = await adminDb
      .collection('posts')
      .where('ownerId', '==', userId)
      .where('status', 'in', ['published', 'scheduled'])
      .where('createdAt', '>=', cycleStart)
      .get();
    const monthlyPostsCount = monthlyPostsSnapshot.size;

    // Build response
    const usageData = {
      plan: userPlan,
      effectivePlan,
      subscriptionStatus,
      billingCycleResetDate: billingCycleResetDate ? billingCycleResetDate.toISOString() : null,
      trialEnd: trialEnd ? trialEnd.toISOString() : null,
      usage: {
        socialAccounts: {
          current: socialAccountsCount,
          limit: limits.socialAccounts,
        },
        monthlyPosts: {
          current: monthlyPostsCount,
          limit: limits.scheduledPosts,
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

