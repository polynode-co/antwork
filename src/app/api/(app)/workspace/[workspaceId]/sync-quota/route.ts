import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { getPlanLimits, type PlanType } from '@/lib/plan-limits';

const adminDb = getAdminDb();

export async function GET(
  request: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  try {
    // Verify authentication
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) {
      return authResult; // Return error response
    }

    const { userId } = authResult;
    const { workspaceId } = params;

    if (!workspaceId) {
      return NextResponse.json(
        { error: 'Workspace ID is required' },
        { status: 400 }
      );
    }

    // Get user's plan
    const userDoc = await adminDb.collection('users').doc(userId).get();
    
    if (!userDoc.exists) {
      return NextResponse.json(
        { error: 'User not found' },
        { status: 404 }
      );
    }

    const userData = userDoc.data();
    const plan = (userData?.plan as PlanType) || 'starter';
    
    // Get plan limits
    const limits = getPlanLimits(plan);
    const syncLimit = limits.knowledgeBaseSyncsPerWorkspace;
    
    // Get workspace document
    const workspaceDoc = await adminDb.collection('workspaces').doc(workspaceId).get();
    
    if (!workspaceDoc.exists) {
      return NextResponse.json(
        { error: 'Workspace not found' },
        { status: 404 }
      );
    }
    
    // Verify user owns the workspace
    const workspaceData = workspaceDoc.data();
    if (workspaceData?.ownerId !== userId) {
      return NextResponse.json(
        { error: 'Unauthorized: You do not own this workspace' },
        { status: 403 }
      );
    }
    
    // Get current sync count for this workspace this month
    const now = new Date();
    const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    
    // Check if sync tracking exists and is for current month
    const syncTracking = workspaceData?.knowledgeBaseSyncTracking;
    const syncCount = syncTracking?.month === currentMonth 
      ? (syncTracking?.count as number) || 0 
      : 0;
    
    const lastSyncAt = syncTracking?.lastSyncAt 
      ? (syncTracking.lastSyncAt.toDate ? syncTracking.lastSyncAt.toDate() : new Date(syncTracking.lastSyncAt))
      : null;
    
    const canSync = syncCount < syncLimit;
    const remaining = Math.max(0, syncLimit - syncCount);
    
    return NextResponse.json({
      limit: syncLimit,
      used: syncCount,
      remaining,
      canSync,
      lastSyncAt: lastSyncAt ? lastSyncAt.toISOString() : null,
      currentMonth,
    }, { status: 200 });

  } catch (error) {
    console.error('Error fetching sync quota:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}







