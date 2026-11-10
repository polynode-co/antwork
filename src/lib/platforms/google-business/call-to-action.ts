/**
 * A Business Profile post's call-to-action button: `callToAction {actionType,
 * url}` on `localPosts` (Google's v4 reference). Stored per account in
 * `platformMetadata` as two settings from the `postSettings` table:
 * `callToAction` (lowercase action) and `callToActionUrl`.
 *
 * Every action but `call` opens a web page, so it needs the link; `call`
 * dials the profile's phone number and Google wants no url with it. A link
 * with no action reads as "Learn more", the button people mean by "add a link".
 * The composer, the dispatch guard (`post-readiness.ts`) and the publisher all
 * read this one function, so a button that cannot go out is refused before
 * the post is scheduled, not by Google at publish.
 */

export const GOOGLE_BUSINESS_CTA_ACTIONS = ['learn_more', 'book', 'order', 'shop', 'sign_up', 'call'] as const;
export type GoogleBusinessCtaAction = (typeof GOOGLE_BUSINESS_CTA_ACTIONS)[number];

export const GOOGLE_BUSINESS_CTA_URL_MAX = 2048;

export type GoogleBusinessCallToAction = { actionType: string; url?: string };

export type GoogleBusinessCtaVerdict =
  | { callToAction: GoogleBusinessCallToAction | null; problem?: undefined }
  | { callToAction?: undefined; problem: { code: 'call_to_action_url_required' | 'call_to_action_invalid'; message: string } };

export function isCtaUrl(value: string): boolean {
  if (!value || value.length > GOOGLE_BUSINESS_CTA_URL_MAX) return false;
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.hostname.includes('.');
  } catch {
    // error-reporting: log-only — not a URL is the answer, not a failure.
    return false;
  }
}

function isAction(value: string): value is GoogleBusinessCtaAction {
  return (GOOGLE_BUSINESS_CTA_ACTIONS as readonly string[]).includes(value);
}

/** The button this post's settings make, or why it cannot go out. Null: no button. */
export function googleBusinessCallToAction(settings: unknown): GoogleBusinessCtaVerdict {
  const s = settings && typeof settings === 'object' ? (settings as Record<string, unknown>) : {};
  const rawAction = typeof s.callToAction === 'string' ? s.callToAction.trim().toLowerCase() : '';
  const url = typeof s.callToActionUrl === 'string' ? s.callToActionUrl.trim() : '';
  if (!rawAction && !url) return { callToAction: null };
  const action = rawAction || 'learn_more';
  if (!isAction(action)) {
    return {
      problem: {
        code: 'call_to_action_invalid',
        message: `The Google Business Profile button must be one of: ${GOOGLE_BUSINESS_CTA_ACTIONS.join(', ')}.`,
      },
    };
  }
  // Google wants no link on a Call button: it dials the profile's number.
  if (action === 'call') return { callToAction: { actionType: 'CALL' } };
  if (!url) {
    return {
      problem: {
        code: 'call_to_action_url_required',
        message: `The Google Business Profile "${action.replace('_', ' ')}" button needs the web address it opens (callToActionUrl).`,
      },
    };
  }
  if (!isCtaUrl(url)) {
    return {
      problem: {
        code: 'call_to_action_invalid',
        message: 'The Google Business Profile button link must be a full web address starting with https://.',
      },
    };
  }
  return { callToAction: { actionType: action.toUpperCase(), url } };
}
