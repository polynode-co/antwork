import { NextRequest, NextResponse } from 'next/server';
import { reportServerError } from '@/lib/server-error-reporting';
import { assertVerifiedEmail, getAdminAuth, getAdminDb } from './firebase-admin';
import { resolveBillingModel } from '@/lib/billing/billing-model';
import { PAST_DUE_GRACE_DAYS } from '@/lib/billing/past-due';
import { SESSION_HEADER, SESSION_REVOKED, isRevokedSessionError } from '@/lib/session-revoked';
import type { DecodedIdToken } from 'firebase-admin/auth';

export interface AuthResult {
  userId: string;
  decodedToken: DecodedIdToken;
}

export interface VerifyAuthOptions {
  /**
   * Also refuse an ID token whose session was ended after it was issued
   * ("Sign out everywhere", a disabled or deleted account). An ID token stays
   * valid for up to an hour on its signature alone, so without this a signed
   * out browser keeps working until then. The check is a network call to
   * Firebase Auth on every request, which is why only the sensitive routes
   * ask for it (billing, account and security settings, connecting and
   * disconnecting social accounts, API keys, workspace members);
   * `test/unit/sensitive-routes-check-revoked.test.ts` holds the list.
   */
  checkRevoked?: boolean;
}

export interface SubscriptionAccessResult {
  hasAccess: boolean;
  reason?: string;
  subscriptionStatus?: string;
}

/**
 * Verify Firebase authentication token from request
 * Extracts token from Authorization header and verifies it
 * 
 * @param request - Next.js request object
 * @param options - `checkRevoked` for the sensitive routes
 * @returns AuthResult with userId and decodedToken
 * @throws Returns NextResponse with 401 status if authentication fails
 */
export async function verifyAuth(request: NextRequest, options: VerifyAuthOptions = {}): Promise<AuthResult> {
  // Get the authorization header
  const authHeader = request.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new Error('UNAUTHORIZED_NO_TOKEN');
  }

  const token = authHeader.split('Bearer ')[1];
  
  // Verify the Firebase token
  try {
    const adminAuth = getAdminAuth();
    // Unverified email → 401, same as a bad token. See `assertVerifiedEmail`.
    const decodedToken = assertVerifiedEmail(
      await adminAuth.verifyIdToken(token, options.checkRevoked === true)
    );
    
    return {
      userId: decodedToken.uid,
      decodedToken,
    };
  } catch (error) {
    if (options.checkRevoked && isRevokedSessionError(error)) {
      throw new Error('UNAUTHORIZED_SESSION_REVOKED');
    }
    console.error('Token verification error:', error);
    throw new Error('UNAUTHORIZED_INVALID_TOKEN');
  }
}

/**
 * Verify authentication and return error response if failed
 * Helper function that wraps verifyAuth and returns proper NextResponse on error
 * 
 * @param request - Next.js request object
 * @param options - `checkRevoked` for the sensitive routes
 * @returns AuthResult if successful, or NextResponse with error if failed
 */
export async function verifyAuthOrRespond(
  request: NextRequest,
  options: VerifyAuthOptions = {}
): Promise<AuthResult | NextResponse> {
  try {
    return await verifyAuth(request, options);
  } catch (error) {
    // error-reporting: log-only — an invalid or unrefreshable token is a product
    // outcome — the account is flagged for reconnection, not a defect here
    if (error instanceof Error) {
      if (error.message === 'UNAUTHORIZED_SESSION_REVOKED') {
        // The header is what the browser acts on (`installRevokedSessionSignOut`):
        // it signs out, and the auth guard sends the person to sign in.
        return NextResponse.json(
          { error: 'Unauthorized - Signed out', code: SESSION_REVOKED },
          { status: 401, headers: { [SESSION_HEADER]: SESSION_REVOKED } }
        );
      }
      if (error.message === 'UNAUTHORIZED_NO_TOKEN') {
        return NextResponse.json(
          { error: 'Unauthorized - No token provided' },
          { status: 401 }
        );
      }
      if (error.message === 'UNAUTHORIZED_INVALID_TOKEN') {
        return NextResponse.json(
          { error: 'Unauthorized - Invalid token' },
          { status: 401 }
        );
      }
    }
    
    return NextResponse.json(
      { error: 'Unauthorized - Authentication failed' },
      { status: 401 }
    );
  }
}

/**
 * Verify user has active subscription access
 * Checks subscription status and grace period for past_due subscriptions
 * 
 * @param userId - Firebase user ID
 * @param options - Configuration options
 * @returns SubscriptionAccessResult with access decision and reason
 */
export async function verifySubscriptionAccess(
  userId: string,
  options?: { 
    allowPastDueGracePeriod?: boolean;
    gracePeriodDays?: number;
  }
): Promise<SubscriptionAccessResult> {
  const gracePeriodDays = options?.gracePeriodDays ?? PAST_DUE_GRACE_DAYS;
  const allowGracePeriod = options?.allowPastDueGracePeriod !== false;

  try {
    const adminDb = getAdminDb();
    const userDoc = await adminDb.collection('users').doc(userId).get();

    if (!userDoc.exists) {
      return {
        hasAccess: false,
        reason: 'User not found',
      };
    }

    const userData = userDoc.data();
    const subscriptionStatus = userData?.subscriptionStatus as string | undefined;

    // Only the legacy Free/Pro world needs a live subscription to use these
    // routes. On per-account (`usage`) and the plans (`plans`) a lapsed or
    // absent subscription just means the free tier, whose limits are enforced
    // where they apply (account allowance, post quota, storage). After the
    // plans migration every user is on `plans`, and this gate was
    // refusing media uploads to the users whose old subscription was canceled.
    const model = resolveBillingModel(
      userData?.billingModel,
      userDoc.createTime ? userDoc.createTime.toMillis() : null
    );
    if (model !== 'legacy') {
      return { hasAccess: true, subscriptionStatus };
    }

    // Allow active and trialing subscriptions
    if (subscriptionStatus === 'active' || subscriptionStatus === 'trialing') {
      return {
        hasAccess: true,
        subscriptionStatus,
      };
    }

    // Handle past_due with grace period
    if (subscriptionStatus === 'past_due' && allowGracePeriod) {
      const pastDueSince = userData?.subscriptionPastDueSince;
      
      if (pastDueSince) {
        // Convert Firestore timestamp to Date
        let pastDueDate: Date;
        if (typeof pastDueSince === 'object' && 'toDate' in pastDueSince) {
          pastDueDate = (pastDueSince as { toDate: () => Date }).toDate();
        } else {
          pastDueDate = new Date(pastDueSince as string | number);
        }

        const daysSincePastDue = Math.floor(
          (Date.now() - pastDueDate.getTime()) / (1000 * 60 * 60 * 24)
        );

        if (daysSincePastDue <= gracePeriodDays) {
          return {
            hasAccess: true,
            subscriptionStatus,
            reason: `Grace period: ${gracePeriodDays - daysSincePastDue} days remaining`,
          };
        }

        return {
          hasAccess: false,
          subscriptionStatus,
          reason: `Grace period expired (${daysSincePastDue} days past due)`,
        };
      }

      // If no timestamp, deny access
      return {
        hasAccess: false,
        subscriptionStatus,
        reason: 'Payment past due',
      };
    }

    // Deny access for all other statuses
    return {
      hasAccess: false,
      subscriptionStatus: subscriptionStatus || 'none',
      reason: `Subscription status: ${subscriptionStatus || 'none'}`,
    };
  } catch (error) {
    // Reported: the fallback DENIES access, so a Firestore blip locks a paying
    // user out of a feature and the only trace is a log line.
    await reportServerError(error, 'auth.verify_subscription_access');
    return {
      hasAccess: false,
      reason: 'Error checking subscription status',
    };
  }
}

/**
 * Verify both authentication and subscription access
 * Combines verifyAuth and verifySubscriptionAccess into a single call
 * 
 * @param request - Next.js request object
 * @param options - Subscription verification options
 * @returns AuthResult if successful, or NextResponse with error if failed
 */
export async function verifyAuthAndSubscription(
  request: NextRequest,
  options?: VerifyAuthOptions & {
    allowPastDueGracePeriod?: boolean;
    gracePeriodDays?: number;
  }
): Promise<AuthResult | NextResponse> {
  // First verify authentication
  const authResult = await verifyAuthOrRespond(request, { checkRevoked: options?.checkRevoked });
  
  // If authentication failed, return the error response
  if (authResult instanceof NextResponse) {
    return authResult;
  }

  // Then verify subscription access
  const subscriptionAccess = await verifySubscriptionAccess(
    authResult.userId,
    options
  );

  if (!subscriptionAccess.hasAccess) {
    console.log(
      `[API] Subscription access denied for user ${authResult.userId}: ${subscriptionAccess.reason}`
    );
    
    return NextResponse.json(
      {
        error: 'Subscription required',
        message: 'Your subscription is not active. Please update your payment method or contact support.',
        subscriptionStatus: subscriptionAccess.subscriptionStatus,
        reason: subscriptionAccess.reason,
      },
      { status: 403 }
    );
  }

  // Log grace period access
  if (subscriptionAccess.reason?.includes('Grace period')) {
    console.log(
      `[API] User ${authResult.userId} accessing with grace period: ${subscriptionAccess.reason}`
    );
  }

  return authResult;
}
