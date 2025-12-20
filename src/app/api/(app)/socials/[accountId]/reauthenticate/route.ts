import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import type { SocialAccount } from '@/types/database';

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
    } as SocialAccount;

    const platform = account.platform;

    // Build the OAuth connect URL for the platform
    const baseUrl = process.env.APP_URL || request.nextUrl.origin;
    let connectUrl: string;

    switch (platform) {
      case 'linkedin':
        connectUrl = `${baseUrl}/api/socials/linkedin/connect?workspaceId=${workspaceId}&userId=${userId}&reauthenticate=true&accountId=${accountId}`;
        break;
      case 'x':
        connectUrl = `${baseUrl}/api/socials/x/connect?workspaceId=${workspaceId}&userId=${userId}&reauthenticate=true&accountId=${accountId}`;
        break;
      case 'facebook':
        connectUrl = `${baseUrl}/api/socials/facebook/connect?workspaceId=${workspaceId}&userId=${userId}&reauthenticate=true&accountId=${accountId}`;
        break;
      case 'threads':
        // Threads requires a token, we'll need to handle this differently
        // For now, return an error suggesting manual reconnect
        return NextResponse.json(
          { error: 'Threads reauthentication requires manual reconnection. Please disconnect and reconnect your account.' },
          { status: 400 }
        );
      case 'youtube':
        connectUrl = `${baseUrl}/api/socials/youtube/connect?workspaceId=${workspaceId}&userId=${userId}&reauthenticate=true&accountId=${accountId}`;
        break;
      case 'instagram':
        connectUrl = `${baseUrl}/api/socials/instagram/connect?workspaceId=${workspaceId}&userId=${userId}&reauthenticate=true&accountId=${accountId}`;
        break;
      case 'reddit':
        connectUrl = `${baseUrl}/api/socials/reddit/connect?workspaceId=${workspaceId}&userId=${userId}&reauthenticate=true&accountId=${accountId}`;
        break;
      case 'tiktok':
        connectUrl = `${baseUrl}/api/socials/tiktok/connect?workspaceId=${workspaceId}&userId=${userId}&reauthenticate=true&accountId=${accountId}`;
        break;
      case 'pinterest':
        connectUrl = `${baseUrl}/api/socials/pinterest/connect?workspaceId=${workspaceId}&userId=${userId}&reauthenticate=true&accountId=${accountId}`;
        break;
      default:
        return NextResponse.json(
          { error: `Reauthentication not supported for ${platform}` },
          { status: 400 }
        );
    }

    return NextResponse.json({
      success: true,
      redirectUrl: connectUrl,
    });
  } catch (error) {
    console.error('Error initiating reauthentication:', error);
    return NextResponse.json(
      { error: 'Failed to initiate reauthentication' },
      { status: 500 }
    );
  }
}























