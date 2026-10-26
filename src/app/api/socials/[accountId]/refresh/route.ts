import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import type { SocialAccount } from '@/types/database';
import { refreshAccountToken } from '@/lib/services/token-refresh-service';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { isWorkspaceMember } from '@/lib/workspace-access';

const adminDb = getAdminDb();

export async function POST(request: NextRequest, props: { params: Promise<{ accountId: string }> }) {
  const params = await props.params;
  try {
    // Verify authentication
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    const authenticatedUserId = authResult.userId;

    const { searchParams } = new URL(request.url);
    const workspaceId = searchParams.get('workspaceId');

    if (!workspaceId) {
      return NextResponse.json(
        { error: 'Missing workspaceId' },
        { status: 400 }
      );
    }

    // Use authenticated user ID
    const userId = authenticatedUserId;

    const accountId = params.accountId;

    // Fetch the social account
    const accountDoc = await adminDb.collection('social_accounts').doc(accountId).get();

    if (!accountDoc.exists) {
      return NextResponse.json(
        { error: 'Social account not found' },
        { status: 404 }
      );
    }

    const accountData = accountDoc.data();
    
    // Verify ownership
    if (accountData?.workspaceId !== workspaceId || !(await isWorkspaceMember(userId, workspaceId))) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 403 }
      );
    }

    const account: SocialAccount = {
      id: accountDoc.id,
      ...accountData,
      connectedAt: accountData?.connectedAt?.toDate(),
      lastSyncAt: accountData?.lastSyncAt?.toDate(),
      expiresAt: accountData?.expiresAt?.toDate(),
      lastHealthCheckAt: accountData?.lastHealthCheckAt?.toDate(),
    } as SocialAccount;

    // Use centralized token refresh service with retry logic
    const result = await refreshAccountToken(account);

    if (!result.success) {
      return NextResponse.json(
        { 
          error: result.error || 'Failed to refresh token',
          needsReconnection: result.error?.includes('reconnect') || result.error?.includes('reconnection'),
        },
        { status: result.error?.includes('not supported') ? 400 : 500 }
      );
    }

    // Fetch updated account to return latest data
    const updatedDoc = await adminDb.collection('social_accounts').doc(accountId).get();
    const updatedData = updatedDoc.data();
    
    const updatedAccount: SocialAccount = {
      id: updatedDoc.id,
      ...updatedData,
      connectedAt: updatedData?.connectedAt?.toDate(),
      lastSyncAt: updatedData?.lastSyncAt?.toDate(),
      expiresAt: updatedData?.expiresAt?.toDate(),
      lastHealthCheckAt: updatedData?.lastHealthCheckAt?.toDate(),
    } as SocialAccount;

    return NextResponse.json({
      success: true,
      message: 'Token refreshed successfully',
      account: updatedAccount,
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.socials.refresh_token', {
      body: { error: 'Failed to refresh token' },
    });
  }
}
