import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { billingOffNotFound } from '@/lib/billing/billing-off-route';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { parseReviewLink, reviewBonusSites } from '@/lib/billing/review-bonus';
import { grantReviewBonus } from '@/lib/billing/review-bonus-server';

const REFUSALS = {
  not_in_trial: 'The review bonus is for an account in its trial',
  too_early: 'The review bonus opens a little later in the trial',
  no_published_post: 'Publish a post first, then leave your review',
  already_granted: 'This account has already had its review bonus',
} as const;

/**
 * "I left my review" for an external review site. Body: `{ site, link? }`,
 * where `site` is an id from `REVIEW_BONUS_SITES` and `link` the review's
 * URL, if the user gives it. Self-reported: the sites have no API to check a
 * review, so the link is kept for the admin list. Answers `{ trialEndsAt }`,
 * or a 409 whose `code` says why not.
 *
 * The in-app testimonial grants the bonus itself (`/api/testimonials`).
 */
export async function POST(request: NextRequest) {
  const off = billingOffNotFound();
  if (off) return off;
  let userId: string | undefined;
  try {
    const authResult = await verifyAuthOrRespond(request, { checkRevoked: true });
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;

    const body = (await request.json().catch(
      // error-reporting: log-only — a missing body is refused below as no site.
      () => null
    )) as { site?: unknown; link?: unknown } | null;
    const site = reviewBonusSites().find((entry) => entry.id === body?.site);
    if (!site) {
      return NextResponse.json({ error: 'Choose where you left your review', code: 'invalid_site' }, { status: 400 });
    }
    const link = parseReviewLink(body?.link);
    if (link === undefined) {
      return NextResponse.json({ error: 'That link is not a web address', code: 'invalid_link' }, { status: 400 });
    }

    const result = await grantReviewBonus(userId, { site: site.id, link });
    if (!result.ok) {
      return NextResponse.json({ error: REFUSALS[result.reason], code: result.reason }, { status: 409 });
    }
    return NextResponse.json({ trialEndsAt: new Date(result.trialEndsAt).toISOString() });
  } catch (error) {
    return serverErrorResponse(error, 'api.billing.review_bonus', { distinctId: userId });
  }
}
