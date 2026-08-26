import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { createAccountCheckoutSession } from '@/lib/billing/account-subscription';

const adminDb = getAdminDb();

/**
 * Hand back a fresh Checkout URL for an account that is still waiting on one.
 *
 * A Checkout session lives 24 hours and a user can simply close the tab, so
 * "connected but never paid for" is an ordinary state, not an edge case. Without
 * a way back the account sits unusable and the only remedy is disconnecting and
 * redoing the whole OAuth dance.
 *
 * A new session is minted rather than the stored one reused: the old one may
 * have expired, and Stripe will not resurrect it.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ accountId: string }> }) {
  const params = await props.params;
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    const userId = authResult.userId;

    const ref = adminDb.collection('social_accounts').doc(params.accountId);
    const doc = await ref.get();
    if (!doc.exists) {
      return NextResponse.json({ error: 'Social account not found' }, { status: 404 });
    }

    const account = doc.data();
    if (account?.ownerId !== userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }
    if (account?.billingState !== 'pending_payment') {
      // Already paid, released, or abandoned. Answering 409 rather than minting
      // a session avoids charging for something that is not waiting.
      return NextResponse.json(
        { error: 'This account is not awaiting payment', code: 'not_pending' },
        { status: 409 }
      );
    }

    const userEmail = (await adminDb.collection('users').doc(userId).get()).data()?.email as
      | string
      | undefined;
    if (!userEmail) {
      return NextResponse.json(
        { error: 'An email address is required to check out', code: 'no_email' },
        { status: 400 }
      );
    }

    const { url, sessionId } = await createAccountCheckoutSession({
      userId,
      userEmail,
      pendingAccountIds: [params.accountId],
      workspaceId: account.workspaceId as string,
    });
    await ref.update({ pendingCheckoutSessionId: sessionId });

    return NextResponse.json({ url });
  } catch (error) {
    return serverErrorResponse(error, 'api.socials.resume_checkout', {
      accountId: params.accountId,
    });
  }
}
