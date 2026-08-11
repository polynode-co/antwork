'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { LinkedinLogo, XLogo, InstagramLogo } from '@/components/socials/platform-logos'

/**
 * Looping calendar mock for the landing page: a drafted post glides into a
 * Thursday slot, snaps in, and confirms as scheduled.
 *
 * Deliberately DOM + CSS rather than a screen recording. A recording of this
 * would be ~800KB per locale and would go stale the next time the calendar UI
 * changes; this is ~3KB of markup, stays sharp at any DPI, and translates.
 *
 * Everything animated is `transform` / `opacity` only, so it composites off the
 * main thread. No JS runs after mount — there is no timer and no state.
 *
 * Not to be confused with `@/components/features/scheduling-demo`, which is the
 * hover-interactive grid on /features/scheduling.
 */

const ORANGE = '#FF6D1F'
const RULE = '#E5E2DC'
const GRID = '#EFECE6'
const CREAM = '#FAF7F1'

/** One full pass. Long enough that the post rests in the slot and is readable. */
const CYCLE = '11s'

const CSS = `
.awcd-fly {
  animation: awcd-fly ${CYCLE} cubic-bezier(0.22, 0.61, 0.36, 1) infinite;
  will-change: transform, opacity;
}
.awcd-cursor { animation: awcd-cursor ${CYCLE} linear infinite; }
.awcd-target { animation: awcd-target ${CYCLE} linear infinite; }
.awcd-confirm { animation: awcd-confirm ${CYCLE} linear infinite; }
.awcd-glow { animation: awcd-glow ${CYCLE} linear infinite; }

/* Travels in from over the account rail, arcs down, settles into Thu 15:00. */
@keyframes awcd-fly {
  0%   { transform: translate(-332%, -168%) scale(0.94) rotate(-3deg); opacity: 0; }
  5%   { transform: translate(-332%, -168%) scale(0.94) rotate(-3deg); opacity: 1; }
  32%  { transform: translate(-128%, -74%)  scale(1.02) rotate(-1.5deg); opacity: 1; }
  50%  { transform: translate(0, 0) scale(1.05) rotate(0deg); opacity: 1; }
  56%  { transform: translate(0, 0) scale(1) rotate(0deg); opacity: 1; }
  90%  { transform: translate(0, 0) scale(1) rotate(0deg); opacity: 1; }
  97%, 100% { transform: translate(0, 0) scale(0.97) rotate(0deg); opacity: 0; }
}

/* Rides along inside the card, lifts off the moment the post lands. */
@keyframes awcd-cursor {
  0%, 4%    { opacity: 0; }
  6%, 50%   { opacity: 1; }
  57%, 100% { opacity: 0; }
}

/* Dashed slot outline: only while something is in flight. */
@keyframes awcd-target {
  0%, 5%    { opacity: 0; }
  10%, 47%  { opacity: 1; }
  53%, 100% { opacity: 0; }
}

/* Orange wash on the drop. */
@keyframes awcd-glow {
  0%, 49%   { opacity: 0; }
  53%       { opacity: 1; }
  66%, 100% { opacity: 0; }
}

/* "Scheduled" line in the footer. */
@keyframes awcd-confirm {
  0%, 52%   { opacity: 0; transform: translateY(4px); }
  60%, 90%  { opacity: 1; transform: translateY(0); }
  96%, 100% { opacity: 0; transform: translateY(0); }
}

/* Show the finished state, hold it still. */
@media (prefers-reduced-motion: reduce) {
  .awcd-fly, .awcd-cursor, .awcd-target, .awcd-confirm, .awcd-glow { animation: none; }
  .awcd-fly { opacity: 1; transform: none; }
  .awcd-confirm { opacity: 1; transform: none; }
  .awcd-cursor, .awcd-target, .awcd-glow { display: none; }
}
`

/** Mon–Fri × five two-hour slots. Row 1 and column 1 are the headers. */
const ROWS = ['09:00', '11:00', '13:00', '15:00', '17:00']

/** day = 1-indexed Mon..Fri, slot = 1-indexed against ROWS. */
const PLACED = [
  { day: 1, slot: 1, Logo: LinkedinLogo, time: '09:00', key: 'a' },
  { day: 2, slot: 3, Logo: XLogo, time: '13:00', key: 'b' },
  { day: 3, slot: 2, Logo: InstagramLogo, time: '11:00', key: 'c' },
  { day: 5, slot: 1, Logo: LinkedinLogo, time: '09:00', key: 'd' },
] as const

/** Where the flying post lands. */
const DROP = { day: 4, slot: 4 }

const ACCOUNTS = [
  { Logo: LinkedinLogo, handle: '@iker' },
  { Logo: XLogo, handle: '@antwork' },
  { Logo: InstagramLogo, handle: '@antwork.io' },
] as const

function cell(day: number, slot: number) {
  return { gridColumn: day + 1, gridRow: slot + 1 }
}

function MetaLabel({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <span
      className={`font-sans text-[10px] font-bold tracking-[0.18em] uppercase text-[#999189] ${className}`}
    >
      {children}
    </span>
  )
}

export function CalendarDemo() {
  const t = useTranslations('aiNative.calendarDemo')
  const days = [t('days.mon'), t('days.tue'), t('days.wed'), t('days.thu'), t('days.fri')]

  return (
    <div className="w-full border border-[#E5E2DC] bg-white select-none">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />

      {/* Frame header */}
      <div
        className="flex items-center justify-between gap-4 px-4 md:px-5 py-3 border-b"
        style={{ borderColor: RULE, backgroundColor: CREAM }}
      >
        <MetaLabel>{t('title')}</MetaLabel>
        <div className="flex items-center gap-3">
          <Chevron dir="left" />
          <span className="font-mono text-[12px] text-[#1A1A1A] whitespace-nowrap">
            {t('week')}
          </span>
          <Chevron dir="right" />
        </div>
        <MetaLabel className="hidden sm:inline">{t('accountCount')}</MetaLabel>
      </div>

      {/* Body — scrolls horizontally on narrow screens rather than reflowing the grid */}
      <div className="overflow-x-auto">
        <div className="flex min-w-[660px]">
          {/* Account rail */}
          <aside
            className="hidden md:flex flex-col gap-2 w-[188px] shrink-0 p-4 border-r"
            style={{ borderColor: RULE, backgroundColor: CREAM }}
          >
            <MetaLabel>{t('accountsLabel')}</MetaLabel>
            {ACCOUNTS.map(({ Logo, handle }) => (
              <span
                key={handle}
                className="flex items-center gap-2.5 bg-white border px-2.5 py-2"
                style={{ borderColor: RULE }}
              >
                <Logo className="w-4 h-4 shrink-0" size={16} />
                <span className="font-sans text-[13px] text-[#1A1A1A] truncate">{handle}</span>
              </span>
            ))}
            <span
              className="mt-auto flex items-center justify-center gap-1.5 border border-dashed px-2.5 py-2 font-sans text-[12px]"
              style={{ borderColor: '#D8D3C9', color: '#8C857D' }}
            >
              + {t('connect')}
            </span>
          </aside>

          {/* Grid */}
          <div
            className="relative flex-1 grid"
            style={{
              gridTemplateColumns: '52px repeat(5, minmax(0, 1fr))',
              gridTemplateRows: '30px repeat(5, 62px)',
            }}
          >
            {/* Day headers */}
            {days.map((d, i) => (
              <span
                key={d}
                className="flex items-center justify-center border-b border-l"
                style={{ gridColumn: i + 2, gridRow: 1, borderColor: GRID }}
              >
                <MetaLabel>{d}</MetaLabel>
              </span>
            ))}
            <span style={{ gridColumn: 1, gridRow: 1, borderBottom: `1px solid ${GRID}` }} />

            {/* Time gutter */}
            {ROWS.map((time, r) => (
              <span
                key={time}
                className="flex items-start justify-end pr-2 pt-1.5 border-b"
                style={{ gridColumn: 1, gridRow: r + 2, borderColor: GRID }}
              >
                <span className="font-mono text-[10px] text-[#B0A99F]">{time}</span>
              </span>
            ))}

            {/* Empty cells */}
            {ROWS.map((_, r) =>
              days.map((_d, c) => (
                <span
                  key={`${r}-${c}`}
                  className="border-b border-l"
                  style={{ gridColumn: c + 2, gridRow: r + 2, borderColor: GRID }}
                />
              ))
            )}

            {/* Posts already on the calendar */}
            {PLACED.map(({ day, slot, Logo, time, key }) => (
              <span
                key={key}
                className="z-[1] m-1 flex flex-col gap-1 border px-2 py-1.5 overflow-hidden"
                style={{ ...cell(day, slot), borderColor: RULE, backgroundColor: CREAM }}
              >
                <span className="flex items-center gap-1.5">
                  <Logo className="w-3.5 h-3.5 shrink-0" size={14} />
                  <span className="font-mono text-[10px] text-[#8C857D]">{time}</span>
                </span>
                <span className="font-sans text-[11px] leading-[1.35] text-[#555555] line-clamp-2">
                  {t(`posts.${key}`)}
                </span>
              </span>
            ))}

            {/* Drop target */}
            <span
              aria-hidden
              className="awcd-target z-[2] m-1 border-[1.5px] border-dashed"
              style={{ ...cell(DROP.day, DROP.slot), borderColor: ORANGE }}
            />

            {/* Landing flash */}
            <span
              aria-hidden
              className="awcd-glow z-[2] m-1"
              style={{ ...cell(DROP.day, DROP.slot), backgroundColor: 'rgba(255,109,31,0.18)' }}
            />

            {/* The post in flight */}
            <span
              className="awcd-fly z-[3] m-1 flex flex-col gap-1 border-[1.5px] bg-white px-2 py-1.5 overflow-visible"
              style={{
                ...cell(DROP.day, DROP.slot),
                borderColor: ORANGE,
                boxShadow: '0 10px 26px -8px rgba(26,26,26,0.28)',
              }}
            >
              <span className="flex items-center gap-1.5">
                <LinkedinLogo className="w-3.5 h-3.5 shrink-0" size={14} />
                <span className="font-mono text-[10px]" style={{ color: ORANGE }}>
                  {ROWS[DROP.slot - 1]}
                </span>
              </span>
              <span className="font-sans text-[11px] leading-[1.35] text-[#1A1A1A] line-clamp-2">
                {t('posts.flying')}
              </span>

              {/* Rides with the card, lifts off on the drop */}
              <span aria-hidden className="awcd-cursor absolute -bottom-3 -right-2">
                <svg width="17" height="21" viewBox="0 0 17 21" fill="none">
                  <path
                    d="M1.5 1.2l13 8.6-5.9.9-2.6 5.6-4.5-15.1z"
                    fill="#1A1A1A"
                    stroke="#FFFFFF"
                    strokeWidth="1.3"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
            </span>
          </div>
        </div>
      </div>

      {/* Frame footer */}
      <div
        className="flex items-center justify-between gap-4 px-4 md:px-5 py-3 border-t"
        style={{ borderColor: RULE, backgroundColor: CREAM }}
      >
        <MetaLabel>{t('footerHint')}</MetaLabel>
        <span className="awcd-confirm flex items-center gap-2 whitespace-nowrap">
          <span
            className="inline-flex items-center justify-center w-4 h-4 shrink-0"
            style={{ backgroundColor: ORANGE }}
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="#FFFFFF" strokeWidth="1.8">
              <path d="M1.5 5.2l2.4 2.4L8.5 3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <span className="font-mono text-[11.5px] text-[#1A1A1A]">{t('confirm')}</span>
        </span>
      </div>
    </div>
  )
}

function Chevron({ dir }: { dir: 'left' | 'right' }) {
  return (
    <svg
      aria-hidden
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      stroke="#B0A99F"
      strokeWidth="1.5"
      className={dir === 'left' ? '' : 'rotate-180'}
    >
      <path d="M9 2.5L4.5 7 9 11.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
