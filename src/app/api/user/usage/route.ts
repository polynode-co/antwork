import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { getPlanLimits } from '@/lib/plan-limits';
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
    const userPlan = (userData?.plan as 'solo' | 'grow' | 'scale') || 'solo'; // User's chosen plan
    const subscriptionStatus = userData?.subscriptionStatus || 'inactive';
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
    let effectivePlan: 'free' | 'solo' | 'grow' | 'scale' = 'free';
    try {
      effectivePlan = (await SubscriptionService.getEffectivePlan(userId)) as typeof effectivePlan;
    } catch (error) {
      console.error('Error fetching effective plan, falling back to free:', error);
    }

    // Get plan limits based on effective plan (getPlanLimits has its own fallback)
    const limits = getPlanLimits(effectivePlan);
    
    // Count social accounts owned by the user
    const socialAccountsSnapshot = await adminDb
      .collection('social_accounts')
      .where('ownerId', '==', userId)
      .where('isActive', '==', true)
      .get();
    const socialAccountsCount = socialAccountsSnapshot.size;

    // Count posts published in current billing cycle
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
      .where('status', '==', 'published')
      .where('createdAt', '>=', cycleStart)
      .get();
    const monthlyPostsCount = monthlyPostsSnapshot.size;

    // Count AI-generated images in current billing cycle
    const imageGenSnapshot = await adminDb
      .collection('media')
      .where('ownerId', '==', userId)
      .where('source', '==', 'ai')
      .where('uploadedAt', '>=', cycleStart)
      .get();
    const imageGenCount = imageGenSnapshot.size;

    // Count AI-generated videos (Veo) in current billing cycle
    const videoGenSnapshot = await adminDb
      .collection('media')
      .where('ownerId', '==', userId)
      .where('source', '==', 'ai-video')
      .where('uploadedAt', '>=', cycleStart)
      .get();
    const videoGenCount = videoGenSnapshot.size;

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
        imageGenerations: {
          current: imageGenCount,
          limit: limits.imageGenerations,
        },
        videoGenerations: {
          current: videoGenCount,
          limit: limits.videoGenerations,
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

