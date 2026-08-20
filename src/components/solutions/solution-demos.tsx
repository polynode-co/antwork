'use client'

// Per-solution hero demos.
//
// The feature demos show what a capability produces. These show what a working
// week looks like for one kind of reader, because that is what an audience page
// has to earn: the visitor should recognise their own situation before they
// read a word of copy.
//
// Same rules as feature-demos.tsx — static markup, no timers, no state.

import React from 'react'
import { Check, Clock } from 'lucide-react'
import { raisedCardClass } from '@/components/ui/raised-button'
import {
  LinkedinLogo,
  InstagramLogo,
  XLogo,
  TiktokLogo,
  YoutubeLogo,
} from '@/components/socials/platform-logos'

const ORANGE = '#FF6D1F'
const RULE = '#E5E2DC'

function Frame({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className={raisedCardClass('flex flex-col overflow-hidden !p-0')}>
      <div
        className="flex items-center gap-2.5 px-4 py-2.5 border-b bg-[#FAF7F1]"
        style={{ borderColor: RULE }}
      >
        <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: ORANGE }} />
        <span className="font-sans text-[10px] font-bold tracking-[0.22em] uppercase text-[#999189]">
          {label}
        </span>
      </div>
      {children}
    </div>
  )
}

/**
 * agencies: the roster. Every client is a separate workspace with its own
 * voice and its own approval state — the thing that makes running ten brands
 * different from running one, shown as ten rows rather than claimed in a
 * sentence.
 */
export function ClientRosterDemo({
  label,
  clients,
  note,
}: {
  label: string
  clients: Array<{ name: string; voice: string; status: string; pending?: boolean }>
  note: string
}) {
  return (
    <Frame label={label}>
      <div className="flex flex-col gap-2.5 px-5 md:px-6 py-5">
        {clients.map((c, i) => (
          <span
            key={c.name}
            className="flex flex-wrap items-center gap-x-3 gap-y-2 border px-3 py-2.5"
            style={{
              borderColor: i === 0 ? ORANGE : RULE,
              backgroundColor: i === 0 ? '#FFF1E8' : '#FAF7F1',
            }}
          >
            <span
              className="flex items-center justify-center w-7 h-7 shrink-0 border-[1.5px] border-[#1A1A1A] font-semibold text-[12px]"
              style={{
                backgroundColor: i === 0 ? ORANGE : '#FDFCF9',
                color: i === 0 ? '#FDFCF9' : '#1A1A1A',
              }}
            >
              {c.name.charAt(0)}
            </span>
            <span className="font-sans text-[14px] font-semibold text-[#1A1A1A] flex-1 min-w-[90px] truncate">
              {c.name}
            </span>
            <span
              className="font-mono text-[11px] px-2 py-0.5 border text-[#555555] shrink-0"
              style={{ borderColor: RULE, backgroundColor: '#FDFCF9' }}
            >
              {c.voice}
            </span>
            <span
              className="inline-flex items-center gap-1.5 font-sans text-[11.5px] font-semibold shrink-0"
              style={{ color: c.pending ? ORANGE : '#777777' }}
            >
              {c.pending ? (
                <Clock className="w-3 h-3" strokeWidth={2.5} />
              ) : (
                <Check className="w-3 h-3" strokeWidth={3} />
              )}
              {c.status}
            </span>
          </span>
        ))}
        <p className="font-sans text-[13.5px] leading-[1.6] text-[#555555] pt-1">{note}</p>
      </div>
    </Frame>
  )
}

/**
 * businesses: one sitting, a week of posts. The reader's objection is time, so
 * the demo is a clock — one instruction on the left, the week it produced on
 * the right.
 */
export function WeekInOneSittingDemo({
  label,
  prompt,
  days,
  note,
}: {
  label: string
  prompt: string
  days: Array<{ day: string; post: string; platform: 'linkedin' | 'instagram' | 'x' }>
  note: string
}) {
  const Logo = { linkedin: LinkedinLogo, instagram: InstagramLogo, x: XLogo }
  return (
    <Frame label={label}>
      <div className="flex flex-col gap-4 px-5 md:px-6 py-5">
        <p className="self-end max-w-[85%] bg-[#1A1A1A] text-[#FDFCF9] font-sans text-[14px] leading-[1.55] px-4 py-3">
          {prompt}
        </p>
        <div className="flex flex-col">
          {days.map((d, i) => {
            const PlatformLogo = Logo[d.platform]
            return (
              <span
                key={d.day}
                className="flex items-center gap-3 py-2.5"
                style={{ borderTop: i === 0 ? 'none' : `1px solid ${RULE}` }}
              >
                <span className="font-sans text-[10px] font-bold tracking-[0.2em] uppercase text-[#999189] w-11 shrink-0">
                  {d.day}
                </span>
                <PlatformLogo className="w-4 h-4 shrink-0" size={16} />
                <span className="font-sans text-[13.5px] leading-[1.5] text-[#1A1A1A] flex-1">
                  {d.post}
                </span>
                <span
                  className="inline-flex items-center justify-center w-4 h-4 shrink-0"
                  style={{ backgroundColor: ORANGE }}
                  aria-hidden
                >
                  <Check className="w-2.5 h-2.5 text-white" strokeWidth={3.5} />
                </span>
              </span>
            )
          })}
        </div>
        <p className="font-sans text-[13.5px] leading-[1.6] text-[#555555]">{note}</p>
      </div>
    </Frame>
  )
}

/**
 * content-creators: the fan-out. One thing they already made, on the left;
 * the platform-shaped pieces it becomes, on the right. The creator's objection
 * is that repurposing sounds like reposting, so each output is shaped
 * differently rather than being the same text five times.
 */
export function RepurposeFanDemo({
  label,
  sourceLabel,
  sourceTitle,
  outputs,
  note,
}: {
  label: string
  sourceLabel: string
  sourceTitle: string
  outputs: Array<{ platform: 'linkedin' | 'instagram' | 'x' | 'tiktok' | 'youtube'; shape: string }>
  note: string
}) {
  const Logo = {
    linkedin: LinkedinLogo,
    instagram: InstagramLogo,
    x: XLogo,
    tiktok: TiktokLogo,
    youtube: YoutubeLogo,
  }
  return (
    <Frame label={label}>
      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-5 md:gap-6 px-5 md:px-6 py-5">
        <div
          className="flex flex-col gap-2.5 border border-dashed p-4 self-start"
          style={{ borderColor: '#D8D3C9', backgroundColor: '#FAF7F1' }}
        >
          <span className="font-sans text-[10px] font-bold tracking-[0.22em] uppercase text-[#999189]">
            {sourceLabel}
          </span>
          <span className="flex items-center gap-2">
            <YoutubeLogo className="w-4 h-4 shrink-0" size={16} />
            <span className="font-sans text-[14px] font-semibold text-[#1A1A1A] leading-[1.4]">
              {sourceTitle}
            </span>
          </span>
          <span className="flex items-end gap-[3px] h-6 pt-1" aria-hidden>
            {[40, 66, 52, 88, 61, 74, 96].map((h, i) => (
              <span key={i} className="flex-1" style={{ height: `${h}%`, backgroundColor: '#E5E2DC' }} />
            ))}
          </span>
        </div>
        <div className="flex flex-col gap-2">
          {outputs.map((o) => {
            const PlatformLogo = Logo[o.platform]
            return (
              <span
                key={o.platform + o.shape}
                className="flex items-center gap-2.5 border px-3 py-2"
                style={{ borderColor: RULE, backgroundColor: '#FDFCF9' }}
              >
                <PlatformLogo className="w-4 h-4 shrink-0" size={16} />
                <span className="font-sans text-[13px] text-[#1A1A1A] flex-1">{o.shape}</span>
              </span>
            )
          })}
        </div>
      </div>
      <p className="font-sans text-[13.5px] leading-[1.6] text-[#555555] px-5 md:px-6 pb-5">
        {note}
      </p>
    </Frame>
  )
}
