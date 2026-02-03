import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { SubscriptionService } from '@/services/subscription-service';
import { validateStripeCustomerId } from '@/lib/stripe-helpers';
import crypto from 'crypto';

export const dynamic = 'force-dynamic';

/**
 * Verify admin authentication using ADMIN_API_TOKEN.
 * Accepts token via x-admin-token header or Authorization Bearer header.
 */
function verifyAdminAuth(request: NextRequest): boolean {
  const adminToken = process.env.ADMIN_API_TOKEN;

  if (!adminToken) {
    console.error('[repair-subscription] ADMIN_API_TOKEN not configured');
    return false;
  }

  const headerToken = request.headers.get('x-admin-token');
  const authHeader = request.headers.get('authorization');
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : null;

  const providedToken = headerToken || bearerToken;

  if (!providedToken) {
    return false;
  }

  // Constant-time comparison to prevent timing attacks
  if (providedToken.length !== adminToken.length) {
    return false;
  }
  return crypto.timingSafeEqual(
    Buffer.from(providedToken),
    Buffer.from(adminToken)
  );
}

/**
 * POST /api/admin/repair-subscription
 *
 * Manually trigger subscription sync from Stripe to Firestore for a given user.
 * Optionally accepts a stripeCustomerId to set on the user doc before syncing.
 *
 * Body: { userId: string, stripeCustomerId?: string }
 * Auth: ADMIN_API_TOKEN via x-admin-token or Authorization Bearer header
 */
export async function POST(request: NextRequest) {
  if (!verifyAdminAuth(request)) {
    const adminToken = process.env.ADMIN_API_TOKEN;
    if (!adminToken) {
      return NextResponse.json(
        {
          error: 'Unauthorized - Admin API token not configured',
          message: 'ADMIN_API_TOKEN environment variable must be set',
        },
        { status: 401 }
      );
    }
    return NextResponse.json(
      {
        error: 'Unauthorized - Invalid or missing admin token',
        message: 'Include x-admin-token header or Authorization Bearer token',
      },
      { status: 401 }
    );
  }

  try {
    const body = await request.json();
    const { userId, stripeCustomerId } = body as { userId?: string; stripeCustomerId?: string };

    if (!userId || typeof userId !== 'string') {
      return NextResponse.json(
        { error: 'userId is required and must be a string' },
        { status: 400 }
      );
    }

    // If stripeCustomerId is provided, validate and set it on the user doc first
    if (stripeCustomerId) {
      const validatedId = validateStripeCustomerId(stripeCustomerId);
      if (!validatedId) {
        return NextResponse.json(
          { error: `Invalid stripeCustomerId format: ${stripeCustomerId}` },
          { status: 400 }
        );
      }

      const db = getAdminDb();
      await db.collection('users').doc(userId).set(
        { stripeCustomerId: validatedId },
        { merge: true }
      );
    }

    const subscription = await SubscriptionService.syncSubscriptionFromStripe(userId);

    if (subscription) {
      return NextResponse.json({
        success: true,
        message: `Subscription synced for user ${userId}`,
        subscription,
      });
    }

    return NextResponse.json({
      success: false,
      message: `No active/trialing subscription found in Stripe for user ${userId}`,
    }, { status: 404 });

  } catch (error) {
    console.error('[repair-subscription] Error:', error);
    return NextResponse.json(
      { error: 'Failed to repair subscription', details: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
