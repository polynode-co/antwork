import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { PLAN_LIMITS } from '@/lib/plan-limits';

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
    const plan = (userData?.plan as 'starter' | 'growth' | 'business' | 'agency') || 'starter'; // Default to starter plan
    const subscriptionStatus = userData?.subscriptionStatus || 'inactive';
    const aiCreditsUsed = (userData?.aiCreditsUsed as number) || 0;

    // Get plan limits
    const limits = PLAN_LIMITS[plan];
    
    // Calculate overage credits (credits beyond monthly allocation)
    // Only count overage if user has an active subscription
    const monthlyAllocation = limits.aiCredits;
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

    // Calculate knowledge base sync usage
    // Syncs are tracked per workspace, so we need to sum across all workspaces
    const now = new Date();
    const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    
    let totalSyncsUsed = 0;
    workspacesSnapshot.docs.forEach((workspaceDoc) => {
      const workspaceData = workspaceDoc.data();
      const syncTracking = workspaceData?.knowledgeBaseSyncTracking;
      if (syncTracking?.month === currentMonth) {
        totalSyncsUsed += (syncTracking?.count as number) || 0;
      }
    });
    
    // Total sync limit = number of workspaces × syncs per workspace
    // If user has no workspaces, they still get the per-workspace limit (they can use it when they create a workspace)
    const syncLimitPerWorkspace = limits.knowledgeBaseSyncsPerWorkspace;
    const totalSyncLimit = Math.max(syncLimitPerWorkspace, workspacesCount * syncLimitPerWorkspace);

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
          current: aiCreditsUsed, // Amount of credits used
          limit: limits.aiCredits, // Total credits available (monthly allocation)
          overage: overageCredits, // Credits beyond monthly allocation
          estimatedCharge: estimatedOverageCharge, // Estimated charge for overage (in EUR)
        },
        workspaces: {
          current: workspacesCount,
          limit: limits.workspaces,
        },
        knowledgeBaseSyncs: {
          current: totalSyncsUsed,
          limit: totalSyncLimit,
          perWorkspace: syncLimitPerWorkspace,
          workspacesCount: workspacesCount,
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

