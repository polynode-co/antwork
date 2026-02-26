import { NextRequest, NextResponse } from 'next/server';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';

const adminDb = getAdminDb();

/**
 * POST /api/workspace/[workspaceId]/voice-profile/[accountId]
 * Triggers voice profile re-analysis for a specific social account.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ workspaceId: string; accountId: string }> }
) {
  try {
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) return authResult;

    const { workspaceId, accountId } = await params;

    // Verify the social account exists and belongs to this workspace
    const accountDoc = await adminDb.collection('social_accounts').doc(accountId).get();
    if (!accountDoc.exists) {
      return NextResponse.json({ error: 'Social account not found' }, { status: 404 });
    }

    const account = accountDoc.data()!;
    if (account.workspaceId !== workspaceId) {
      return NextResponse.json({ error: 'Account does not belong to this workspace' }, { status: 403 });
    }

    // LinkedIn personal accounts: r_member_social scope is closed by LinkedIn
    if (account.platform === 'linkedin' && account.accountType !== 'organization') {
      return NextResponse.json({ error: 'Voice analysis is not available for LinkedIn personal accounts' }, { status: 400 });
    }

    // Schedule voice profile generation
    const taskName = await CloudTasksService.scheduleVoiceProfileGeneration({
      workspaceId,
      socialAccountId: accountId,
      platform: account.platform,
      userId: authResult.userId,
    });

    // Update account status to pending
    await adminDb.collection('social_accounts').doc(accountId).update({
      voiceProfileStatus: 'pending',
    });

    return NextResponse.json({ success: true, taskName });
  } catch (error) {
    console.error('[Voice Profile] Error scheduling re-analysis:', error);
    return NextResponse.json(
      { error: 'Failed to schedule voice profile generation' },
      { status: 500 }
    );
  }
}
