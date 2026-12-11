import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import type { SocialAccount } from '@/types/database';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { isWorkspaceMember } from '@/lib/workspace-access';

const adminDb = getAdminDb();

export async function POST(request: NextRequest, props: { params: Promise<{ accountId: string }> }) {
  const params = await props.params;
  try {
    // Verify authentication
    const authResult = await verifyAuthAndSubscription(request, { checkRevoked: true });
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
        // Same as every other platform. This used to refuse with a 400 and a
        // "disconnect and reconnect" message, but the Threads connect route
        // reads `reauthenticate` + `accountId` and its callback writes the new
        // token onto that exact document (`resolveReauthTargetDoc`), so the
        // in-place reconnect works and keeps the posts bound to the account.
        connectUrl = `${baseUrl}/api/socials/threads/connect?workspaceId=${workspaceId}&userId=${userId}&reauthenticate=true&accountId=${accountId}`;
        break;
      case 'youtube':
        connectUrl = `${baseUrl}/api/socials/youtube/connect?workspaceId=${workspaceId}&userId=${userId}&reauthenticate=true&accountId=${accountId}`;
        break;
      case 'instagram':
        connectUrl = `${baseUrl}/api/socials/instagram/connect?workspaceId=${workspaceId}&userId=${userId}&reauthenticate=true&accountId=${accountId}`;
        break;
      case 'tiktok':
        connectUrl = `${baseUrl}/api/socials/tiktok/connect?workspaceId=${workspaceId}&userId=${userId}&reauthenticate=true&accountId=${accountId}`;
        break;
      case 'pinterest':
        connectUrl = `${baseUrl}/api/socials/pinterest/connect?workspaceId=${workspaceId}&userId=${userId}&reauthenticate=true&accountId=${accountId}`;
        break;
      case 'bluesky':
        // Lands on the app-password form; its submit writes onto this
        // document through `resolveReauthTargetDoc`, like an OAuth callback.
        connectUrl = `${baseUrl}/api/socials/bluesky/connect?workspaceId=${workspaceId}&userId=${userId}&reauthenticate=true&accountId=${accountId}`;
        break;
      case 'discord':
        // Lands on the webhook form; its submit writes onto this document
        // through `resolveReauthTargetDoc`, like Bluesky's.
        connectUrl = `${baseUrl}/api/socials/discord/connect?workspaceId=${workspaceId}&userId=${userId}&reauthenticate=true&accountId=${accountId}`;
        break;
      case 'mastodon': {
        // Lands on the server form, filled in with this account's server.
        const instance = typeof accountData?.instanceUrl === 'string' ? `&instance=${encodeURIComponent(accountData.instanceUrl)}` : '';
        connectUrl = `${baseUrl}/api/socials/mastodon/connect?workspaceId=${workspaceId}&userId=${userId}&reauthenticate=true&accountId=${accountId}${instance}`;
        break;
      }
      case 'telegram':
        // Lands on the channel form, which re-checks the bot's rights there.
        connectUrl = `${baseUrl}/api/socials/telegram/connect?workspaceId=${workspaceId}&userId=${userId}&reauthenticate=true&accountId=${accountId}`;
        break;
      case 'google_business':
        // Google's consent again, then the location picker, like YouTube's
        // channels; the select route writes onto this document
        // (`resolveReauthTargetDoc`).
        connectUrl = `${baseUrl}/api/socials/google_business/connect?workspaceId=${workspaceId}&userId=${userId}&reauthenticate=true&accountId=${accountId}`;
        break;
      case 'slack':
        // Slack's consent again; the callback puts the new token straight onto
        // this channel when the person is still in it, else the picker.
        connectUrl = `${baseUrl}/api/socials/slack/connect?workspaceId=${workspaceId}&userId=${userId}&reauthenticate=true&accountId=${accountId}`;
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
    return serverErrorResponse(error, 'api.socials.reauthenticate', {
      body: { error: 'Failed to initiate reauthentication' },
    });
  }
}























