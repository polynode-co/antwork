import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';

const adminDb = getAdminDb();

type Outcome = 'completed' | 'skipped';
const OUTCOMES: readonly Outcome[] = ['completed', 'skipped'];

/**
 * POST /api/user/onboarding
 *
 * Closes out the post-signup setup sequence. Body: { outcome, stepsDone,
 * stepsSkipped }.
 *
 * Stamps `onboardingCompletedAt` so the sequence never shows again, and emits
 * the analytics event from here rather than the browser: this is the step that
 * decides whether a signup ever becomes a user, and the browser is the least
 * reliable place to measure it — the project already lost `social_account_
 * connected` and `sign_up` to that exact mistake.
 */
export async function POST(request: NextRequest) {
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    const userId = authResult.userId;

    const body = await request.json().catch(() => {
      // error-reporting: log-only — a missing or malformed body is not worth
      // failing the call over. Every field below has a safe default, and the
      // point of the request is the durable stamp, not its payload.
      return {};
    });
    const outcome: Outcome = OUTCOMES.includes(body?.outcome) ? body.outcome : 'skipped';
    const stepsDone: string[] = Array.isArray(body?.stepsDone) ? body.stepsDone.slice(0, 8) : [];
    const stepsSkipped: string[] = Array.isArray(body?.stepsSkipped)
      ? body.stepsSkipped.slice(0, 8)
      : [];

    const userRef = adminDb.collection('users').doc(userId);
    const existing = (await userRef.get()).data();

    // Idempotent: the sequence can be closed from more than one place (finish,
    // skip, or navigating away), so only the first one counts. Re-stamping
    // would move the date and emit a second event for the same signup.
    if (existing?.onboardingCompletedAt) {
      return NextResponse.json({ success: true, alreadyRecorded: true });
    }

    await userRef.set(
      {
        uid: userId,
        onboardingCompletedAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      },
      { merge: true }
    );

    await captureServer(userId, EVENTS.ONBOARDING_FINISHED, {
      outcome,
      steps_done: stepsDone,
      steps_skipped: stepsSkipped,
      steps_done_count: stepsDone.length,
    });

    return NextResponse.json({ success: true, outcome });
  } catch (error) {
    return serverErrorResponse(error, 'api.user.onboarding', {
      body: { error: 'Failed to record onboarding' },
    });
  }
}
