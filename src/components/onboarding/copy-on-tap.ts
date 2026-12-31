import type { MouseEvent } from 'react'

/** A text selection made inside `el`, which a click ending a drag leaves. */
function selectsTextIn(el: HTMLElement): boolean {
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || !selection.toString()) return false
  return selection.anchorNode != null && el.contains(selection.anchorNode)
}

/**
 * The click handler of a box that shows text to paste elsewhere: a tap
 * anywhere on it runs `copy`, the same one its button runs, and a drag that
 * selects part of the text is left as a selection. The button beside it stays
 * the keyboard's way in, so the box itself is not a tab stop.
 */
export function copyOnTap(copy: () => unknown) {
  return (e: MouseEvent<HTMLElement>) => {
    if (selectsTextIn(e.currentTarget)) return
    void copy()
  }
}
