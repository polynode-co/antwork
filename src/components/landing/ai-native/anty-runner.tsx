'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Anty } from '@/components/brand/anty'
import { cn } from '@/lib/utils'

/**
 * The footer's rule, as a runner game: Anty carries a post along it, Space or
 * a tap jumps, and hitting a block ends the run. Chrome's offline dino, with
 * our ant.
 *
 * It never takes the spacebar from the page. Space only does anything while
 * the strip has focus (a click or tap on it, or Tab) or while a run is going;
 * otherwise it scrolls the page as usual.
 *
 * One rAF loop, no re-render per frame: positions are written straight to the
 * elements' transforms, and React state only changes when the run starts or
 * ends (and the score line, ten times a second).
 */

const ANTY_H = 56
const ANTY_W = Math.round((ANTY_H * 183.68) / 220.45)
const GRAVITY = 2600 // px/s²
const JUMP = 700 // px/s upward
const START_SPEED = 340 // px/s
const MAX_SPEED = 760
const ACCEL = 14 // px/s per second
const POOL = 6
const BEST_KEY = 'antwork:footer-runner-best'

type Status = 'idle' | 'running' | 'over'
interface Block { x: number; w: number; h: number }
interface GameState { shown: number; y: number; vy: number; speed: number; dist: number; blocks: Block[]; last: number; raf: number; antyX: number }

/** Advances one frame. Returns true when Anty hit a block. */
function step(g: GameState, width: number, dt: number): boolean {
  g.speed = Math.min(MAX_SPEED, g.speed + ACCEL * dt)
  g.dist += g.speed * dt

  // Jump physics. `y` is height above the rule.
  g.vy -= GRAVITY * dt
  g.y = Math.max(0, g.y + g.vy * dt)
  if (g.y === 0) g.vy = 0

  // Scroll the blocks, drop the ones that left, add one once there is room.
  g.blocks = g.blocks.map((b) => ({ ...b, x: b.x - g.speed * dt })).filter((b) => b.x + b.w > -10)
  const lastBlock = g.blocks[g.blocks.length - 1]
  const gap = 260 + Math.random() * 320 + g.speed * 0.35
  if (g.blocks.length < POOL && (!lastBlock || lastBlock.x < width - gap)) {
    g.blocks.push({ x: width + 10, w: 12 + Math.round(Math.random() * 12), h: 16 + Math.round(Math.random() * 18) })
  }

  // A slightly forgiving hitbox: the ant's legs and antennae are not body.
  const left = g.antyX + 10
  const right = g.antyX + ANTY_W - 10
  return g.blocks.some((b) => b.x < right && b.x + b.w > left && g.y < b.h - 3)
}

export function AntyRunner() {
  const t = useTranslations('aiNative.footer.game')
  const stripRef = useRef<HTMLDivElement>(null)
  const antyRef = useRef<HTMLDivElement>(null)
  const blockRefs = useRef<(HTMLDivElement | null)[]>([])
  const [status, setStatus] = useState<Status>('idle')
  const [score, setScore] = useState(0)
  const [best, setBest] = useState(0)

  const game = useRef<GameState>({ shown: 0, y: 0, vy: 0, speed: START_SPEED, dist: 0, blocks: [], last: 0, raf: 0, antyX: 40 })

  useEffect(() => {
    try {
      setBest(Number(window.localStorage.getItem(BEST_KEY)) || 0)
    } catch {
      // error-reporting: log-only — storage blocked; the best score just isn't kept.
    }
  }, [])

  const draw = useCallback(() => {
    const g = game.current
    if (antyRef.current) antyRef.current.style.transform = `translateY(${-g.y}px)`
    blockRefs.current.forEach((el, i) => {
      if (!el) return
      const b = g.blocks[i]
      if (!b) {
        el.style.display = 'none'
        return
      }
      el.style.display = 'block'
      el.style.width = `${b.w}px`
      el.style.height = `${b.h}px`
      el.style.transform = `translateX(${b.x}px)`
    })
  }, [])

  const end = useCallback(() => {
    const g = game.current
    cancelAnimationFrame(g.raf)
    const final = Math.floor(g.dist / 10)
    setScore(final)
    setStatus('over')
    setBest((b) => {
      if (final <= b) return b
      try {
        window.localStorage.setItem(BEST_KEY, String(final))
      } catch {
        // error-reporting: log-only — storage blocked; the best score just isn't kept.
      }
      return final
    })
  }, [])

  const start = useCallback(() => {
    const g = game.current
    g.antyX = antyRef.current?.offsetLeft ?? 40
    Object.assign(g, { shown: 0, y: 0, vy: 0, speed: START_SPEED, dist: 0, blocks: [], last: performance.now() })
    setScore(0)
    setStatus('running')
    draw()
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - g.last) / 1000)
      g.last = now
      const hit = step(g, stripRef.current?.clientWidth ?? 800, dt)
      draw()
      if (hit) {
        end()
        return
      }
      const shown = Math.floor(g.dist / 10)
      if (shown - g.shown >= 5) {
        g.shown = shown
        setScore(shown)
      }
      g.raf = requestAnimationFrame(loop)
    }
    g.raf = requestAnimationFrame(loop)
  }, [draw, end])

  const jump = useCallback(() => {
    const g = game.current
    if (g.y === 0) g.vy = JUMP
  }, [])

  const act = useCallback(() => {
    if (status === 'running') jump()
    else start()
  }, [status, jump, start])

  // While a run is going, Space jumps wherever focus is, so a click elsewhere
  // does not leave Anty to die. Outside a run the page keeps its spacebar.
  useEffect(() => {
    if (status !== 'running') return
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'ArrowUp') {
        e.preventDefault()
        jump()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [status, jump])

  useEffect(() => () => cancelAnimationFrame(game.current.raf), [])

  return (
    <div
      ref={stripRef}
      role="button"
      tabIndex={0}
      aria-label={status === 'over' ? t('over', { score }) : t('play')}
      onPointerDown={(e) => {
        e.preventDefault()
        stripRef.current?.focus()
        act()
      }}
      onKeyDown={(e) => {
        if (status === 'running') return // the window listener has it
        if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'Enter') {
          e.preventDefault()
          act()
        }
      }}
      // `ph-no-rageclick`: the game is played by tapping fast, so PostHog
      // filed rounds of it as rage clicks (3 on 2026-10-09).
      className="ph-no-rageclick group relative h-[60px] md:h-[72px] border-b-[1.5px] border-ink cursor-pointer select-none outline-none touch-manipulation"
    >
      <div ref={antyRef} className="absolute bottom-0 left-10 md:left-[120px] will-change-transform">
        <Anty
          pose="carrying"
          height={ANTY_H}
          className={cn('translate-y-[2px] transition-[filter,transform]', status === 'over' && 'grayscale rotate-[18deg]')}
        />
      </div>

      {Array.from({ length: POOL }, (_, i) => (
        <div
          key={i}
          ref={(el) => {
            blockRefs.current[i] = el
          }}
          className="absolute bottom-0 left-0 hidden rounded-t-[3px] bg-ink will-change-transform"
          aria-hidden
        />
      ))}

      <div className="absolute right-0 top-1 flex items-center gap-3 font-mono text-[11px] tracking-[0.6px] text-[#8C857D] pointer-events-none">
        {status === 'running' && <span className="tabular-nums text-ink">{String(score).padStart(5, '0')}</span>}
        {status === 'over' && <span className="text-ink">{t('over', { score })}</span>}
        {status === 'idle' && (
          <span className="opacity-70 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity">
            {t('play')}
          </span>
        )}
        {best > 0 && status !== 'running' && <span className="hidden sm:inline">{t('best', { score: best })}</span>}
      </div>
    </div>
  )
}
