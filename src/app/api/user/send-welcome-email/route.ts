import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { EmailService } from '@/services/email-service';
import { captureSignUpOnce } from '@/lib/signup-event';
import { normalizeAuthMethod } from '@/lib/auth-method';

/**
 * Claim the right to welcome this account, exactly once.
 *
 * Transactional for the same reason `captureSignUpOnce` is: `onAuthStateChanged`
 * fires several times during an OAuth signup and every open tab runs the caller,
 * so two requests can be in flight at once and both would read "not sent yet".
 *
 * Returns false when someone else already holds the claim.
 */
async function claimWelcomeEmail(userId: string): Promise<boolean> {
  const userRef = getAdminDb().collection('users').doc(userId);

  return getAdminDb().runTransaction(async (tx) => {
    const snap = await tx.get(userRef);
    if (!snap.exists || snap.data()?.welcomeEmailSentAt) {
      return false;
    }
    tx.update(userRef, { welcomeEmailSentAt: FieldValue.serverTimestamp() });
    return true;
  });
}

export async function POST(request: NextRequest) {
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }

    const { email, displayName, locale, providerId } = await request.json();

    if (!email) {
      return NextResponse.json({ error: 'Email is required' }, { status: 400 });
    }

    // BEFORE the emails, and awaited.
    //
    // Awaited because Cloud Run stops giving the instance CPU once the response
    // is written, so an un-awaited capture is routinely lost.
    //
    // First because the sends below can throw — a Resend outage, a rejected
    // address — and this route is the ONLY web emitter of `sign_up`. Behind the
    // emails, one failed send would lose the signup permanently: the caller in
    // `auth-context` fires this once per genuinely new profile and never
    // retries, and the funnel's first step would silently undercount, which is
    // the exact defect this emitter was moved server-side to fix.
    //
    // Safe to run first because `captureSignUpOnce` never throws and latches on
    // the user document, so a retry cannot double-count.
    await captureSignUpOnce(authResult.userId, { providerId, surface: 'web' });

    // Claimed BEFORE the sends, so a second call cannot re-welcome someone.
    //
    // The caller is fire-and-forget with `keepalive`, which survives the
    // navigation off /workspace/new — but a reload during that window runs
    // `createUserProfile` again, and `isBrandNewProfile` comes from Firebase
    // Auth metadata that stays true for the whole first session. Nothing
    // downstream of that guard was idempotent, so the same account could be
    // welcomed twice.
    //
    // The claim is also the detector. The browser cannot see whether this
    // route ran (see the comment at the call site in `auth-context.tsx`), so
    // this stamp is the only durable record: a `users` doc carrying an email
    // and no `welcomeEmailSentAt` is a welcome email that was genuinely lost.
    // Distinct from `signupEventCapturedAt`, which agent-service also writes
    // for MCP-first accounts that correctly never get this email.
    const claimed = await claimWelcomeEmail(authResult.userId);
    if (!claimed) {
      return NextResponse.json({ success: true, alreadySent: true });
    }

    try {
      await EmailService.sendWelcomeEmail({
        email,
        displayName: displayName || 'there',
        locale: locale || 'en',
      });

      // Also send admin notification about new signup
      await EmailService.sendNewUserNotification({
        email,
        displayName: displayName || '',
        userId: authResult.userId,
        // Was hardcoded to 'email', which made every signup notification read
        // `Method: email` regardless of provider.
        signupMethod: normalizeAuthMethod(providerId),
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      // Give the claim back. Holding it after a failed send would mark the
      // account as welcomed when it was not, which is the one way this stamp
      // could lie — and it lies in the direction that hides the problem, since
      // the detector reads absence. Released, the account stays visible as
      // unwelcomed and a later call can retry.
      await getAdminDb()
        .collection('users')
        .doc(authResult.userId)
        .update({ welcomeEmailSentAt: FieldValue.delete() })
        .catch(() => {
          // error-reporting: log-only — the throw below is the real report, and
          // failing to undo a stamp must not replace the actual send error with
          // a less useful one.
        });
      throw error;
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    return serverErrorResponse(error, 'api.user.send_welcome_email', {
      body: { error: 'Failed to send welcome email' },
    });
  }
}
