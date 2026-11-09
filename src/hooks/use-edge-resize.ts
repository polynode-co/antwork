'use client'

import * as React from 'react'

/**
 * A panel the user widens or narrows by dragging its inner edge, the way an
 * editor's side bars work.
 *
 * `side` is where the panel sits: a left panel grows as the pointer moves
 * right, a right one as it moves left. Dragging below half of `min` collapses
 * it (`onCollapse`); dragging a collapsed panel's edge out opens it again
 * (`onExpand`). The width is kept per browser under `storageKey`, so it is the
 * same on the next visit. Double-clicking the edge restores `initial`.
 */
export function useEdgeResize({
  side,
  storageKey,
  initial,
  min,
  max,
  collapsed,
  onCollapse,
  onExpand,
}: {
  side: 'left' | 'right'
  storageKey: string
  initial: number
  min: number
  max: number
  collapsed?: boolean
  onCollapse?: () => void
  onExpand?: () => void
}) {
  const clamp = React.useCallback((w: number) => Math.min(max, Math.max(min, w)), [min, max])
  const [width, setWidth] = React.useState<number>(() => {
    if (typeof window === 'undefined') return initial
    const saved = Number(window.localStorage.getItem(storageKey))
    return Number.isFinite(saved) && saved > 0 ? clamp(saved) : initial
  })
  const [dragging, setDragging] = React.useState(false)

  const save = React.useCallback(
    (w: number) => {
      try {
        window.localStorage.setItem(storageKey, String(Math.round(w)))
      } catch {
        // error-reporting: log-only — private mode or full storage; the drag still works, it just is not remembered.
      }
    },
    [storageKey]
  )

  const onPointerDown = React.useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return
      e.preventDefault()
      const handle = e.currentTarget
      handle.setPointerCapture(e.pointerId)
      setDragging(true)
      let last = width
      let isCollapsed = !!collapsed

      const widthAt = (x: number) => (side === 'left' ? x : window.innerWidth - x)

      const move = (ev: PointerEvent) => {
        const raw = widthAt(ev.clientX)
        if (raw < min / 2) {
          if (!isCollapsed && onCollapse) {
            isCollapsed = true
            onCollapse()
          }
          return
        }
        if (isCollapsed) {
          isCollapsed = false
          onExpand?.()
        }
        last = clamp(raw)
        setWidth(last)
      }
      const up = () => {
        handle.removeEventListener('pointermove', move)
        handle.removeEventListener('pointerup', up)
        handle.removeEventListener('pointercancel', up)
        document.body.style.removeProperty('cursor')
        document.body.style.removeProperty('user-select')
        setDragging(false)
        save(last)
      }
      // The whole page shows the resize cursor and selects no text while
      // dragging, even where the pointer outruns the handle.
      document.body.style.cursor = 'col-resize'
      document.body.style.userSelect = 'none'
      handle.addEventListener('pointermove', move)
      handle.addEventListener('pointerup', up)
      handle.addEventListener('pointercancel', up)
    },
    [width, collapsed, side, min, clamp, onCollapse, onExpand, save]
  )

  const reset = React.useCallback(() => {
    setWidth(initial)
    save(initial)
    if (collapsed) onExpand?.()
  }, [initial, save, collapsed, onExpand])

  return { width, dragging, handleProps: { onPointerDown, onDoubleClick: reset } }
}
