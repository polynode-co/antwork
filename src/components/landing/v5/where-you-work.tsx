'use client'

import React from 'react'
import Image from 'next/image'
import { ArrowUp, Search } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Appear, RevealScope, Typed, composerAt, sendTimes, typedAt, useScopeClock, type Outgoing } from './motion'

type TabId = 'terminal' | 'chat' | 'web'

export type WhereCopy = {
  tabs: { id: TabId; name: string; body: string }[]
  request: string
  callContext: string
  callCampaign: string
  callSchedule: string
  done: string
  mediaResult: string
  moreResult: string
  allDone: string
  followUp: string
  send: string
  web: {
    postTo: string
    count: string
    draft: string
    preview: string
    when: string
    schedule: string
    likes: string
    copyFor: string
    shared: string
    scheduledToast: string
    scheduledBtn: string
  }
  chatPanel: {
    request: string
    readMeta: string
    intro: string
    drafts: { platform: string; name: string; limit: number; text: string }[]
    needsVideo: string
    open: string
    approve: string
    done: string
    attach: string
    final: string
    scheduled: string
  }
  chatInput: string
  rows: { network: string; when: string; post: string; status: 'scheduled' | 'needsVideo' }[]
  scheduled: string
  needsVideo: string
}

/** How far the reader scrolls, on desktop, to move from one tab to the next. */
const STEP_VH = 75
/** Where the pinned block sits under the sticky site header. */
const PIN_TOP = 96

/**
 * "Meet your agent where you work": the same request in a terminal, a chat app
 * and Antwork's own web app, each playing out like a live session. The tool names are Antwork's real ones.
 *
 * On desktop the block pins while the reader scrolls through it, and the scroll
 * position picks the tab: down moves to the next, up back to the previous, and
 * the bar above each tab fills with the scroll. Clicking a tab scrolls there.
 * Phones keep plain tabs, since pinning a panel this tall on a small screen
 * would trap the scroll. Every panel sits in the same fixed frame, so switching
 * never changes the height.
 */
export function WhereYouWork({ copy }: { copy: WhereCopy }) {
  const n = copy.tabs.length
  const trackRef = React.useRef<HTMLDivElement>(null)
  const pinRef = React.useRef<HTMLDivElement>(null)
  const [index, setIndex] = React.useState(0)
  const [within, setWithin] = React.useState(0)
  const [pinned, setPinned] = React.useState(false)
  const tab = copy.tabs[index]?.id ?? 'terminal'

  React.useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)')
    const update = () => {
      const track = trackRef.current
      const pin = pinRef.current
      if (!mq.matches || !track || !pin) return
      const travel = track.offsetHeight - pin.offsetHeight
      const progress = Math.min(1, Math.max(0, (PIN_TOP - track.getBoundingClientRect().top) / Math.max(1, travel)))
      const scaled = progress * n
      const i = Math.min(n - 1, Math.floor(scaled))
      setIndex(i)
      setWithin(progress >= 1 ? 1 : scaled - i)
    }
    const onMedia = () => {
      setPinned(mq.matches)
      update()
    }
    onMedia()
    window.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    mq.addEventListener('change', onMedia)
    return () => {
      window.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
      mq.removeEventListener('change', onMedia)
    }
  }, [n])

  const choose = (i: number) => {
    const track = trackRef.current
    const pin = pinRef.current
    if (!pinned || !track || !pin) {
      setIndex(i)
      setWithin(1)
      return
    }
    // Scroll to just inside that tab's stretch, so the position picks it.
    const travel = track.offsetHeight - pin.offsetHeight
    const top = track.getBoundingClientRect().top + window.scrollY - PIN_TOP
    window.scrollTo({ top: top + ((i + 0.05) / n) * travel, behavior: 'smooth' })
  }

  return (
    <div
      ref={trackRef}
      className="relative"
      // Room to scroll through every tab while the block stays pinned.
      style={pinned ? { height: `calc(${n * STEP_VH}vh + 600px)` } : undefined}
    >
      <div ref={pinRef} className="flex w-full flex-col gap-8 lg:sticky lg:flex-row lg:gap-10" style={{ top: PIN_TOP }}>
        <div className="flex flex-col gap-6 lg:w-[200px] lg:shrink-0 lg:pt-1">
          <div className="flex gap-1" aria-hidden>
            {copy.tabs.map((t, i) => (
              <span key={t.id} className="relative h-0.5 w-[18px] overflow-hidden bg-rule">
                <span
                  className="absolute inset-y-0 left-0 bg-ink"
                  style={{ width: i < index ? '100%' : i === index ? `${Math.round((pinned ? within : 1) * 100)}%` : '0%' }}
                />
              </span>
            ))}
          </div>
          <div className="flex gap-5 overflow-x-auto lg:flex-col lg:gap-6" role="tablist">
            {copy.tabs.map((t, i) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={i === index}
                onClick={() => choose(i)}
                className={cn('flex shrink-0 flex-col gap-1.5 text-left transition-opacity', i === index ? 'opacity-100' : 'opacity-45 hover:opacity-80')}
              >
                <span className="text-[14.5px] font-medium text-ink">{t.name}</span>
                {i === index && <span className="hidden lg:block text-[13px] leading-[1.5] text-ink-soft">{t.body}</span>}
              </button>
            ))}
          </div>
          <p className="min-h-[60px] lg:hidden text-[13px] leading-[1.5] text-ink-soft">{copy.tabs[index]?.body}</p>
        </div>
        {/* One frame for every tab: same width, same height. A demo, so the
            page's Markdown twin leaves it out (#3295). */}
        <div data-md-skip className="h-[560px] min-w-0 overflow-hidden lg:flex-1" role="tabpanel">
          <RevealScope key={tab} className="h-full" step={300}>
            {tab === 'terminal' && <TerminalPanel copy={copy} />}
            {tab === 'chat' && <ChatPanel copy={copy} />}
            {tab === 'web' && <WebAppPanel copy={copy} />}
          </RevealScope>
        </div>
      </div>
    </div>
  )
}

function DarkWindow({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex h-full flex-col overflow-hidden rounded-[4px] bg-[#1C1B19] shadow-[0_16px_40px_rgba(26,26,26,0.15)]">
      <div className="flex h-9 shrink-0 items-center bg-[#242320] px-3.5">
        <span className="flex-1" />
        <span className="flex h-[22px] w-[260px] max-w-[60%] items-center gap-2 rounded-[3px] bg-[#2F2E2A] px-2.5">
          <Search className="h-[11px] w-[11px] text-[#8C857D]" aria-hidden />
          <span className="truncate font-mono text-[11.5px] text-[#8C857D]">{title}</span>
        </span>
        <span className="flex-1" />
        <span className="font-mono text-[12px] text-[#8C857D]">&gt;_</span>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-x-auto overflow-y-hidden px-5 pt-[18px] pb-4 max-lg:justify-end font-mono text-[12.5px] leading-[1.55] text-[#EDEAE4]">
        {children}
      </div>
    </div>
  )
}

function Call({ name, args, result }: { name: string; args: string; result: string }) {
  return (
    <div className="flex shrink-0 flex-col gap-0.5 motion-safe:animate-in motion-safe:fade-in">
      <div className="flex flex-wrap items-center gap-x-2">
        <span className="h-[9px] w-[9px] rounded-[1px] bg-[#5FB37C]" aria-hidden />
        <span className="font-bold text-white">antwork - {name}</span>
        <span className="text-[#8C857D]">{args}</span>
      </div>
      <span className="text-[#8C857D]">&nbsp;&nbsp;└ {result}</span>
    </div>
  )
}

/** The input line of a terminal agent: what is being typed, or a hint. */
function TerminalInput({ composer, hint }: { composer: ReturnType<typeof composerAt>; hint: string }) {
  return (
    <div className={cn('shrink-0 border px-3 py-2.5 transition-colors', composer?.pressing ? 'border-[#8C857D]' : 'border-[#3A3934]')}>
      {composer ? (
        <span>
          &gt; {composer.text}
          {!composer.pressing && <span className="ml-px inline-block h-[13px] w-[7px] translate-y-[2px] bg-[#EDEAE4]" aria-hidden />}
        </span>
      ) : (
        <span className="text-[#6B665E]">&gt; {hint}</span>
      )}
    </div>
  )
}

function TerminalPanel({ copy }: { copy: WhereCopy }) {
  const T = React.useMemo(() => {
    const request: Outgoing = { text: copy.request, at: 600, speed: 12 }
    const reqSent = sendTimes(request).sent
    const c1 = reqSent + 500
    const c2 = c1 + 700
    const c3 = c2 + 700
    const rows = c3 + 500
    const done = rows + copy.rows.length * 250 + 300
    const follow: Outgoing = { text: copy.followUp, at: done + 1200, speed: 22 }
    const folSent = sendTimes(follow).sent
    const media = folSent + 500
    const more = media + 800
    const flips = more + 300
    const all = flips + 900
    return { messages: [request, follow], reqSent, c1, c2, c3, rows, done, folSent, media, more, flips, all, end: all + 1500 }
  }, [copy])
  const t = useScopeClock(T.end)
  const composer = composerAt(t, T.messages)
  const rowsShown = t < T.rows ? 0 : Math.min(copy.rows.length, Math.floor((t - T.rows) / 250) + 1)
  return (
    <DarkWindow title="claude · ~/nighthawk">
      <div className="flex min-h-0 flex-1 flex-col justify-end gap-3 overflow-hidden">
        <div className="flex w-fit shrink-0 flex-col gap-0.5 border border-flame px-3 py-2.5">
          <span>✻ Welcome to Claude Code</span>
          <span className="text-[#8C857D]">cwd: ~/nighthawk · Antwork MCP connected</span>
        </div>
        {t >= T.reqSent && <p className="shrink-0">&gt; {copy.request}</p>}
        {t >= T.c1 && <Call name="get_post_context" args="(account_ids: 6)" result={copy.callContext} />}
        {t >= T.c2 && <Call name="create_post" args="(posts: 6)" result={copy.callCampaign} />}
        {t >= T.c3 && <Call name="schedule_post" args={'(campaign_id: "bites-launch")'} result={copy.callSchedule} />}
        {rowsShown > 0 && (
          <div className="ml-3 flex min-w-[520px] shrink-0 flex-col gap-1">
            {copy.rows.slice(0, rowsShown).map((r, n) => {
              // The two waiting for the reel turn scheduled once it is attached.
              const videoOrder = copy.rows.slice(0, n).filter((x) => x.status === 'needsVideo').length
              const ok = r.status === 'scheduled' || t >= T.flips + videoOrder * 400
              return (
                <div key={r.network + r.when} className="grid grid-cols-[120px_120px_1fr_120px]">
                  <span>{r.network}</span>
                  <span className="text-[#B8B2AA]">{r.when}</span>
                  <span className="truncate pr-3">{r.post}</span>
                  <span className={ok ? 'text-[#7FC79A]' : 'text-[#E8A35C]'}>{ok ? `${copy.scheduled} ✓` : copy.needsVideo}</span>
                </div>
              )
            })}
          </div>
        )}
        {t >= T.done && <p className="shrink-0">■ {copy.done}</p>}
        {t >= T.folSent && <p className="shrink-0">&gt; {copy.followUp}</p>}
        {t >= T.media && <Call name="add_media" args={'(file: "bites-reel.mp4")'} result={copy.mediaResult} />}
        {t >= T.more && <Call name="schedule_post" args="(post_ids: 2)" result={copy.moreResult} />}
        {t >= T.all && <p className="shrink-0 text-[#7FC79A]">■ {copy.allDone}</p>}
      </div>
      <TerminalInput composer={composer} hint={copy.send} />
    </DarkWindow>
  )
}

function ToolPill({ name, meta, running }: { name: string; meta?: string; running?: boolean }) {
  return (
    <span className="inline-flex w-fit shrink-0 items-center gap-2 rounded-[6px] border border-rule-strong bg-white px-2.5 py-1.5 font-mono text-[11.5px] text-ink-soft">
      <Image src="/icon-192.png" alt="" width={14} height={14} className="h-3.5 w-3.5" />
      antwork · {name}
      {meta && <span className="text-ink-muted">{meta}</span>}
      {running ? <span className="h-1.5 w-1.5 rounded-full bg-flame motion-safe:animate-pulse" /> : <span className="text-ok">✓</span>}
    </span>
  )
}

const LOGOS: Record<string, string> = {
  instagram: '/instagram-logo.svg',
  x: '/x-logo.svg',
  tiktok: '/tiktok-logo.svg',
  facebook: '/facebook-logo.svg',
}

/** Claude in a chat app: the request, the drafts as cards in the reply, the go-ahead, the video. */
function ChatPanel({ copy }: { copy: WhereCopy }) {
  const c = copy.chatPanel
  const T = React.useMemo(() => {
    const request: Outgoing = { text: c.request, at: 500 }
    const reqSent = sendTimes(request).sent
    const read = reqSent + 500
    const readDone = read + 800
    const intro = readDone + 300
    const cards = intro + c.intro.length * 14 + 200
    const approve: Outgoing = { text: c.approve, at: cards + c.drafts.length * 600 + 900 }
    const appSent = sendTimes(approve).sent
    const sched = appSent + 500
    const schedDone = sched + 800
    const done = schedDone + 300
    const attach: Outgoing = { text: c.attach, at: done + c.done.length * 14 + 900 }
    const attSent = sendTimes(attach).sent
    const media = attSent + 500
    const mediaDone = media + 800
    const more = mediaDone + 200
    const moreDone = more + 800
    const final = moreDone + 300
    return {
      messages: [request, approve, attach],
      attachAt: attach.at,
      reqSent,
      read,
      readDone,
      intro,
      cards,
      appSent,
      sched,
      schedDone,
      done,
      attSent,
      media,
      mediaDone,
      more,
      moreDone,
      final,
      end: final + c.final.length * 16 + 800,
    }
  }, [c])
  const t = useScopeClock(T.end)
  const composer = composerAt(t, T.messages)
  const userBubble =
    'ml-auto max-w-[78%] shrink-0 rounded-[14px] bg-[#F0EEE6] px-4 py-3 text-[14px] leading-[1.5] text-ink motion-safe:animate-in motion-safe:fade-in'
  return (
    <div className="flex h-full flex-col overflow-hidden rounded-[6px] border border-rule bg-[#FAF9F5] shadow-[0_16px_40px_rgba(26,26,26,0.1)]">
      <div className="flex shrink-0 items-center gap-2 border-b border-rule bg-white px-4 py-3">
        <Image src="/claude-logo.png" alt="" width={18} height={18} className="h-[18px] w-[18px]" />
        <span className="text-[13px] font-semibold text-ink">Claude</span>
        <span className="flex-1" />
        <span className="flex items-center gap-1.5 rounded-full bg-[#E8F3EC] px-2 py-0.5 text-[11px] font-semibold text-ok">
          <span className="h-1.5 w-1.5 rounded-full bg-ok" />
          Antwork
        </span>
      </div>
      {/* New messages arrive at the bottom and push the old ones up. */}
      <div className="flex min-h-0 flex-1 flex-col justify-end gap-3 overflow-hidden px-5 pt-4">
        {t >= T.reqSent && <p className={userBubble}>{c.request}</p>}
        {t >= T.read && <ToolPill name="get_post_context" meta={c.readMeta} running={t < T.readDone} />}
        {t >= T.intro && <p className="shrink-0 text-[14px] leading-[1.55] text-ink">{typedAt(c.intro, t, T.intro, 14)}</p>}
        {t >= T.cards && (
          <div className="grid shrink-0 gap-2.5 sm:grid-cols-3">
            {c.drafts.map((d, i) => {
              if (t < T.cards + i * 600) return <span key={d.platform} />
              const isVideo = d.platform === 'tiktok'
              const scheduled = isVideo ? t >= T.moreDone : t >= T.schedDone
              return (
                <div key={d.platform} className="flex flex-col gap-2 rounded-[8px] border border-rule bg-white p-3 motion-safe:animate-in motion-safe:fade-in">
                  <span className="flex items-center gap-1.5 text-[12px] font-semibold text-ink">
                    <Image src={LOGOS[d.platform]} alt="" width={14} height={14} className="h-3.5 w-3.5 object-contain" />
                    {d.name}
                    <span className="flex-1" />
                    <span className="font-mono text-[10.5px] font-normal text-ink-muted">
                      {d.text.length}/{d.limit.toLocaleString()}
                    </span>
                  </span>
                  <p className="line-clamp-3 text-[12.5px] leading-[1.45] text-ink">{d.text}</p>
                  <span className="mt-auto flex items-center justify-between pt-1 text-[11.5px]">
                    {scheduled ? (
                      <span className="font-semibold text-ok">✓ {c.scheduled}</span>
                    ) : isVideo ? (
                      <span className="text-[#B26A00]">{c.needsVideo}</span>
                    ) : (
                      <span />
                    )}
                    {!scheduled && <span className="font-semibold text-flame">{c.open} ↗</span>}
                  </span>
                </div>
              )
            })}
          </div>
        )}
        {t >= T.appSent && <p className={userBubble}>{c.approve}</p>}
        {t >= T.sched && <ToolPill name="schedule_post" running={t < T.schedDone} />}
        {t >= T.done && <p className="shrink-0 text-[14px] leading-[1.55] text-ink">{typedAt(c.done, t, T.done, 14)}</p>}
        {t >= T.attSent && (
          <div className={cn(userBubble, 'flex flex-col items-end gap-2')}>
            <VideoChip />
            {c.attach}
          </div>
        )}
        {t >= T.media && <ToolPill name="add_media" running={t < T.mediaDone} />}
        {t >= T.more && <ToolPill name="schedule_post" running={t < T.moreDone} />}
        {t >= T.final && <p className="shrink-0 text-[14px] leading-[1.55] text-ink">{typedAt(c.final, t, T.final, 16)}</p>}
      </div>
      <div className="shrink-0 px-5 pt-3 pb-4">
        <div className="flex flex-col gap-2 rounded-[12px] border border-rule-strong bg-white px-4 py-3">
          {composer && composer.message.at === T.attachAt && <VideoChip />}
          <div className="flex items-center gap-2">
            <span className={cn('min-h-[20px] flex-1 text-[13.5px]', composer ? 'text-ink' : 'text-ink-muted')}>
              {composer ? (
                <>
                  {composer.text}
                  {!composer.pressing && <span className="ml-px inline-block h-[14px] w-px translate-y-[2px] bg-ink" aria-hidden />}
                </>
              ) : (
                copy.chatInput
              )}
            </span>
            <span
              className={cn(
                'flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] transition-all',
                composer ? (composer.pressing ? 'scale-90 bg-ink' : 'bg-[#D97757]') : 'bg-[#E8C3B5]'
              )}
              aria-hidden
            >
              <ArrowUp className="h-3.5 w-3.5 text-white" />
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}

function VideoChip() {
  return (
    <span className="flex w-fit items-center gap-2 rounded-[6px] border border-rule-strong bg-white py-1 pl-1 pr-2.5">
      <span className="relative h-7 w-7 overflow-hidden rounded-[4px] bg-ink">
        <Image src="/branded-visual-bold.png" alt="" fill sizes="28px" className="object-cover opacity-80" />
      </span>
      <span className="font-mono text-[11px] text-ink">first-bite.mp4</span>
    </span>
  )
}

const WEB_ACCOUNTS = [
  { platform: 'instagram', logo: '/instagram-logo.svg', on: true },
  { platform: 'tiktok', logo: '/tiktok-logo.svg', on: true },
  { platform: 'facebook', logo: '/facebook-logo.svg', on: true },
  { platform: 'linkedin', logo: '/linkedin-logo.svg', on: false },
  { platform: 'x', logo: '/x-logo.svg', on: false },
  { platform: 'youtube', logo: '/youtube-logo.svg', on: false },
]

/**
 * Antwork's composer, where whatever an agent drafted can be checked, edited
 * and scheduled by hand: the account picker, the text, the per-network
 * preview and the schedule button, as in the app.
 */
// The Schedule button is pressed once the draft has typed in, and the
// composer confirms: the screen ends with the posts scheduled.
const WEB = { press: 6800, pressed: 7100, toast: 7300, end: 9000 }

function WebAppPanel({ copy }: { copy: WhereCopy }) {
  const w = copy.web
  const t = useScopeClock(WEB.end)
  return (
    <div className="flex h-full flex-col overflow-hidden rounded-[6px] border border-rule bg-white shadow-[0_16px_40px_rgba(26,26,26,0.1)]">
      <div className="flex h-9 shrink-0 items-center gap-3 border-b border-rule bg-band px-3.5">
        <span className="flex gap-1.5" aria-hidden>
          {['#FF5F57', '#FEBC2E', '#28C840'].map((c) => (
            <span key={c} className="h-2.5 w-2.5 rounded-full" style={{ background: c }} />
          ))}
        </span>
        <span className="flex-1" />
        <span className="flex h-[22px] w-[260px] max-w-[60%] items-center justify-center rounded-[3px] border border-rule bg-white font-mono text-[11.5px] text-ink-muted">
          antwork.io/compose
        </span>
        <span className="flex-1" />
      </div>
      <div className="grid min-h-0 flex-1 md:grid-cols-[minmax(0,1fr)_260px]">
        <div className="flex min-w-0 flex-col gap-4 p-5">
          <Appear i={0} className="flex items-center gap-2.5">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.13em] text-ink-muted">{w.postTo}</span>
            <span className="text-[12px] text-ink-muted">{w.count}</span>
          </Appear>
          <div className="flex flex-wrap gap-2.5">
            {WEB_ACCOUNTS.map((a, n) => (
              <Appear key={a.platform} as="span" i={1 + n} className="relative">
                <span
                  className={cn(
                    'relative block h-11 w-11 overflow-hidden rounded-full',
                    a.on ? 'ring-2 ring-flame ring-offset-2' : 'opacity-45'
                  )}
                >
                  <Image src="/branded-visual-bold.png" alt="" fill sizes="44px" className="object-cover object-[50%_70%]" />
                </span>
                <span className="absolute -bottom-0.5 -right-0.5 flex h-[17px] w-[17px] items-center justify-center rounded-full bg-white ring-2 ring-white">
                  <Image src={a.logo} alt="" width={11} height={11} className="h-[11px] w-[11px] object-contain" />
                </span>
              </Appear>
            ))}
          </div>
          <Appear i={7} className="flex items-center gap-2">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.13em] text-ink-muted">{w.copyFor}</span>
            <span className="rounded-[6px] border-[1.5px] border-ink bg-flame-tint px-2.5 py-1 text-[11.5px] font-semibold text-ink">{w.shared}</span>
            <span className="h-5 w-px bg-rule" />
            {WEB_ACCOUNTS.filter((a) => a.on).map((a) => (
              <span key={a.platform} className="flex h-7 w-7 items-center justify-center rounded-[6px] border border-rule bg-white">
                <Image src={a.logo} alt="" width={14} height={14} className="h-3.5 w-3.5 object-contain" />
              </span>
            ))}
          </Appear>
          <Appear i={8} className="flex min-h-[120px] flex-1 flex-col rounded-[4px] border-[1.5px] border-ink p-4">
            <Typed i={8} speed={22} text={w.draft} className="text-[14px] leading-[1.55] text-ink" />
          </Appear>
          <Appear i={14} className="flex items-center gap-2.5">
            <span className="rounded-[4px] border border-rule-strong bg-white px-3 py-2 font-mono text-[12px] text-ink">{w.when}</span>
            <span className="flex-1" />
            <span
              className={cn(
                'rounded-[4px] border-[1.5px] border-ink px-4 py-2 text-[13px] font-semibold transition-all',
                t >= WEB.pressed
                  ? 'bg-ok text-white shadow-none'
                  : t >= WEB.press
                    ? 'translate-y-[3px] bg-flame text-ink shadow-none'
                    : 'bg-flame text-ink shadow-[0_3px_0_0_theme(colors.ink.DEFAULT)]'
              )}
            >
              {t >= WEB.pressed ? `✓ ${w.scheduledBtn}` : w.schedule}
            </span>
          </Appear>
          {t >= WEB.toast && (
            <div className="flex items-center gap-2 rounded-[4px] border border-[#BFDCC9] bg-[#E8F3EC] px-3 py-2 text-[12.5px] font-semibold text-ok motion-safe:animate-in motion-safe:fade-in">
              <span className="h-1.5 w-1.5 rounded-full bg-ok" />
              {w.scheduledToast}
            </div>
          )}
        </div>
        <div className="hidden min-h-0 flex-col gap-3 overflow-hidden border-l border-rule bg-band p-4 md:flex">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.13em] text-ink-muted">{w.preview}</span>
          <Appear i={10} className="overflow-hidden rounded-[4px] border border-rule bg-white">
            <div className="flex items-center gap-2 px-2.5 py-2">
              <span className="relative h-6 w-6 overflow-hidden rounded-full">
                <Image src="/branded-visual-bold.png" alt="" fill sizes="24px" className="object-cover object-[50%_70%]" />
              </span>
              <span className="text-[11.5px] font-semibold text-ink">nighthawkpizza</span>
            </div>
            <div className="relative aspect-[4/3]">
              <Image src="/branded-visual-bold.png" alt="" fill sizes="230px" className="object-cover" />
            </div>
            <p className="px-2.5 pt-2 text-[11px] font-semibold text-ink">{w.likes}</p>
            {/* Cut where Instagram's feed would, rather than by the card's height. */}
            <p className="px-2.5 pt-1 pb-3 text-[11px] leading-[1.45] text-ink">
              <span className="font-semibold">nighthawkpizza </span>
              {w.draft.length > 60 ? `${w.draft.slice(0, 60).trimEnd()}… ` : w.draft}
              {w.draft.length > 60 && <span className="text-ink-muted">more</span>}
            </p>
          </Appear>
        </div>
      </div>
    </div>
  )
}
