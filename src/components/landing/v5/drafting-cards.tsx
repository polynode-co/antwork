'use client'

import React from 'react'
import Image from 'next/image'
import { ArrowRight, Check, Loader2 } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { getPlatformLogo } from '@/lib/platform-utils'
import { cn } from '@/lib/utils'
import { RevealScope, typedAt, useScopeClock } from './motion'

export type DraftingCopy = {
  routeTitle: string
  routeBody: string
  routeLink: string
  routeAsk: string
  routeChecking: string
  routeBest: string
  routes: { platform: string; best: string; what: string; skip?: boolean }[]
  routeDone: string
  learnTitle: string
  learnBody: string
  learnLink: string
  learnPosts: { label: string; text: string; result: string; height: number; best?: boolean; built?: boolean }[]
  learnInsight: string
  learnBuilt: string
  learnLoop: string
}

/**
 * The drafting section's two pictures, each a short story that plays as it
 * scrolls in: the agent routing one request account by account, and three
 * posts in a row where the results of one shape the next.
 */
export function DraftingCards({ copy }: { copy: DraftingCopy }) {
  return (
    <div className="grid gap-3.5 md:grid-cols-2">
      <Card title={copy.routeTitle} body={copy.routeBody} link={copy.routeLink} href="/features/ai-content">
        <Routing copy={copy} />
      </Card>
      <Card title={copy.learnTitle} body={copy.learnBody} link={copy.learnLink} href="/features/analytics">
        <Learning copy={copy} />
      </Card>
    </div>
  )
}

function Card({ title, body, link, href, children }: { title: string; body: string; link: string; href: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col border border-rule bg-band text-left">
      <RevealScope className="relative h-[480px] overflow-hidden sm:h-[380px]">
        <div aria-hidden className="absolute inset-0 p-6">
          {children}
        </div>
      </RevealScope>
      <div className="flex flex-col gap-2.5 border-t border-rule px-6 pt-6 pb-7">
        <h3 className="text-[18px] font-medium text-ink">{title}</h3>
        <p className="text-[13.5px] leading-[1.55] text-ink-soft">{body}</p>
        <Link href={href as never} className="inline-flex w-fit items-center gap-1.5 pt-2 text-[13px] font-semibold text-ink hover:text-flame">
          {link}
          <ArrowRight className="h-3 w-3" aria-hidden />
        </Link>
      </div>
    </div>
  )
}

const ASK_TYPE_MS = 28
const ROUTE = { ask: 300, checking: 1800, firstRow: 2500, rowGap: 1400, lookMs: 700, end: 10000 }

/**
 * One request, routed: for each account in turn the agent looks at the best
 * recent post (what made it work), then decides what that account gets.
 */
function Routing({ copy }: { copy: DraftingCopy }) {
  const t = useScopeClock(ROUTE.end)
  const askDone = ROUTE.ask + copy.routeAsk.length * ASK_TYPE_MS
  const allDecided = ROUTE.firstRow + copy.routes.length * ROUTE.rowGap
  return (
    <div className="flex h-full flex-col gap-2.5">
      <p className="ml-auto max-w-[85%] rounded-[14px] bg-[#F0EEE6] px-3.5 py-2.5 text-[13px] leading-[1.45] text-ink">
        {typedAt(copy.routeAsk, t, ROUTE.ask, ASK_TYPE_MS) || ' '}
        {t < askDone && <span className="ml-px inline-block h-[13px] w-px translate-y-[2px] bg-ink" />}
      </p>
      {t >= ROUTE.checking && (
        <span className="flex items-center gap-2 text-[12px] text-ink-soft motion-safe:animate-in motion-safe:fade-in">
          {t >= allDecided ? <Check className="h-3.5 w-3.5 text-ok" /> : <Loader2 className="h-3.5 w-3.5 text-flame motion-safe:animate-spin" />}
          {copy.routeChecking}
          <span className="font-mono text-[11px] text-ink-muted">get_post_context</span>
        </span>
      )}
      <div className="flex flex-col gap-1.5">
        {copy.routes.map((r, i) => {
          const start = ROUTE.firstRow + i * ROUTE.rowGap
          if (t < start) return null
          const decided = t >= start + ROUTE.lookMs
          return (
            <div
              key={r.platform}
              className={cn(
                'flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-[6px] border bg-white px-2.5 py-2 transition-colors motion-safe:animate-in motion-safe:fade-in sm:flex-nowrap',
                !decided ? 'border-flame' : r.skip ? 'border-rule' : 'border-rule-strong'
              )}
            >
              <Image src={getPlatformLogo(r.platform) ?? ''} alt="" width={18} height={18} unoptimized className="h-[18px] w-[18px] shrink-0 object-contain" />
              {/* What the agent looked at: the account's best recent post. */}
              <span className="flex min-w-0 flex-1 items-center gap-2">
                <span className="relative h-7 w-7 shrink-0 overflow-hidden rounded-[3px] bg-band">
                  <Image src="/branded-visual-bold.png" alt="" fill sizes="28px" className="object-cover" />
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="font-mono text-[9.5px] uppercase tracking-[0.08em] text-ink-muted">{copy.routeBest}</span>
                  <span className="truncate text-[11.5px] text-ink-soft">{r.best}</span>
                </span>
              </span>
              <span className={cn('hidden shrink-0 text-[12px] sm:inline', decided ? 'text-ink-muted' : 'text-flame')}>→</span>
              {/* What it decided. */}
              <span
                className={cn(
                  'w-full shrink-0 truncate pl-[28px] text-[12.5px] font-semibold transition-opacity sm:w-[38%] sm:pl-0',
                  decided ? 'opacity-100' : 'opacity-0',
                  r.skip ? 'text-ink-muted line-through decoration-rule-strong' : 'text-ink'
                )}
              >
                {r.what}
              </span>
            </div>
          )
        })}
      </div>
      {t >= allDecided + 300 && (
        <span className="mt-auto flex w-fit items-center gap-2 rounded-full border border-[#BFDCC9] bg-[#E8F3EC] px-3 py-1.5 text-[12px] font-semibold text-ok motion-safe:animate-in motion-safe:fade-in">
          <Check className="h-3.5 w-3.5" />
          {copy.routeDone}
        </span>
      )}
    </div>
  )
}

const LEARN = { postGap: 2600, resultMs: 1300, end: 10500 }

/**
 * Three posts in a row. Each goes out and its result comes back as a bar;
 * after the second, the agent names what worked, and the third is built on
 * it and lands above the first.
 */
function Learning({ copy }: { copy: DraftingCopy }) {
  const t = useScopeClock(LEARN.end)
  const posts = copy.learnPosts
  const at = (i: number) => 300 + i * LEARN.postGap
  // The insight arrives between the second post's result and the third post.
  const insightAt = at(1) + LEARN.resultMs + 600
  const loopAt = at(2) + LEARN.resultMs + 600
  return (
    <div className="flex h-full flex-col gap-3">
      <div className="grid grid-cols-3 gap-2.5">
        {posts.map((p, i) => {
          const out = t >= at(i)
          const resulted = t >= at(i) + LEARN.resultMs
          return (
            <div key={p.label} className={cn('flex flex-col gap-2 transition-opacity duration-500', out ? 'opacity-100' : 'opacity-25')}>
              <div
                className={cn(
                  'flex h-[92px] flex-col gap-1.5 rounded-[6px] border bg-white p-2.5',
                  p.built && out ? 'border-ink' : 'border-rule'
                )}
              >
                <span className="flex items-center gap-1.5 truncate whitespace-nowrap font-mono text-[9.5px] uppercase tracking-[0.06em] text-ink-muted">
                  <Image src={getPlatformLogo('instagram') ?? ''} alt="" width={11} height={11} unoptimized className="h-[11px] w-[11px]" />
                  {p.label}
                </span>
                <p className="line-clamp-3 text-[11.5px] leading-[1.4] text-ink">{p.text}</p>
              </div>
              {/* The result, as a bar that grows once the post has been out a while. */}
              <div className="flex h-[96px] items-end rounded-[4px] bg-white/60 px-3">
                <span
                  className={cn('w-full rounded-t-[3px] transition-all duration-700 ease-out', p.best || p.built ? 'bg-flame' : 'bg-[#D8D3C9]')}
                  style={{ height: resulted ? `${p.height * 100}%` : '0%' }}
                />
              </div>
              <span className={cn('text-[11px] font-semibold transition-opacity', resulted ? 'opacity-100' : 'opacity-0', p.best || p.built ? 'text-flame' : 'text-ink-muted')}>
                {p.result}
              </span>
            </div>
          )
        })}
      </div>
      {t >= insightAt && (
        <div className="flex items-start gap-2 rounded-[6px] border border-[#FFD3B8] bg-flame-tint px-3 py-2.5 motion-safe:animate-in motion-safe:fade-in">
          <span className="mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full bg-flame" />
          <span className="text-[12.5px] leading-[1.45] text-ink">
            {typedAt(copy.learnInsight, t, insightAt, 18)}
            {t >= at(2) && <span className="ml-2 font-mono text-[10px] uppercase tracking-[0.08em] text-flame">→ {copy.learnBuilt}</span>}
          </span>
        </div>
      )}
      {t >= loopAt && (
        <span className="mt-auto flex w-fit items-center gap-2 rounded-full border border-[#BFDCC9] bg-[#E8F3EC] px-3 py-1.5 text-[12px] font-semibold text-ok motion-safe:animate-in motion-safe:fade-in">
          <Check className="h-3.5 w-3.5" />
          {copy.learnLoop}
        </span>
      )}
    </div>
  )
}
