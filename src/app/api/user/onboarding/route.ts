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
import {
  answerEventValue,
  isFlowStep,
  parseFlowProgress,
  type FlowAnswers,
  type FlowStep,
} from '@/lib/web-onboarding';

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
 *
 * `{ outcome: 'found_via', answers: { foundVia, foundViaOther? } }` records
 * only the source, from the MCP consent screen. Someone who signs up inside
 * Claude or ChatGPT may never open Connections, so the questionnaire never
 * reaches them; this is their one chance to say where they heard of us. It
 * stamps `foundViaAnsweredAt`, not `onboardingCompletedAt`, so the other two
 * questions still show if they do open the app, without asking this one again.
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

    const userRef = adminDb.collection('users').doc(userId);

    if (body?.outcome === 'found_via') {
      const partial = parsePartialQuestionnaireAnswers(body?.answers);
      if (!partial?.foundVia) {
        return NextResponse.json({ error: 'Invalid answers' }, { status: 400 });
      }
      const existing = (await userRef.get()).data();
      if (existing?.foundViaAnsweredAt || existing?.onboardingCompletedAt) {
        return NextResponse.json({ success: true, alreadyRecorded: true });
      }
      await userRef.set(
        { uid: userId, foundViaAnsweredAt: Timestamp.now(), updatedAt: Timestamp.now() },
        { merge: true }
      );
      const source = {
        found_via: partial.foundVia,
        ...(partial.foundViaOther ? { found_via_other: partial.foundViaOther } : {}),
      };
      await captureServer(
        userId,
        EVENTS.FOUND_VIA_ANSWERED,
        { ...source, answered_on: 'mcp_consent' },
        { setOnce: source }
      );
      return NextResponse.json({ success: true, outcome: 'found_via' });
    }

    if (body?.flow === 'v2') {
      return await webOnboarding(userRef, userId, body);
    }

    const skipped = body?.outcome === 'skipped';
    // A skip still carries whatever was answered before it. It used to carry
    // nothing, so a "Google search" picked on question one was lost the moment
    // the person skipped question two.
    const existing = (await userRef.get()).data();
    // Answered on the consent screen already, so the form leaves the question
    // out and a completed submission arrives without it.
    const sourceAlreadyAnswered = Boolean(existing?.foundViaAnsweredAt);
    const answers: Partial<QuestionnaireAnswers> | null = skipped
      ? parsePartialQuestionnaireAnswers(body?.answers)
      : sourceAlreadyAnswered
        ? completedWithoutSource(body?.answers)
        : parseQuestionnaireAnswers(body?.answers);
    if (!answers) {
      return NextResponse.json({ error: 'Invalid answers' }, { status: 400 });
    }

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

type UserRef = FirebaseFirestore.DocumentReference;

/**
 * Web onboarding v2 (`flow: 'v2'`, `src/lib/web-onboarding.ts`).
 *
 * - `outcome: 'progress'`, `{ progress, saved? }`: the page reached and the
 *   answers so far, kept on the user document as `onboardingFlow` so the flow
 *   resumes there on any device. `saved` names the page whose answer was just
 *   given: that answer goes to PostHog as `onboarding_answer_saved` and onto
 *   the person. Never stamps the flow finished.
 * - `outcome: 'completed' | 'skipped'`: the flow's end, the same stamp and
 *   `onboarding_finished` as the questionnaire's, with `flow: 'v2'` and the
 *   page it ended on. Idempotent like the questionnaire's.
 */
async function webOnboarding(userRef: UserRef, userId: string, body: Record<string, unknown>) {
  const progress = parseFlowProgress(body.progress);

  if (body.outcome === 'progress') {
    if (!progress) {
      return NextResponse.json({ error: 'Invalid progress' }, { status: 400 });
    }
    await userRef.set(
      { uid: userId, onboardingFlow: progress, updatedAt: Timestamp.now() },
      { merge: true }
    );
    const saved = isFlowStep(body.saved) ? body.saved : null;
    const value = saved ? answerEventValue(saved, progress.answers) : null;
    if (saved && value) {
      await captureServer(
        userId,
        EVENTS.ONBOARDING_ANSWER_SAVED,
        { flow: 'v2', step: saved, ...value },
        flowPersonProps(saved, progress.answers)
      );
    }
    return NextResponse.json({ success: true, outcome: 'progress' });
  }

  if (body.outcome !== 'completed' && body.outcome !== 'skipped') {
    return NextResponse.json({ error: 'Invalid outcome' }, { status: 400 });
  }
  const existing = (await userRef.get()).data();
  if (existing?.onboardingCompletedAt) {
    return NextResponse.json({ success: true, alreadyRecorded: true });
  }
  await userRef.set(
    {
      uid: userId,
      onboardingCompletedAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
      ...(progress ? { onboardingFlow: progress } : {}),
    },
    { merge: true }
  );
  const answers = progress?.answers ?? {};
  await captureServer(userId, EVENTS.ONBOARDING_FINISHED, {
    outcome: body.outcome,
    flow: 'v2',
    ended_on: progress?.step ?? null,
    ...(answers.foundVia ? { found_via: answers.foundVia } : {}),
    ...(answers.ai ? { ai_tools: [answers.ai] } : {}),
    ...(answers.networks ? { active_socials: answers.networks } : {}),
  });
  return NextResponse.json({ success: true, outcome: body.outcome });
}

/**
 * The person properties one answer sets. The source is `setOnce`, as in the
 * questionnaire; the rest change, so they are `set`. The questionnaire's
 * `ai_tools` and `active_socials` keep their names, so one breakdown covers both
 * flows.
 */
function flowPersonProps(step: FlowStep, answers: FlowAnswers) {
  switch (step) {
    case 'found_via':
      return answers.foundVia
        ? {
            setOnce: {
              found_via: answers.foundVia,
              ...(answers.foundViaOther ? { found_via_other: answers.foundViaOther } : {}),
            },
          }
        : undefined;
    case 'about':
      // A list: business, personal or both.
      return answers.kinds?.length ? { set: { account_kinds: answers.kinds } } : undefined;
    case 'networks':
      return answers.networks ? { set: { active_socials: answers.networks } } : undefined;
    case 'ai':
      return answers.ai ? { set: { ai_tools: [answers.ai] } } : undefined;
    case 'cadence':
      return answers.postsPerWeek ? { set: { posts_per_week: answers.postsPerWeek } } : undefined;
    default:
      return undefined;
  }
}

/** A completed form that skipped the source question: the other two required. */
function completedWithoutSource(input: unknown): Partial<QuestionnaireAnswers> | null {
  const partial = parsePartialQuestionnaireAnswers(input);
  if (!partial?.aiTools || !partial.activeSocials) return null;
  return partial;
}
