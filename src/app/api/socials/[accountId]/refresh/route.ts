import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import type { SocialAccount } from '@/types/database';
import { refreshAccountToken } from '@/lib/services/token-refresh-service';

const adminDb = getAdminDb();

export async function POST(
  request: NextRequest,
  { params }: { params: { accountId: string } }
) {
  try {
    const { searchParams } = new URL(request.url);
    const workspaceId = searchParams.get('workspaceId');
    const userId = searchParams.get('userId');

    if (!workspaceId || !userId) {
      return NextResponse.json(
        { error: 'Missing workspaceId or userId' },
        { status: 400 }
      );
    }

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
    if (accountData?.workspaceId !== workspaceId || accountData?.ownerId !== userId) {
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
    console.error('Error refreshing social account token:', error);
    return NextResponse.json(
      { error: 'Failed to refresh token' },
      { status: 500 }
    );
  }
}
