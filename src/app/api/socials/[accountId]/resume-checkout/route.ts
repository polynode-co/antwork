import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { resolveSelectionBilling } from '@/lib/socials/provision-over-allowance';
import type { AccountCheckoutTrigger } from '@/lib/billing-analytics';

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
    const authResult = await verifyAuthOrRespond(request, { checkRevoked: true });
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    const userId = authResult.userId;

    // `PaywallDialog` names itself; the banner's button sends no body. Anything
    // else is the banner, so a missing or malformed body cannot fail the request.
    const body = (await request.json().catch(
      // error-reporting: log-only — an absent body is the banner's normal call.
      () => null
    )) as { trigger?: unknown } | null;
    const trigger: AccountCheckoutTrigger =
      body?.trigger === 'paywall_prompt' || body?.trigger === 'paywall_swap'
        ? body.trigger
        : 'resume_banner';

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

    // Shares the connect-time decision rather than going straight to Checkout.
    // A pending account can outlive the card that would have paid for it — the
    // user abandons this checkout, pays on a different connection, and comes
    // back to "Finish setup" holding a live subscription. Minting a session
    // then would open a SECOND subscription for an account the first one can
    // simply absorb.
    // EVERY pending account, not the one whose row was clicked. The banner says
    // "N accounts waiting on payment" and this is its button, so N is what it
    // has to resolve. Passing the single id priced the checkout for one while
    // the webhook activated all of them.
    // A swap is the exception: it freed exactly one slot, for exactly this
    // account. Resolving every pending account then priced all of them past the
    // allowance and opened Checkout, so the user lost the account they
    // disconnected and got nothing in its place (2026-10-24, two parked: an
    // earlier "later" plus the swapped-in one).
    const pendingAccountIds =
      trigger === 'paywall_swap'
        ? [params.accountId]
        : (
            await adminDb
              .collection('social_accounts')
              .where('ownerId', '==', userId)
              .where('billingState', '==', 'pending_payment')
              .get()
          ).docs.map((doc) => doc.id);

    const billing = await resolveSelectionBilling({
      userId,
      workspaceId: account.workspaceId as string,
      platform: (account.platform as string) ?? 'unknown',
      // The clicked account is always among them — it was verified
      // `pending_payment` above — but fall back rather than send an empty list.
      pendingAccountIds: pendingAccountIds.length ? pendingAccountIds : [params.accountId],
      trigger,
    });

    // `paywall` cannot come back: this route is the dialog's "add" button and
    // never sets `deferCheckout`. Answered as a failure rather than trusted.
    if (billing.outcome === 'failed' || billing.outcome === 'paywall') {
      return NextResponse.json(
        { error: 'Could not start checkout. Please try again.', code: 'account_billing_unavailable' },
        { status: 503 }
      );
    }

    if (billing.outcome === 'activated') {
      return NextResponse.json({ activated: true });
    }

    await ref.update({ pendingCheckoutSessionId: billing.sessionId });
    return NextResponse.json({ url: billing.url });
  } catch (error) {
    return serverErrorResponse(error, 'api.socials.resume_checkout', {
      accountId: params.accountId,
    });
  }
}
