import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp, FieldValue } from 'firebase-admin/firestore';

const adminDb = getAdminDb();

/**
 * POST /api/user/ai-preference
 *
 * Records whether the user intends to connect an AI at all. Body:
 * `{ optOut: boolean }`.
 *
 * Antwork is AI-first, so Connections leads with the install grid and polls for
 * a client to appear. A user who has no intention of connecting one had no way
 * to say so, which left that section listening indefinitely and the page
 * claiming Antwork "needs two things" when it only needs one.
 *
 * Stores a timestamp rather than a boolean so absence keeps its meaning —
 * "hasn't said" is distinct from "will use one", and only the former should
 * leave the section in its default waiting state. Opting back in deletes the
 * field rather than writing `false`, so the two states stay one value.
 *
 * Deliberately not folded into /api/user/onboarding: that endpoint is
 * idempotent by design and refuses to write twice, which is right for a
 * one-time funnel stamp and wrong for a preference the user can toggle.
 */
export async function POST(request: NextRequest) {
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    const userId = authResult.userId;

    const body = await request.json().catch(() => {
      // error-reporting: log-only — a malformed body means "no opt-out", which
      // is the safe default: the section keeps waiting rather than silently
      // hiding itself.
      return {};
    });
    const optOut = body?.optOut === true;

    await adminDb
      .collection('users')
      .doc(userId)
      .set(
        {
          uid: userId,
          aiOptOutAt: optOut
            ? Timestamp.now()
            : FieldValue.delete(),
          updatedAt: Timestamp.now(),
        },
        { merge: true }
      );

    return NextResponse.json({ success: true, optOut });
  } catch (error) {
    return serverErrorResponse(error, 'api.user.ai_preference', {
      body: { error: 'Failed to save AI preference' },
    });
  }
}
