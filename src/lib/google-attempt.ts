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

import { externalBrowserUrl, getDefaultBrowser, withBrowserHandoffFlag } from '@/lib/in-app-browser';

const KEY = 'antwork_google_attempt';
// `<count>:<epoch ms of the latest>`: unfinished attempts in a row, reset by
// any outcome. "Try Google again" after one on iPhone can end in the
// same reload (#3409), so from the second the pages stop leading with it.
const STREAK_KEY = 'antwork_google_unfinished';

/** Unfinished attempts in a row on iPhone/iPad after which Google is no longer offered first. */
export const STALLED_AFTER = 2;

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

function removeMark(): void {
  ownMark = null;
  try {
    store()?.removeItem(KEY);
  } catch {
    // error-reporting: log-only — see markGoogleAttempt.
  }
}

/** Call once the attempt has an outcome, success or failure, or the visitor is signed in. */
export function clearGoogleAttempt(): void {
  removeMark();
  try {
    store()?.removeItem(STREAK_KEY);
  } catch {
    // error-reporting: log-only — see markGoogleAttempt.
  }
}

/** Counts one more unfinished attempt; a streak older than the window starts over. */
function bumpStreak(now: number): number {
  try {
    const s = store();
    if (!s) return 1;
    const [count, at] = (s.getItem(STREAK_KEY) ?? '').split(':').map(Number);
    const recent = Number.isFinite(count) && count > 0 && now - at >= 0 && now - at <= UNFINISHED_ATTEMPT_WINDOW_MS;
    const next = recent ? count + 1 : 1;
    s.setItem(STREAK_KEY, `${next}:${now}`);
    return next;
  } catch {
    // error-reporting: log-only — see markGoogleAttempt; without it every
    // unfinished attempt reads as the first.
    return 1;
  }
}

/**
 * Reads and clears the mark. Returns how many seconds ago the unfinished
 * attempt started and how many have gone unfinished in a row (this one
 * included), or null when there is none worth mentioning (absent, unreadable,
 * from the future, or older than the window).
 */
export function takeUnfinishedGoogleAttempt(now = Date.now()): { secondsAgo: number; inARow: number } | null {
  let raw: string | null = null;
  try {
    raw = store()?.getItem(KEY) ?? null;
  } catch {
    // error-reporting: log-only — see markGoogleAttempt.
    return null;
  }
  if (raw === null || raw === ownMark) return null;
  removeMark();
  const at = Number(raw);
  if (!Number.isFinite(at)) return null;
  const age = now - at;
  if (age < 0 || age > UNFINISHED_ATTEMPT_WINDOW_MS) return null;
  return { secondsAgo: Math.round(age / 1000), inARow: bumpStreak(now) };
}

/**
 * True when Google has gone unfinished often enough on an iPhone or iPad that
 * the page should lead with the email link (and Safari) instead of the same
 * popup again (#3409). Elsewhere a retry is still the quickest way in.
 */
export function googleStallsHere(inARow: number): boolean {
  return inARow >= STALLED_AFTER && getDefaultBrowser() === 'Safari';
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
