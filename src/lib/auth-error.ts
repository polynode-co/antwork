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

/** Thrown when an email is not on the environment allowlist (dev/staging). */
export class AllowlistRejectedError extends Error {
  readonly code = ALLOWLIST_REJECTED_CODE;
  constructor() {
    super('Access is restricted to allowed users only');
    this.name = 'AllowlistRejectedError';
  }
}

/**
 * Firebase codes that mean our own config or the network failed, not the user.
 * Per the repo's error tiers these also go to Error Tracking as `$exception`s.
 */
const REPORTED_CODES = new Set([
  'auth/network-request-failed',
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
  if (!code) {
    return { reason: 'unknown', report: true };
  }
  return { reason: code, report: REPORTED_CODES.has(code) };
}
