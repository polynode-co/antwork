'use client'

import React from 'react'

/**
 * Sizes a textarea to its text: on mount (a draft opens with its text already
 * there), on every change of `value`, and when the window is resized (the box
 * gets narrower, so the same text wraps onto more lines). Past `maxHeight`
 * pixels the box stops growing and scrolls.
 */
export function useAutoGrow(
  ref: React.RefObject<HTMLTextAreaElement | null>,
  value: string,
  maxHeight?: number,
) {
  const fit = React.useCallback(() => {
    const textarea = ref.current
    if (!textarea) return
    textarea.style.height = 'auto'
    const full = textarea.scrollHeight
    const capped = maxHeight !== undefined && full > maxHeight
    textarea.style.height = `${capped ? maxHeight : full}px`
    if (maxHeight !== undefined) textarea.style.overflowY = capped ? 'auto' : 'hidden'
  }, [ref, maxHeight])

  // Layout effect: measured before paint, so a long reply never shows a frame
  // at its `rows` height first.
  React.useLayoutEffect(() => {
    fit()
  }, [value, fit])

  React.useEffect(() => {
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [fit])
}
