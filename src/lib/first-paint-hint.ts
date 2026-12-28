/**
 * What the server HTML of a page behind sign-in may already show (#358).
 *
 * Firebase keeps the signed-in user in localStorage, so the server cannot know
 * who is asking, and `/oauth/consent` and the first-account step used to send
 * a loader that only gave way once the bundle had run and the auth check had
 * answered: seconds on a phone. They now send their card straight away, once
 * per audience, and this script picks the one to show before anything is
 * painted, by marking `<html>`:
 *
 * - `data-signed-in`: this browser holds a Firebase session;
 * - `data-touch`: the same test as `isTouchDevice` (`touch-device.ts`).
 *
 * `[data-paint-for]` in `globals.css` does the showing and hiding.
 *
 * A hint for the picture only. The controls drawn with it are disabled, and
 * the page decides from the real auth state as before; a stale session shows
 * the wrong card until that answers, never a working one.
 *
 * Plain-JS source, like `dom-mutation-guard.ts`: the consent page's CSP allows
 * it by hash (`consent-csp.ts`).
 */
export const FIRST_PAINT_HINT_SOURCE = `(function (w, d) {
  try {
    for (var i = 0; i < w.localStorage.length; i++) {
      if (w.localStorage.key(i).indexOf('firebase:authUser:') === 0) {
        d.setAttribute('data-signed-in', '');
        break;
      }
    }
  } catch (e) {}
  try {
    if (w.matchMedia('(pointer: coarse)').matches || /iPhone|iPad|iPod|Android|Mobile/i.test(w.navigator.userAgent)) {
      d.setAttribute('data-touch', '');
    }
  } catch (e) {}
})(window, document.documentElement);`
