'use client'

// Per-feature hero demos.
//
// Each feature page opens with the most characteristic thing in its own world
// rather than a paragraph about it: scheduling shows a calendar, connect shows
// the real installer, and these three show the artefact their feature produces.
//
// All static markup — no timers, no state. They illustrate a shape, and a
// looping animation on five different pages would read as decoration.

import React from 'react'
import { Check } from 'lucide-react'
import { raisedCardClass } from '@/components/ui/raised-button'
import { LinkedinLogo } from '@/components/socials/platform-logos'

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

/** What the person typed. */
function Said({ text }: { text: string }) {
  return (
    <p className="self-end max-w-[85%] bg-[#1A1A1A] text-[#FDFCF9] font-sans text-[14px] leading-[1.55] px-4 py-3">
      {text}
    </p>
  )
}

function Done({ children }: { children: React.ReactNode }) {
  return (
    <span
      className="inline-flex items-center gap-2 border px-3 py-1.5 font-sans text-[12.5px] text-[#1A1A1A]"
      style={{ borderColor: RULE, backgroundColor: '#FAF7F1' }}
    >
      <span
        className="inline-flex items-center justify-center w-3.5 h-3.5 shrink-0"
        style={{ backgroundColor: ORANGE }}
      >
        <Check className="w-2.5 h-2.5 text-white" strokeWidth={3.5} />
      </span>
      {children}
    </span>
  )
}

/**
 * ai-content: the exchange. One sentence in, a finished post out — which is
 * the whole claim of the feature, shown rather than described.
 */
export function ExchangeDemo({
  prompt,
  post,
  chips,
}: {
  prompt: string
  post: string
  chips: string[]
}) {
  return (
    <Frame label="In your AI">
      <div className="flex flex-col gap-4 px-5 md:px-6 py-5">
        <Said text={prompt} />
        <div
          className="self-start w-full max-w-[92%] border bg-[#FDFCF9] px-4 py-3.5"
          style={{ borderColor: RULE }}
        >
          <span className="flex items-center gap-2 mb-2.5">
            <LinkedinLogo className="w-4 h-4 shrink-0" size={16} />
            <span className="font-sans text-[10px] font-bold tracking-[0.22em] uppercase text-[#999189]">
              Draft
            </span>
          </span>
          <p className="font-sans text-[14.5px] leading-[1.6] text-[#1A1A1A] whitespace-pre-line">
            {post}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {chips.map((c) => (
            <Done key={c}>{c}</Done>
          ))}
        </div>
      </div>
    </Frame>
  )
}

/**
 * voice-profiles: the same brief written twice. The comparison is the point,
 * so both columns are shown at once rather than behind a toggle.
 */
export function VoiceCompareDemo({
  genericLabel,
  genericText,
  yoursLabel,
  yoursText,
  traits,
}: {
  genericLabel: string
  genericText: string
  yoursLabel: string
  yoursText: string
  traits: string[]
}) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-5 md:gap-6">
      <div
        className="flex flex-col gap-3 border border-dashed p-5 md:p-6 bg-[#FAF7F1]"
        style={{ borderColor: '#D8D3C9' }}
      >
        <span className="font-sans text-[10px] font-bold tracking-[0.22em] uppercase text-[#999189]">
          {genericLabel}
        </span>
        <p className="font-sans text-[14.5px] leading-[1.6] text-[#8C857D]">{genericText}</p>
      </div>
      <div className={raisedCardClass('flex flex-col gap-3 p-5 md:p-6')}>
        <span
          className="font-sans text-[10px] font-bold tracking-[0.22em] uppercase"
          style={{ color: ORANGE }}
        >
          {yoursLabel}
        </span>
        <p className="font-sans text-[14.5px] leading-[1.6] text-[#1A1A1A]">{yoursText}</p>
        <div className="flex flex-wrap gap-2 pt-1">
          {traits.map((t) => (
            <span
              key={t}
              className="font-mono text-[11.5px] px-2 py-1 border bg-[#FAF7F1] text-[#555555]"
              style={{ borderColor: RULE }}
            >
              {t}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}


/** mcp-apps: the panels that render inside the assistant. */
export function PanelsDemo({ label, panels }: { label: string; panels: string[] }) {
  return (
    <Frame label={label}>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 px-5 md:px-6 py-5">
        {panels.map((p) => (
          <div
            key={p}
            className="flex flex-col gap-2 border p-3 bg-[#FAF7F1]"
            style={{ borderColor: RULE }}
          >
            <span className="flex gap-1" aria-hidden>
              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: ORANGE }} />
              <span className="h-1.5 flex-1 rounded-full bg-[#E5E2DC]" />
            </span>
            <span className="h-1.5 w-2/3 rounded-full bg-[#E5E2DC]" aria-hidden />
            <span className="h-1.5 w-1/2 rounded-full bg-[#E5E2DC]" aria-hidden />
            <span className="font-sans text-[12px] font-semibold text-[#1A1A1A] pt-1">{p}</span>
          </div>
        ))}
      </div>
    </Frame>
  )
}

/** analytics: the numbers coming back into the chat. */
export function MetricsDemo({
  label,
  metrics,
  note,
}: {
  label: string
  metrics: Array<{ value: string; label: string }>
  note: string
}) {
  return (
    <Frame label={label}>
      <div className="flex flex-col gap-4 px-5 md:px-6 py-5">
        <div className="grid grid-cols-2 sm:grid-cols-4 divide-x" style={{ borderColor: RULE }}>
          {metrics.map((m) => (
            <span key={m.label} className="flex flex-col gap-1 px-3 first:pl-0">
              <span className="font-semibold text-[24px] leading-none text-[#1A1A1A]">{m.value}</span>
              <span className="font-sans text-[11px] text-[#777777]">{m.label}</span>
            </span>
          ))}
        </div>
        <span className="flex items-end gap-[3px] h-10" aria-hidden>
          {[38, 52, 44, 70, 61, 88, 74, 96, 82, 100].map((h, i) => (
            <span key={i} className="flex-1" style={{ height: `${h}%`, backgroundColor: i > 6 ? ORANGE : '#E5E2DC' }} />
          ))}
        </span>
        <p className="font-sans text-[13.5px] leading-[1.6] text-[#555555]">{note}</p>
      </div>
    </Frame>
  )
}

/** media: the library, attachable from the chat. */
export function MediaGridDemo({ label, note }: { label: string; note: string }) {
  const tiles = ['#FFE3CE', '#E7E3DA', '#F3D9C6', '#DFE6E2', '#F0E4D4', '#E5E2DC']
  return (
    <Frame label={label}>
      <div className="flex flex-col gap-4 px-5 md:px-6 py-5">
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
          {tiles.map((c, i) => (
            <span
              key={i}
              className="aspect-square border"
              style={{ backgroundColor: c, borderColor: RULE }}
              aria-hidden
            />
          ))}
        </div>
        <p className="font-sans text-[13.5px] leading-[1.6] text-[#555555]">{note}</p>
      </div>
    </Frame>
  )
}

/** workspaces: one account, several brands. */
export function WorkspaceSwitchDemo({
  label,
  workspaces,
  note,
}: {
  label: string
  workspaces: Array<{ name: string; accounts: string }>
  note: string
}) {
  return (
    <Frame label={label}>
      <div className="flex flex-col gap-3 px-5 md:px-6 py-5">
        {workspaces.map((w, i) => (
          <span
            key={w.name}
            className="flex items-center gap-3 border px-3 py-2.5"
            style={{
              borderColor: i === 0 ? ORANGE : RULE,
              backgroundColor: i === 0 ? '#FFF1E8' : '#FAF7F1',
            }}
          >
            <span
              className="flex items-center justify-center w-7 h-7 shrink-0 border-[1.5px] border-[#1A1A1A] font-semibold text-[12px]"
              style={{ backgroundColor: i === 0 ? ORANGE : '#FDFCF9', color: i === 0 ? '#FDFCF9' : '#1A1A1A' }}
            >
              {w.name.charAt(0)}
            </span>
            <span className="font-sans text-[14px] font-semibold text-[#1A1A1A] flex-1 truncate">{w.name}</span>
            <span className="font-mono text-[11.5px] text-[#777777] shrink-0">{w.accounts}</span>
          </span>
        ))}
        <p className="font-sans text-[13.5px] leading-[1.6] text-[#555555] pt-1">{note}</p>
      </div>
    </Frame>
  )
}
