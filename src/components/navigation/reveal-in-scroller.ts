/**
 * The `scrollTop` that brings a block fully into a scroller's view with the
 * least movement: unchanged when it already fits, its bottom on the scroller's
 * bottom edge when it hangs below, and its top on the top edge when it starts
 * above or is taller than the view (the start of it is the part to read).
 *
 * `top` and `bottom` are the block's edges in the scroller's content, i.e.
 * measured from the top of everything it scrolls, not from what is on screen.
 */
export function scrollTopToReveal({
  scrollTop,
  clientHeight,
  top,
  bottom,
}: {
  scrollTop: number
  clientHeight: number
  top: number
  bottom: number
}): number {
  if (top < scrollTop || bottom - top > clientHeight) return Math.max(0, top)
  if (bottom > scrollTop + clientHeight) return bottom - clientHeight
  return scrollTop
}
