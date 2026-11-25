/**
 * Brings `target` fully into view in the element that scrolls it, with an
 * instant `scrollTop` jump, and says whether anything moved.
 *
 * Not `scrollIntoView`: on the Connections page it stops at PageShell's
 * `overflow-hidden` and never reaches the scrollport, and a smooth scroll is
 * cancelled by the page's MCP poll re-rendering (see `goToPicker` in
 * `connections/page.tsx`). So this walks up to the first ancestor that
 * actually scrolls and sets its `scrollTop`, as that page does.
 *
 * A target already wholly on screen is left where it is.
 */
export function revealInScroller(target: HTMLElement, margin = 12): boolean {
  const scroller = scrollParent(target)
  if (!scroller) return false

  const isPage = scroller === document.scrollingElement
  const box = isPage ? { top: 0, bottom: window.innerHeight } : scroller.getBoundingClientRect()
  const rect = target.getBoundingClientRect()
  if (rect.top >= box.top && rect.bottom <= box.bottom) return false

  const before = scroller.scrollTop
  scroller.scrollTop = Math.max(0, before + rect.top - box.top - margin)
  return scroller.scrollTop !== before
}

function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const { overflowY } = window.getComputedStyle(node)
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) return node
  }
  const page = document.scrollingElement
  return page instanceof HTMLElement && page.scrollHeight > page.clientHeight ? page : null
}
