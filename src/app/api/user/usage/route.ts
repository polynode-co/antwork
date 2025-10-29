import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { getAuth } from 'firebase-admin/auth';

// Force dynamic rendering
export const dynamic = 'force-dynamic';

const PLAN_LIMITS = {
  free: {
    socialAccounts: 0,
    scheduledPosts: 0,
    aiCredits: 0,
    workspaces: 1,
  },
  starter: {
    socialAccounts: 5,
    scheduledPosts: 50,
    aiCredits: 2500,
    workspaces: 1,
  },
  growth: {
    socialAccounts: 15,
    scheduledPosts: 300,
    aiCredits: 10000,
    workspaces: 5,
  },
  business: {
    socialAccounts: 100,
    scheduledPosts: null, // unlimited
    aiCredits: 50000,
    workspaces: 50,
  },
  agency: {
    socialAccounts: 500,
    scheduledPosts: null, // unlimited
    aiCredits: 100000,
    workspaces: 100,
  },
} as const;

export async function GET(request: NextRequest) {
  try {
    // Get the authorization header
    const authHeader = request.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: 'Unauthorized - No token provided' },
        { status: 401 }
      );
    }

    const token = authHeader.split('Bearer ')[1];
    
    // Verify the Firebase token
    let decodedToken;
    try {
      decodedToken = await getAuth().verifyIdToken(token);
    } catch (error) {
      console.error('Token verification error:', error);
      return NextResponse.json(
        { error: 'Unauthorized - Invalid token' },
        { status: 401 }
      );
    }

    const userId = decodedToken.uid;

    // Get user subscription data
    const userDoc = await adminDb.collection('users').doc(userId).get();
    
    if (!userDoc.exists) {
      return NextResponse.json(
        { error: 'User not found' },
        { status: 404 }
      );
    }

    const userData = userDoc.data();
    const plan = (userData?.plan as keyof typeof PLAN_LIMITS) || 'free';
    const subscriptionStatus = userData?.subscriptionStatus || 'inactive';
    const aiCreditsUsed = (userData?.aiCreditsUsed as number) || 0;

    // Get plan limits
    const limits = PLAN_LIMITS[plan] || PLAN_LIMITS.free;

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

    // Calculate AI credits remaining
    const aiCreditsRemaining = Math.max(0, limits.aiCredits - aiCreditsUsed);

    // Build response
    const usageData = {
      plan,
      subscriptionStatus,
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
          current: aiCreditsRemaining,
          limit: limits.aiCredits,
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

