/**
 * A mark that a Google sign-in is under way, so a page that loads afresh can
 * tell it never finished (#3356).
 *
 * On iPhone Safari, and in the Safari views apps such as ChatGPT open links
 * in, some Google sign-ins end with neither success nor error: the page loads
 * again, still signed out, and showed the same buttons with no word about what
 * happened. The popup's opener is gone, so no code of ours is left to report
 * it. The sign-in pages set this mark before opening the popup and clear it
 * on any outcome; a sign-in page that loads and finds it still set knows the
 * last attempt was cut off, and says what to do next.
 *
 * localStorage, not sessionStorage: the reload can come in a new window
 * (an app reopening its link), which starts a fresh session store.
 */

import { externalBrowserUrl, withBrowserHandoffFlag } from '@/lib/in-app-browser';

const KEY = 'antwork_google_attempt';

/** The notice's own reason, beside the Firebase codes a sign-in form keeps. */
export const UNFINISHED = 'unfinished';

/** Older than this, a mark says nothing about the page now loading. */
export const UNFINISHED_ATTEMPT_WINDOW_MS = 10 * 60 * 1000;

function store(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    // error-reporting: log-only — storage can be denied (private modes, some
    // WebViews); without it the page simply never shows the notice.
    return null;
  }
}

// The mark this page load set, if any: a sign-in form that remounts while its
// own popup is still open must not call that attempt unfinished.
let ownMark: string | null = null;

/** Call just before opening the Google popup. */
export function markGoogleAttempt(now = Date.now()): void {
  ownMark = String(now);
  try {
    store()?.setItem(KEY, String(now));
  } catch {
    // error-reporting: log-only — a full or denied store loses only the notice.
  }
}

/** Call once the attempt has an outcome, success or failure. */
export function clearGoogleAttempt(): void {
  ownMark = null;
  try {
    store()?.removeItem(KEY);
  } catch {
    // error-reporting: log-only — see markGoogleAttempt.
  }
}

/**
 * Reads and clears the mark. Returns how many seconds ago the unfinished
 * attempt started, or null when there is none worth mentioning (absent,
 * unreadable, from the future, or older than the window).
 */
export function takeUnfinishedGoogleAttempt(now = Date.now()): { secondsAgo: number } | null {
  let raw: string | null = null;
  try {
    raw = store()?.getItem(KEY) ?? null;
  } catch {
    // error-reporting: log-only — see markGoogleAttempt.
    return null;
  }
  if (raw === null || raw === ownMark) return null;
  clearGoogleAttempt();
  const at = Number(raw);
  if (!Number.isFinite(at)) return null;
  const age = now - at;
  if (age < 0 || age > UNFINISHED_ATTEMPT_WINDOW_MS) return null;
  return { secondsAgo: Math.round(age / 1000) };
}

/**
 * Reopens this page in Safari (iOS 17+ routes `x-safari-https://` there),
 * marked as a browser handoff so the page that opens does not offer it again.
 * The visit shows in analytics as a page view carrying `handoff=browser`.
 */
export function openInSafari(): void {
  const url = externalBrowserUrl(withBrowserHandoffFlag(window.location.href, true));
  if (url) window.location.href = url;
}
