'use client'

import React from 'react'

/** 5×7 bitmaps for the letters of "antwork", one string per row. */
const GLYPHS: Record<string, string[]> = {
  a: ['.....', '.....', '.###.', '....#', '.####', '#...#', '.####'],
  n: ['.....', '.....', '####.', '#...#', '#...#', '#...#', '#...#'],
  t: ['.#...', '.#...', '####.', '.#...', '.#...', '.#..#', '..##.'],
  w: ['.....', '.....', '#...#', '#...#', '#.#.#', '#.#.#', '.#.#.'],
  o: ['.....', '.....', '.###.', '#...#', '#...#', '#...#', '.###.'],
  r: ['.....', '.....', '#.##.', '##..#', '#....', '#....', '#....'],
  k: ['#....', '#....', '#..#.', '#.#..', '##...', '#.#..', '#..#.'],
}
const WORD = 'antwork'
const SCALE_X = 2
const SCALE_Y = 2
const LETTER_GAP = 2
const COLS = 88
const ROWS = 21
const WORD_TOP = 1
const ANT_ROW = 18
const FRAME_MS = 90
const INK = 'XXX#X#+'
const ANT_FRAMES = ['o8>', 'o8}']
const ANTS = 6
const ANT_SPACING = 17

/** Which cells of the grid the wordmark covers, centred. */
function wordCells() {
  const width = WORD.length * (5 * SCALE_X + LETTER_GAP) - LETTER_GAP
  const left = Math.floor((COLS - width) / 2)
  const cells = new Set<number>()
  WORD.split('').forEach((ch, i) => {
    const glyph = GLYPHS[ch]
    const x0 = left + i * (5 * SCALE_X + LETTER_GAP)
    glyph.forEach((row, y) => {
      row.split('').forEach((px, x) => {
        if (px !== '#') return
        for (let sy = 0; sy < SCALE_Y; sy++) {
          for (let sx = 0; sx < SCALE_X; sx++) cells.add((WORD_TOP + y * SCALE_Y + sy) * COLS + x0 + x * SCALE_X + sx)
        }
      })
    })
  })
  return { cells, left, width }
}

/**
 * The footer's picture: the antwork wordmark in ASCII, built left to right as
 * it scrolls in and then shimmering, over a line of ants marching beneath it,
 * each carrying a post. Orange type on the dark footer, after the Firecrawl
 * reference's ASCII texture.
 *
 * Text, not a canvas: one <pre> rewritten about 11 times a second, paused
 * while off screen. Reduced motion gets the finished wordmark, still.
 */
export function AsciiColony({ className }: { className?: string }) {
  const ref = React.useRef<HTMLPreElement>(null)

  React.useEffect(() => {
    const el = ref.current
    if (!el) return
    const { cells, left, width } = wordCells()
    const ink = new Map<number, string>()
    cells.forEach((c) => ink.set(c, INK[Math.floor(Math.random() * INK.length)]))
    let frame = 0

    const render = (revealTo: number) => {
      const grid: string[] = new Array(COLS * ROWS).fill(' ')
      // Faint dust around the letters.
      for (let i = 0; i < 26; i++) {
        const c = Math.floor(Math.random() * COLS * (ANT_ROW - 1))
        if (!cells.has(c)) grid[c] = Math.random() < 0.7 ? '.' : ':'
      }
      // The wordmark, revealed up to column `revealTo`, a few cells
      // re-inked each frame so it shimmers.
      cells.forEach((c) => {
        if (c % COLS > revealTo) return
        if (Math.random() < 0.06) ink.set(c, INK[Math.floor(Math.random() * INK.length)])
        grid[c] = ink.get(c) ?? 'X'
      })
      // The edge of the reveal, still settling.
      if (revealTo < left + width) {
        for (let y = WORD_TOP; y < WORD_TOP + 7 * SCALE_Y; y++) {
          const c = y * COLS + revealTo + 1
          if (cells.has(c)) grid[c] = Math.random() < 0.5 ? '-' : ':'
        }
      }
      // The ants, each with a post on its back, marching right.
      for (let a = 0; a < ANTS; a++) {
        const span = COLS + ANT_SPACING
        const x = Math.floor((a * ANT_SPACING + frame * 0.5) % span) - 4
        const sprite = ANT_FRAMES[(frame + a) % 2]
        for (let i = 0; i < sprite.length; i++) {
          const cx = x + i
          if (cx >= 0 && cx < COLS) grid[ANT_ROW * COLS + cx] = sprite[i]
        }
        if (x + 1 >= 0 && x + 2 < COLS) {
          grid[(ANT_ROW - 1) * COLS + x + 1] = '['
          grid[(ANT_ROW - 1) * COLS + x + 2] = ']'
        }
      }
      // The trail they walk on.
      for (let x = 0; x < COLS; x++) if ((x + frame) % 3 === 0) grid[(ANT_ROW + 1) * COLS + x] = '.'

      let out = ''
      for (let y = 0; y < ROWS; y++) out += grid.slice(y * COLS, (y + 1) * COLS).join('') + '\n'
      el.textContent = out
    }

    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || typeof IntersectionObserver === 'undefined') {
      render(COLS)
      return
    }

    let timer: number | undefined
    let revealTo = left - 1
    const start = () => {
      if (timer) return
      // Built again each time it comes into view.
      revealTo = left - 1
      timer = window.setInterval(() => {
        frame++
        revealTo = Math.min(COLS, revealTo + 3)
        render(revealTo)
      }, FRAME_MS)
    }
    const stop = () => {
      if (timer) window.clearInterval(timer)
      timer = undefined
    }
    render(left - 1)
    const observer = new IntersectionObserver(([entry]) => (entry.isIntersecting ? start() : stop()))
    observer.observe(el)
    return () => {
      stop()
      observer.disconnect()
    }
  }, [])

  return (
    <pre
      ref={ref}
      aria-hidden
      className={className}
      style={{ fontFamily: 'var(--font-jetbrains-mono), ui-monospace, monospace', lineHeight: 1.1, margin: 0 }}
    />
  )
}
