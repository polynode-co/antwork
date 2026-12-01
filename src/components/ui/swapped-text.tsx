/**
 * A string that changes while the element around it stays, drawn so a page
 * the browser has translated shows the new one.
 *
 * Chrome's page translation (Edge's too) takes React's text nodes out of the
 * page and puts its own `<font>` wrappers in their place. React keeps writing
 * to the node it rendered, which is no longer on the page, so the translated
 * text of the earlier value stays (`dom-mutation-guard.ts` only keeps React
 * from crashing on it). A label that names what a button does then names the
 * wrong thing: on Connections, "Connect YouTube" started a TikTok connect.
 *
 * Keyed by the string, so a new value is a new element: React drops the old
 * one, inserts this one, and the translator translates it. Only for text that
 * changes in place; text whose block is already remounted (keyed by what it
 * shows) needs nothing.
 */
export function SwappedText({ children }: { children: string }) {
  return <span key={children}>{children}</span>
}
