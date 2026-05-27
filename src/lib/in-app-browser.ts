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
  const ua = navigator.userAgent || '';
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
