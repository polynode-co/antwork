import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { pickerConnectedIds } from '@/lib/socials/picker-connected-ids';
import { pickerRoom } from '@/lib/socials/picker-room';
import { getAdminDb } from '@/lib/firebase-admin';
import { pickerActorOrRespond } from '@/lib/client-links/picker-auth';

const adminDb = getAdminDb();

export async function GET(request: NextRequest) {
  // Verify authentication
  // No subscription check (not verifyAuthAndSubscription)
  // because users connect social accounts during onboarding BEFORE they have a subscription
  // A signed-in member, or a client answering from their client link.
  const authResult = await pickerActorOrRespond(request);
  if (authResult instanceof NextResponse) {
    return authResult;
  }
  const authenticatedUserId = authResult;

  const searchParams = request.nextUrl.searchParams;
  const sessionId = searchParams.get('sessionId');

  if (!sessionId) {
    return NextResponse.json(
      { error: 'Missing sessionId' },
      { status: 400 }
    );
  }

  try {
    const sessionDoc = await adminDb.collection('oauth_sessions').doc(sessionId).get();

    if (!sessionDoc.exists) {
      return NextResponse.json(
        { error: 'Session not found or expired' },
        { status: 404 }
      );
    }

    const sessionData = sessionDoc.data();

    // Verify platform matches
    if (sessionData?.platform !== 'linkedin') {
      return NextResponse.json(
        { error: 'Invalid session platform' },
        { status: 400 }
      );
    }

    // Verify the authenticated user owns this session
    if ((sessionData?.actorId ?? sessionData?.userId) !== authenticatedUserId) {
      return NextResponse.json(
        { error: 'Unauthorized - session does not belong to authenticated user' },
        { status: 403 }
      );
    }
    
    // Validate required session data
    if (!sessionData?.workspaceId || !sessionData?.userId) {
      console.error('Missing workspaceId or userId in session:', {
        sessionId,
        hasWorkspaceId: !!sessionData?.workspaceId,
        hasUserId: !!sessionData?.userId,
      });
      return NextResponse.json(
        { error: 'Invalid session data: missing workspaceId or userId' },
        { status: 400 }
      );
    }
    
    // Check if session has expired
    if (sessionData?.expiresAtTimestamp) {
      const expiresAt = sessionData.expiresAtTimestamp.toDate();
      if (expiresAt < new Date()) {
        // Clean up expired session
        await adminDb.collection('oauth_sessions').doc(sessionId).delete();
        return NextResponse.json(
          { error: 'Session expired. Please try connecting again.' },
          { status: 410 }
        );
      }
    }

    // Get already connected accounts
    // Only query if workspaceId and userId are present
    let connectedAccountIds: string[] = [];
    try {
      const connectedAccountsQuery = await adminDb
        .collection('social_accounts')
        .where('workspaceId', '==', sessionData.workspaceId)
        .where('ownerId', '==', sessionData.userId)
        .where('platform', '==', 'linkedin')
        .where('isActive', '==', true)
        .get();

      // Leaves the account being reconnected pickable; see the helper.
      connectedAccountIds = pickerConnectedIds(connectedAccountsQuery.docs, sessionData?.reauthAccountId);
    } catch (queryError) {
      // error-reporting: log-only — the picker still lists accounts; it just
      // cannot grey out the already-connected ones
      console.error('Error querying connected accounts:', queryError);
      // Continue with empty array - this is not a fatal error
      // The user can still select accounts even if we can't check existing ones
    }

    // Normalize account IDs in session data to strings
    const normalizedAccounts = (sessionData?.accounts || []).map((acc: { id: string | number; [key: string]: unknown }) => ({
      ...acc,
      id: String(acc.id), // Ensure ID is always a string
    }));

    return NextResponse.json({
      accounts: normalizedAccounts,
      connectedAccountIds,
      onboarding: sessionData?.onboarding || false,
      // The plan's room, so the picker ticks only what fits (#3452): a profile
      // and its pages used to open all ticked and meet a 403.
      ...(await pickerRoom({
        userId: sessionData.userId,
        workspaceId: sessionData.workspaceId,
        platform: 'linkedin',
        accounts: normalizedAccounts,
      })),
    });
  } catch (error) {
    // Reported. This is the route's outer catch: the account picker never
    // renders, the connect flow is dead, and nothing downstream recovers it.
    // The previous annotation called it "a recoverable step inside the OAuth
    // flow", which was describing a different catch entirely.
    return serverErrorResponse(error, 'api.socials.linkedin.accounts', {
      body: {
        error: 'Failed to fetch account data',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
      sessionId,
    });
  }
}

