import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import {
  parsePartialQuestionnaireAnswers,
  parseQuestionnaireAnswers,
  type QuestionnaireAnswers,
} from '@/lib/onboarding-questionnaire';

const adminDb = getAdminDb();

/**
 * POST /api/user/onboarding
 *
 * Closes out the onboarding questionnaire. Body: `{ outcome: 'skipped' }`, or
 * `{ outcome: 'completed', answers }` with the three answers — see
 * `src/lib/onboarding-questionnaire.ts` for the shape and the allowed values.
 *
 * Stamps `onboardingCompletedAt` so the questionnaire never shows again, and
 * emits `onboarding_finished` from here rather than the browser: the project
 * already lost `social_account_connected` and `sign_up` to browser-side
 * capture, and these answers are the only self-reported acquisition data we
 * have. They are set on the PostHog person too, which is where they live —
 * nothing is written to Firestore but the stamp.
 *
 * `onboarding_finished` meant "connected an AI and an account" until
 * 2026-09-24. From then it means "answered or skipped the questionnaire".
 */
export async function POST(request: NextRequest) {
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    const userId = authResult.userId;

    const body = await request.json().catch(() => {
      // error-reporting: log-only — a malformed body is answered with the 400
      // below, and there is nothing further to learn from it.
      return {};
    });

    const skipped = body?.outcome === 'skipped';
    // A skip still carries whatever was answered before it. It used to carry
    // nothing, so a "Google search" picked on question one was lost the moment
    // the person skipped question two.
    const answers: Partial<QuestionnaireAnswers> | null = skipped
      ? parsePartialQuestionnaireAnswers(body?.answers)
      : parseQuestionnaireAnswers(body?.answers);
    if (!answers) {
      return NextResponse.json({ error: 'Invalid answers' }, { status: 400 });
    }

    const userRef = adminDb.collection('users').doc(userId);
    const existing = (await userRef.get()).data();

    // Idempotent: a double submit, or a second tab, must not move the date or
    // emit a second event for the same account.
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

    // Only the questions that were answered. A skipped question is absent,
    // never null, so it cannot overwrite anything on the person.
    const properties = {
      ...(answers.foundVia ? { found_via: answers.foundVia } : {}),
      ...(answers.foundViaOther ? { found_via_other: answers.foundViaOther } : {}),
      ...(answers.aiTools ? { ai_tools: answers.aiTools } : {}),
      ...(answers.aiToolsOther ? { ai_tools_other: answers.aiToolsOther } : {}),
      ...(answers.activeSocials ? { active_socials: answers.activeSocials } : {}),
      ...(answers.activeSocialsOther ? { active_socials_other: answers.activeSocialsOther } : {}),
    };

    // `setOnce` for the source: how someone found us does not change, and a
    // later answer (from a second account on the same person) must not
    // overwrite the first. The other two do change, so they are `set`.
    const setOnce = {
      ...(answers.foundVia ? { found_via: answers.foundVia } : {}),
      ...(answers.foundViaOther ? { found_via_other: answers.foundViaOther } : {}),
    };
    const set = {
      ...(answers.aiTools ? { ai_tools: answers.aiTools } : {}),
      ...(answers.activeSocials ? { active_socials: answers.activeSocials } : {}),
      ...(answers.aiToolsOther ? { ai_tools_other: answers.aiToolsOther } : {}),
      ...(answers.activeSocialsOther ? { active_socials_other: answers.activeSocialsOther } : {}),
    };
    const personProps =
      Object.keys(setOnce).length || Object.keys(set).length
        ? {
            ...(Object.keys(setOnce).length ? { setOnce } : {}),
            ...(Object.keys(set).length ? { set } : {}),
          }
        : undefined;

    await captureServer(
      userId,
      EVENTS.ONBOARDING_FINISHED,
      { outcome: skipped ? 'skipped' : 'completed', ...properties },
      personProps
    );

    return NextResponse.json({ success: true, outcome: skipped ? 'skipped' : 'completed' });
  } catch (error) {
    return serverErrorResponse(error, 'api.user.onboarding', {
      body: { error: 'Failed to record onboarding' },
    });
  }
}
