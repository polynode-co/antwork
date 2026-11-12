'use client'

import React from 'react'
import Image from 'next/image'
import type { User } from 'firebase/auth'
import { PLATFORM_BRAND, type SocialPlatform } from '@/components/socials/platform-brand'
import { cn } from '@/lib/utils'

/**
 * The small pieces Report issue, Request a feature and Support share (v3 help
 * frames in antwork.pen: WrKQk, f8N8NO, ps8z4).
 */

/** A network's real mark, square. */
export function PlatformMark({ platform, size = 14 }: { platform: string; size?: number }) {
  const brand = PLATFORM_BRAND[platform as SocialPlatform]
  if (!brand) return null
  return (
    <Image src={brand.logo} alt={brand.name} width={size} height={size} className="shrink-0 object-contain" style={{ width: size, height: size }} />
  )
}

export const platformName = (platform: string): string => PLATFORM_BRAND[platform as SocialPlatform]?.name ?? platform

/** `[REPORT ISSUE]`: the bracketed mono eyebrow over a v3 dialog or card title. */
export function BracketEyebrow({ children }: { children: React.ReactNode }) {
  return (
    <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-muted">
      [{children}]
    </span>
  )
}

/** A mono, letter-spaced caption: section tags ("FROM THE CHANGELOG"), table heads, "OPTIONAL". */
export function MonoCaption({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span className={cn('font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted', className)}>{children}</span>
  )
}

/** The square icon box beside a dialog title: flame while asking, green once sent. */
export function TitleIcon({ done, children }: { done: boolean; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        'w-8 h-8 shrink-0 flex items-center justify-center rounded-[6px] border',
        done ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-flame-tint border-flame/30 text-flame',
      )}
    >
      {children}
    </span>
  )
}

export const fieldClass =
  'w-full px-3 py-2.5 bg-white border border-rule rounded-[6px] font-sans text-[14px] leading-[1.5] text-ink placeholder:text-ink-faint caret-flame resize-none focus:outline-none focus:border-ink disabled:opacity-50'

/** A small grey chip naming one thing sent along with a message. */
export function ContextChip({ children }: { children: React.ReactNode }) {
  return (
    <span className="px-1.5 py-[3px] rounded-[4px] bg-white border border-rule font-mono text-[11px] text-ink-soft whitespace-nowrap">
      {children}
    </span>
  )
}

export type FeedbackResult = 'ok' | 'rate_limited'

/**
 * POST /api/user/feature-request: Report issue (`issue`) and Request a
 * feature (`feature`). Emailed to Iker with the person as reply-to; nothing
 * is stored. Throws on any other failure, for the caller to report.
 */
export async function sendFeedback(
  user: User,
  body: { kind: 'feature' | 'issue'; request: string; why: string; workspaceId?: string | null },
): Promise<FeedbackResult> {
  const token = await user.getIdToken()
  const response = await fetch('/api/user/feature-request', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ ...body, page: window.location.pathname }),
  })
  if (response.status === 429) return 'rate_limited'
  if (!response.ok) throw new Error(`${body.kind} feedback failed: ${response.status}`)
  return 'ok'
}

/** "12 Nov · 10:42", the stamp on what was just sent. */
export function sentStamp(date: Date, locale: string): string {
  const day = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(date).replace('.', '')
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hour12: false }).format(date)
  return `${day} · ${time}`
}

/** The page a report came from, named by its first segment under the workspace ("posts"). */
export function pageSegment(pathname: string): string {
  return pathname.match(/\/workspace\/[^/]+\/([^/?#]+)/)?.[1] ?? ''
}
