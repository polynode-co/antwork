/**
 * In-app browser (WebView) detection. Google OAuth popups and One Tap are
 * blocked inside social-app webviews, so callers use this to suppress those
 * flows and steer users to the system browser.
 */

/**
 * Returns the host app name when running inside a known in-app browser, else
 * null. Safe to call on the server (returns null when navigator is absent).
 */
export function getInAppBrowser(): string | null {
  if (typeof navigator === 'undefined') return null;
  return inAppBrowserFor(navigator.userAgent || '');
}

export function inAppBrowserFor(ua: string): string | null {
  if (/FBAN|FBAV|FB_IAB/i.test(ua)) return 'Facebook';
  if (/Instagram/i.test(ua)) return 'Instagram';
  if (/Threads/i.test(ua)) return 'Threads';
  if (/Musical_ly|TikTok|BytedanceWebview/i.test(ua)) return 'TikTok';
  if (/LinkedIn/i.test(ua)) return 'LinkedIn';
  if (/Twitter|X-Twitter/i.test(ua)) return 'X';
  if (/Snapchat/i.test(ua)) return 'Snapchat';
  if (/Pinterest/i.test(ua)) return 'Pinterest';
  if (/Line\//i.test(ua)) return 'LINE';
  if (/MicroMessenger/i.test(ua)) return 'WeChat';
  if (/wv\)|WebView/i.test(ua)) return 'app';
  if (/iPhone|iPad/.test(ua) && !/Safari/i.test(ua)) return 'app';
  return null;
}

/** Name of the default system browser to suggest, by platform. */
export function getDefaultBrowser(): string {
  if (typeof navigator === 'undefined') return 'browser';
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'Safari';
  return 'Chrome';
}

/**
 * Query flag the connect page puts on the URL it hands to the system browser
 * (#3337). An in-app Safari view can send Safari's own user agent, so the user
 * agent cannot tell the page it is already in the browser; this flag can. The
 * page opened with it drops "Open in my browser", which there only reloaded
 * the same page in the same browser.
 */
export const BROWSER_HANDOFF_PARAM = 'handoff';
const BROWSER_HANDOFF_VALUE = 'browser';

/** True when the page was opened by a browser handoff. */
export function cameFromBrowserHandoff(params: Pick<URLSearchParams, 'get'>): boolean {
  return params.get(BROWSER_HANDOFF_PARAM) === BROWSER_HANDOFF_VALUE;
}

/** `url` with the handoff flag set (`marked`) or removed. Malformed URLs pass through. */
export function withBrowserHandoffFlag(url: string, marked: boolean): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    // error-reporting: log-only — not a URL; there is no flag to change.
    return url;
  }
  if (marked) parsed.searchParams.set(BROWSER_HANDOFF_PARAM, BROWSER_HANDOFF_VALUE);
  else parsed.searchParams.delete(BROWSER_HANDOFF_PARAM);
  return parsed.href;
}

/**
 * A URL that hands `url` to the system browser, or null when the platform has
 * no such handoff and the user has to do it from the app's own menu.
 *
 * There is no web API for "leave this WebView". The button used to call
 * `window.open(url, '_system')` — a Cordova convention, meaningless to a real
 * WebView, which either reopened the page inside itself or did nothing; and
 * because `window.open` still returned a window, the `_blank` fallback never
 * ran. What does work is a URL scheme the OS routes out of the app:
 *
 *  - iOS: `x-safari-https://…`, which iOS routes to Safari (iOS 17+). Some
 *    hosts refuse custom schemes, so the caller still needs a fallback.
 *  - Android: an `intent://` URL with no package, so Android offers the user's
 *    default browser rather than forcing Chrome. `S.browser_fallback_url` keeps
 *    the page loading if no app claims the intent. Only from a WebView we can
 *    recognise: in Chrome, and in a Chrome tab an app opens (a Custom Tab,
 *    which sends Chrome's own user agent), Chrome keeps an intent only browsers
 *    can answer and loads it in the same tab, so the tap reloaded the page in
 *    place (#3535). Such a tab already shares the browser's logins; leaving it
 *    is the app menu's job, which the caller says instead.
 */
export function externalBrowserUrl(url: string, userAgent?: string): string | null {
  const ua = userAgent ?? (typeof navigator === 'undefined' ? '' : navigator.userAgent || '');
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    // error-reporting: log-only — a malformed URL has no handoff; the caller
    // falls back to copying the link.
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;

  if (/iPhone|iPad|iPod/i.test(ua)) {
    return `x-safari-${parsed.href}`;
  }
  if (/Android/i.test(ua)) {
    if (inAppBrowserFor(ua) === null) return null;
    const scheme = parsed.protocol.replace(':', '');
    const target = `${parsed.host}${parsed.pathname}${parsed.search}`;
    return (
      `intent://${target}#Intent;scheme=${scheme};` +
      `action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;` +
      `S.browser_fallback_url=${encodeURIComponent(parsed.href)};end`
    );
  }
  return null;
}
