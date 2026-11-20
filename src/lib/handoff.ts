/**
 * A tap that hands the visitor to another app or site ("Open in ChatGPT",
 * "Open Claude"), and what to do when it leads nowhere (#3034).
 *
 * On 2026-11-18 an iPhone Safari visitor tapped "Open in ChatGPT" about 30
 * times in 50 seconds on /automate and never left the page, and a signed-in
 * one tapped the in-app button 6 times in 6 seconds. Both buttons are plain
 * `<a href target="_blank">` with nothing async before the navigation, so this
 * was not a pop-up blocked after an await. What the link is: ChatGPT's iOS app
 * claims `chatgpt.com/plugins/*` as a universal link (its
 * apple-app-site-association, fetched 2026-11-20), so on an iPhone the tap is
 * iOS's to route, to the app or to a new tab, and when neither appears the
 * page had nothing to say. Not reproduced on a device.
 *
 * So the page stops depending on which one iOS picks:
 *  - the tap is answered at once ("Opening…"), so a slow handoff is not a
 *    dead button;
 *  - if the page is still in front `HANDOFF_WAIT_MS` later, the handoff did
 *    not happen, and a fallback offers the same page in this tab (which no
 *    pop-up rule can stop, and for ChatGPT carries `no_universal_links=1`,
 *    the parameter its own association file excludes from the app) and the
 *    link to copy;
 *  - taps repeated while nothing happens count as one attempt.
 *
 * Pure and DOM-free apart from the two event targets passed in, so the rules
 * are tested without a browser.
 */

/** How long after a tap the page may still be in front before the handoff is called failed. */
export const HANDOFF_WAIT_MS = 2500;
/** Taps closer than this, with the page never left in between, are one attempt. */
export const HANDOFF_REPEAT_MS = 10_000;

export interface HandoffAttempt {
  at: number;
  /** The page went to the background or unloaded after that tap: the handoff happened. */
  left: boolean;
}

/** Whether a tap at `now` is a new attempt to count, or the same one tapped again. */
export function countsAsAttempt(prev: HandoffAttempt | null, now: number): boolean {
  if (!prev) return true;
  return prev.left || now - prev.at >= HANDOFF_REPEAT_MS;
}

/**
 * The same destination, for this tab. ChatGPT's link gets the parameter that
 * keeps iOS from handing it to the app, so the fallback cannot fail the same
 * way the button did.
 */
export function sameTabUrl(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    // error-reporting: log-only — not an absolute URL (an app scheme never reaches here); used as it is.
    return url;
  }
  if (parsed.hostname === 'chatgpt.com' || parsed.hostname.endsWith('.chatgpt.com')) {
    parsed.searchParams.set('no_universal_links', '1');
  }
  return parsed.toString();
}

/** A click that the browser opens in the background (new tab, new window): the page staying in front proves nothing. */
export function opensInBackground(e: { button?: number; metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean }): boolean {
  return (e.button ?? 0) !== 0 || !!e.metaKey || !!e.ctrlKey || !!e.shiftKey || !!e.altKey;
}

interface Listenable {
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

/**
 * After a tap, watch whether the page leaves the foreground. `onLeft` when it
 * does (another tab, the app, a navigation); `onStalled` when it is still in
 * front after `HANDOFF_WAIT_MS`. Exactly one of them is called, once. Returns
 * a cancel for an unmount or the next tap.
 */
export function watchHandoff(
  env: {
    doc: Listenable & { visibilityState?: string };
    win: Listenable;
    setTimer?: (fn: () => void, ms: number) => unknown;
    clearTimer?: (id: unknown) => void;
  },
  on: { onLeft: () => void; onStalled: () => void },
): () => void {
  const setTimer = env.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = env.clearTimer ?? ((id) => clearTimeout(id as ReturnType<typeof setTimeout>));
  let done = false;
  let timer: unknown = null;

  const stop = () => {
    done = true;
    if (timer !== null) clearTimer(timer);
    env.doc.removeEventListener('visibilitychange', visibility);
    env.win.removeEventListener('pagehide', left);
    env.win.removeEventListener('blur', left);
  };
  function left() {
    if (done) return;
    stop();
    on.onLeft();
  }
  function visibility() {
    if (env.doc.visibilityState === 'hidden') left();
  }

  env.doc.addEventListener('visibilitychange', visibility);
  env.win.addEventListener('pagehide', left);
  // A new tab or the app switcher takes focus before the page is marked hidden.
  env.win.addEventListener('blur', left);
  timer = setTimer(() => {
    if (done) return;
    stop();
    on.onStalled();
  }, HANDOFF_WAIT_MS);

  return () => {
    if (!done) stop();
  };
}
