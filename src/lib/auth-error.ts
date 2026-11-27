/**
 * Shared classification for sign-in failures.
 *
 * The sign-in page and the magic-link finish page both catch every failure and
 * show a toast. This module turns that caught error into two things they both
 * need: a stable `reason` for the `sign_in_failed` product event, and a
 * `report` flag that says whether the failure is also our bug and belongs in
 * Error Tracking.
 */

/**
 * Code carried by the allowlist rejection thrown in `auth-context`.
 *
 * A coded error lets every sign-in path translate the rejection through the
 * `login.errors` catalog and tag its event, instead of matching the raw
 * English message text.
 */
export const ALLOWLIST_REJECTED_CODE = 'auth/allowlist-rejected';

/**
 * Code carried by "this magic link opened in a browser that does not know the
 * email": not a failure, the finish page asks for the address. Coded so the
 * page recognises it by `code` rather than `instanceof Error` + message, which
 * on 2026-10-12 let one slip through as `unknown` and filed an `$exception`
 * (a mail scanner opening the link, almost certainly).
 */
export const EMAIL_REQUIRED_CODE = 'auth/email-required';

/** Thrown when an email is not on the environment allowlist (dev/staging). */
export class AllowlistRejectedError extends Error {
  readonly code = ALLOWLIST_REJECTED_CODE;
  constructor() {
    super('Access is restricted to allowed users only');
    this.name = 'AllowlistRejectedError';
  }
}

/**
 * Firebase codes that mean OUR config is wrong, not the user's situation.
 *
 * `auth/network-request-failed` was here and should not have been: Firebase
 * raises it when the user's device is offline or the request to Google was
 * interrupted — a phone on flaky mobile data, or an ad blocker. There is no
 * line of our code anyone would change in response. It still reaches
 * `authAnalytics.failed` as a product event, so the volume stays countable.
 *
 * The two that remain are genuinely ours: `internal-error` is a malformed
 * request we sent (except a blocked Google script, see
 * `GOOGLE_SCRIPT_BLOCKED_REASON`), and `operation-not-allowed` means a provider is switched off
 * in the Firebase console while the button is still on the page — which is
 * exactly the defect behind a dead sign-in button.
 */
const REPORTED_CODES = new Set([
  'auth/internal-error',
  'auth/operation-not-allowed',
]);

/** Read a Firebase error code from `.code`, or parse it from the message. */
export function extractAuthErrorCode(error: unknown): string | null {
  const withCode = error as { code?: string };
  if (typeof withCode?.code === 'string' && withCode.code) {
    return withCode.code;
  }
  if (error instanceof Error) {
    const match = error.message.match(/\(auth\/([^)]+)\)/);
    if (match) return `auth/${match[1]}`;
  }
  return null;
}

/**
 * Reason for an `auth/internal-error` that is really Google's sign-in helper
 * script (apis.google.com/js/api.js) failing to load: an ad or tracker blocker,
 * a privacy browser, or a dropped connection.
 *
 * Firebase's browser `loadJS` rejects a failed `<script>` with
 * `internal-error` and puts the script's error `Event` in `customData`
 * (`platform_browser/index.ts`). Nothing in that is a request of ours, so it is
 * counted, not reported. One visitor hit it twice, 90
 * minutes apart, on /login (#3307).
 */
export const GOOGLE_SCRIPT_BLOCKED_REASON = 'google_script_blocked';

/** True for the `internal-error` Firebase raises when a `<script>` failed to load. */
function isScriptLoadFailure(error: unknown): boolean {
  const data = (error as { customData?: unknown })?.customData;
  if (typeof Event !== 'undefined' && data instanceof Event) return data.type === 'error';
  // Duck-typed for environments without a DOM `Event` (tests, SSR).
  const event = data as { type?: unknown; target?: unknown } | null | undefined;
  return event?.type === 'error' && typeof event?.target === 'object' && event.target !== null;
}

export interface AuthFailure {
  /** Stable event reason: a Firebase code, `allowlist_rejected`, or `unknown`. */
  reason: string;
  /** True when the failure is our bug and belongs in Error Tracking too. */
  report: boolean;
}

/** Classify a caught sign-in error into a product-event reason and a report flag. */
export function classifyAuthFailure(error: unknown): AuthFailure {
  const code = extractAuthErrorCode(error);
  if (code === ALLOWLIST_REJECTED_CODE) {
    return { reason: 'allowlist_rejected', report: false };
  }
  if (code === EMAIL_REQUIRED_CODE) {
    return { reason: 'email_required', report: false };
  }
  if (!code) {
    return { reason: 'unknown', report: true };
  }
  if (code === 'auth/internal-error' && isScriptLoadFailure(error)) {
    return { reason: GOOGLE_SCRIPT_BLOCKED_REASON, report: false };
  }
  return { reason: code, report: REPORTED_CODES.has(code) };
}

/**
 * Reasons that mean the user stopped Google sign-in themselves, or that email
 * would fail the same way. Everything else is the browser or Google failing
 * (`internal-error`, `popup-blocked`, storage blocked, network), and the
 * magic link does not depend on any of that.
 */
const NO_EMAIL_FALLBACK_REASONS = new Set([
  'auth/popup-closed-by-user',
  'auth/cancelled-popup-request',
  'auth/user-cancelled',
  'auth/user-disabled',
  'auth/too-many-requests',
  'allowlist_rejected',
]);

/** True when a failed Google sign-in should point the user at the email link. */
export function suggestsEmailFallback(reason: string): boolean {
  return !NO_EMAIL_FALLBACK_REASONS.has(reason);
}

/** Reasons where the user closed or superseded the Google popup themselves. */
const SELF_ABORTED_REASONS = new Set([
  'auth/popup-closed-by-user',
  'auth/cancelled-popup-request',
  'auth/user-cancelled',
]);

/**
 * What a sign-in form shows after Google sign-in failed:
 * - `none`: the user aborted it, so nothing.
 * - `blocked`: the browser blocked the popup (Mobile Safari, mostly). Say so
 *   and offer a retry, which is a fresh direct tap and usually opens it, plus
 *   the email link.
 * - `email_fallback`: the browser or Google failed; point at the email link.
 * - `error`: email would fail the same way (rate limit, disabled account,
 *   allowlist), so show the error itself.
 */
export type GoogleFailureNotice = 'none' | 'blocked' | 'email_fallback' | 'error';

export function googleFailureNotice(reason: string): GoogleFailureNotice {
  if (SELF_ABORTED_REASONS.has(reason)) return 'none';
  if (reason === 'auth/popup-blocked') return 'blocked';
  return suggestsEmailFallback(reason) ? 'email_fallback' : 'error';
}

/**
 * Reasons that mean the magic link itself is spent: already used, expired, or
 * not a sign-in link at all (the code our own `completeSignInWithEmailLink`
 * throws for that case is `auth/invalid-action-code` too).
 */
const SPENT_LINK_REASONS = new Set([
  'auth/invalid-action-code',
  'auth/expired-action-code',
  'invalid_link',
]);

/**
 * What the finish page does with a link that did not sign the user in.
 *
 * A Firebase sign-in link works once. An `auth/invalid-action-code` failure
 * often comes from someone who has just signed in: they opened the same email again, or a mail
 * app opened the link a second time. They are already signed in, so the dead
 * link sends them on (`continue`) instead of an error. Only someone with no
 * session gets the error with its "send a new link" form (`offer_new_link`).
 *
 * An allowlist rejection (dev only) is `not_allowed`: a fresh link would be
 * refused the same way, so the page says the address can't sign in here and
 * offers no resend (#3269).
 *
 * `auth/invalid-email` is `email_mismatch`: the address given (typed on the
 * confirm step, or remembered by this browser from another request) is not the
 * one the link was sent to. The link is not spent: Firebase compares the
 * address before it consumes the code, so the page asks again (#3532).
 */
export function spentLinkOutcome(
  reason: string,
  signedIn: boolean,
): 'continue' | 'offer_new_link' | 'not_allowed' | 'email_mismatch' {
  if (reason === 'allowlist_rejected') return 'not_allowed';
  if (reason === 'auth/invalid-email') return 'email_mismatch';
  return signedIn && SPENT_LINK_REASONS.has(reason) ? 'continue' : 'offer_new_link';
}
