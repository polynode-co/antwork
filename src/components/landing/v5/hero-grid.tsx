'use client'

import { useEffect, useRef, useState, type CSSProperties } from 'react'

const LINE = '#F1EEE6'
const ROW = 40

// Irregular column rhythm for the margins, so the grid reads as drawn rather than tiled.
const MARGIN_COLUMNS = `repeating-linear-gradient(to right, ${LINE} 0 1px, transparent 1px 198px, ${LINE} 198px 199px, transparent 199px 311px, ${LINE} 311px 312px, transparent 312px 456px, ${LINE} 456px 457px, transparent 457px 696px)`

const masked = (mask: string): CSSProperties => ({ maskImage: mask, WebkitMaskImage: mask })

/**
 * The hero's squared paper, after the reference: it lives behind the hero only and fades out
 * below the product shot. Clear behind the headline and prompt, visible in the margins, across
 * a band at the top and again behind the product.
 *
 * The rows start from the element marked `data-hero-grid-anchor` (the product shot), so its
 * top and bottom edges sit on a line whatever the text above it wraps to. 560px is 14 rows.
 */
export function HeroGrid() {
  const ref = useRef<HTMLDivElement>(null)
  const [offset, setOffset] = useState(0)

  useEffect(() => {
    const grid = ref.current
    const scope = grid?.parentElement
    const anchor = scope?.querySelector('[data-hero-grid-anchor]')
    if (!grid || !scope || !anchor) return
    const align = () => {
      const top = anchor.getBoundingClientRect().top - grid.getBoundingClientRect().top
      setOffset(((top % ROW) + ROW) % ROW)
    }
    align()
    const observer = new ResizeObserver(align)
    observer.observe(scope)
    return () => observer.disconnect()
  }, [])

  return (
    <div
      ref={ref}
      aria-hidden
      className="pointer-events-none absolute inset-x-0 top-0 hidden h-[1400px] overflow-hidden md:block"
      style={masked('linear-gradient(#000 1180px, rgba(0,0,0,0.5) 1340px, transparent 1400px)')}
    >
      <div className="mx-auto h-full w-[1120px] border-x" style={{ borderColor: LINE }} />
      <div
        className="absolute inset-0"
        style={{
          ...masked(
            'linear-gradient(to right, #000 calc(50% - 630px), transparent calc(50% - 450px), transparent calc(50% + 450px), #000 calc(50% + 630px)), linear-gradient(#000 24px, transparent 88px, transparent 640px, #000 720px)',
          ),
          maskComposite: 'add',
          WebkitMaskComposite: 'source-over',
        }}
      >
        <div className="absolute inset-0" style={{
            background: `repeating-linear-gradient(${LINE} 0 1px, transparent 1px ${ROW}px)`,
            backgroundPosition: `0 ${offset}px`,
          }} />
        {[-360, -120, 120, 360].map((x) => (
          <div key={x} className="absolute inset-y-0 w-px" style={{ left: `calc(50% + ${x}px)`, background: LINE }} />
        ))}
        <div className="absolute inset-y-0 left-[calc(50%+560px)] w-[2800px]" style={{ background: MARGIN_COLUMNS }} />
        <div className="absolute inset-y-0 right-[calc(50%+560px)] w-[2800px] -scale-x-100" style={{ background: MARGIN_COLUMNS }} />
      </div>
    </div>
  )
}

/**
 * The same squared paper carried under the rest of the landing, below the hero's own grid:
 * full strength in the margins, softened behind the centre column so section copy stays
 * readable. It fades in where the hero grid fades out, so the two read as one sheet.
 */
export function PageGrid() {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-x-0 bottom-0 top-[1260px] hidden overflow-hidden md:block"
      style={masked('linear-gradient(transparent, #000 160px, #000 calc(100% - 200px), transparent)')}
    >
      <div className="mx-auto h-full w-[1120px] border-x" style={{ borderColor: LINE }} />
      <div
        className="absolute inset-0"
        style={masked(
          'linear-gradient(to right, #000 calc(50% - 630px), rgba(0,0,0,0.45) calc(50% - 450px), rgba(0,0,0,0.45) calc(50% + 450px), #000 calc(50% + 630px))',
        )}
      >
        <div className="absolute inset-0" style={{ background: `repeating-linear-gradient(${LINE} 0 1px, transparent 1px ${ROW}px)` }} />
        {[-360, -120, 120, 360].map((x) => (
          <div key={x} className="absolute inset-y-0 w-px" style={{ left: `calc(50% + ${x}px)`, background: LINE }} />
        ))}
        <div className="absolute inset-y-0 left-[calc(50%+560px)] w-[2800px]" style={{ background: MARGIN_COLUMNS }} />
        <div className="absolute inset-y-0 right-[calc(50%+560px)] w-[2800px] -scale-x-100" style={{ background: MARGIN_COLUMNS }} />
      </div>
    </div>
  )
}
