import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';

const adminDb = getAdminDb();

export async function GET(request: NextRequest) {
  // Verify authentication
  // Use verifyAuthOrRespond instead of verifyAuthAndSubscription
  // because users connect social accounts during onboarding BEFORE they have a subscription
  const authResult = await verifyAuthOrRespond(request);
  if (authResult instanceof NextResponse) {
    return authResult;
  }
  const authenticatedUserId = authResult.userId;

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
    if (sessionData?.userId !== authenticatedUserId) {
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

      connectedAccountIds = connectedAccountsQuery.docs.map(doc => String(doc.data().accountId));
    } catch (queryError) {
      // error-reporting: log-only — the picker still lists accounts; it just
      // cannot grey out the already-connected ones
      console.error('Error querying connected accounts:', queryError);
      // Continue with empty array - this is not a fatal error
      // The user can still select accounts even if we can't check existing ones
    }

    // Reauth flow: when the user came in via a per-account `reauthUrl`, the
    // session carries the target accountId. We deliberately keep it OUT of
    // connectedAccountIds so the select page renders it as pickable — the
    // user can re-select to refresh tokens on the existing doc. Without
    // this, an expired-token account stays unselectable in its own reauth.
    const reauthAccountId =
      typeof sessionData?.reauthAccountId === 'string' ? sessionData.reauthAccountId : null;
    if (reauthAccountId) {
      connectedAccountIds = connectedAccountIds.filter((id) => id !== reauthAccountId);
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

