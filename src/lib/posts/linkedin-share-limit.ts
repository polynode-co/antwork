/**
 * The words for a LinkedIn post refused for the member's daily share limit
 * (`isLinkedInShareLimit`, #3309). The first refusal holds the post and
 * sends it again once, a day later (`linkedInShareLimitStep`, #3628); the
 * advice says when. A second refusal is final, and says what is left to do.
 */

/** "2026-12-01 09:14 UTC". */
function utcStamp(at: Date): string {
  const iso = at.toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

/** The advice on a held post: why, that nothing is broken, and when it goes out. */
export function linkedInShareLimitWaitAdvice(retryAfter: Date): string {
  return (
    'LinkedIn limits how many posts a member without a verified profile can share in a day, and this account has reached it. ' +
    `Your connection is fine, and there is nothing to do: Antwork sends this post again on its own, once, within an hour after ${utcStamp(retryAfter)}. ` +
    'Until then you can still reschedule, edit or delete it. Verifying your profile on LinkedIn can raise the limit.'
  );
}

/** The advice once the held send was refused too: no further retry. */
export const LINKEDIN_SHARE_LIMIT_RETRIED_ADVICE =
  "LinkedIn refused this post again for its daily share limit, after Antwork waited a day and sent it a second time, so Antwork will not send it again on its own. " +
  'Your connection is fine. Schedule it for another day and space your LinkedIn posts out. Verifying your profile on LinkedIn can raise the limit.';
