'use client'

import React from 'react'
import Image from 'next/image'
import { ArrowUp, Check, Loader2, Play } from 'lucide-react'
import { getPlatformLogo } from '@/lib/platform-utils'
import { cn } from '@/lib/utils'
import { RevealScope, composerAt, sendTimes, typedAt, useScopeClock, type Outgoing } from './motion'

export type ShotCopy = {
  chatTitle: string
  chat: string
  request: string
  stepRead: string
  reply: string
  stepDrafted: string
  stepChecked: string
  approve: string
  stepUpdated: string
  stepScheduling: string
  stepScheduled: string
  done: string
  attach: string
  stepMedia: string
  stepScheduledMore: string
  final: string
  input: string
  tableTitle: string
  tableCount: string
  colWhen: string
  colAccount: string
  colPost: string
  colStatus: string
  draft: string
  scheduled: string
  needsVideo: string
  badgeDrafting: string
  badgeDrafts: string
  badgeScheduling: string
  badgeDone: string
  badgeAll: string
  xMovedTo: string
  rows: { when: string; platform: string; post: string; status: 'scheduled' | 'needsVideo' }[]
}

const TYPE_MS = 14
const X_ROW = 3
const ROW_GAP = 330
const FLIP_GAP = 420
const VIDEO_FLIP_GAP = 450
/** The longest session on the page, so it plays faster than the other screens. */
const SPEED = 1.6

/**
 * When each beat happens, in ms from the moment the screen scrolls in. The
 * owner's three messages are typed into the box and sent, so everything after
 * each one is timed from when it lands.
 */
function timeline(copy: ShotCopy) {
  const request: Outgoing = { text: copy.request, at: 300 }
  const reqSent = sendTimes(request).sent
  const read = reqSent + 600
  const reply = read + 800
  const drafted = reply + copy.reply.length * TYPE_MS + 150
  const rowsFrom = drafted + 250
  const checked = rowsFrom + copy.rows.length * ROW_GAP + 200
  const approve: Outgoing = { text: copy.approve, at: checked + 900 }
  const appSent = sendTimes(approve).sent
  const updated = appSent + 700
  const xMoved = updated + 300
  const scheduling = xMoved + 800
  const flipsFrom = scheduling + 400
  const scheduled = flipsFrom + copy.rows.length * FLIP_GAP + 300
  const done = scheduled + 400
  const attach: Outgoing = { text: copy.attach, at: done + copy.done.length * TYPE_MS + 900 }
  const attSent = sendTimes(attach).sent
  const media = attSent + 700
  const mediaDone = media + 900
  const more = mediaDone + 300
  const videoFlipsFrom = more + 300
  const moreDone = videoFlipsFrom + 2 * VIDEO_FLIP_GAP + 200
  const final = moreDone + 300
  const end = final + copy.final.length * TYPE_MS + 500
  return {
    messages: [request, approve, attach],
    reqSent,
    read,
    reply,
    drafted,
    rowsFrom,
    checked,
    appSent,
    updated,
    xMoved,
    scheduling,
    flipsFrom,
    scheduled,
    done,
    attach: attach.at,
    attSent,
    media,
    mediaDone,
    more,
    videoFlipsFrom,
    moreDone,
    final,
    end,
  }
}

/**
 * The product, as one session: the owner types the request and sends it, the
 * agent reads the accounts, the week appears in the table as drafts, the owner
 * approves with one change, the change lands in its row, each draft turns
 * scheduled (or "needs video"), the owner attaches the reel, and the last two
 * are scheduled. It ends with all nine scheduled. Nothing reads scheduled
 * before the owner says go.
 *
 * Plays when it scrolls into view and resets once it has left; with reduced
 * motion it shows the finished session.
 */
export function ProductShot({ copy }: { copy: ShotCopy }) {
  return (
    <RevealScope>
      <Session copy={copy} />
    </RevealScope>
  )
}

function Session({ copy }: { copy: ShotCopy }) {
  const T = React.useMemo(() => timeline(copy), [copy])
  const t = useScopeClock(T.end, SPEED)
  const composer = composerAt(t, T.messages)
  const typed = (text: string, from: number) => typedAt(text, t, from, TYPE_MS)

  const rowsShown = t < T.rowsFrom ? 0 : Math.min(copy.rows.length, Math.floor((t - T.rowsFrom) / ROW_GAP) + 1)
  const flipped = t < T.flipsFrom ? 0 : Math.min(copy.rows.length, Math.floor((t - T.flipsFrom) / FLIP_GAP) + 1)
  const badge =
    t >= T.moreDone
      ? copy.badgeAll
      : t >= T.scheduled
        ? copy.badgeDone
        : t >= T.scheduling
          ? copy.badgeScheduling
          : t >= T.checked
            ? copy.badgeDrafts
            : t >= T.drafted
              ? copy.badgeDrafting
              : null
  const badgeOk = t >= T.moreDone || (t >= T.scheduled && t < T.media)

  // A demo of the app, not content: left out of the page's Markdown twin (#3295).
  return (
    <div data-md-skip className="flex w-full overflow-hidden rounded-[6px] border border-rule bg-white text-left shadow-[0_20px_60px_rgba(26,26,26,0.08)] lg:h-[560px]">
      <div className="hidden w-[52px] shrink-0 flex-col items-center gap-[18px] border-r border-rule py-3.5 md:flex" aria-hidden>
        <Image src="/logo.svg" alt="" width={22} height={22} className="h-[22px] w-[22px]" />
      </div>

      {/* The chat. New messages arrive at the bottom and push the old ones up. */}
      <div className="flex h-[560px] w-full flex-col border-rule lg:h-auto lg:w-[400px] lg:shrink-0 lg:border-r">
        <div className="flex shrink-0 flex-col gap-0.5 px-[18px] py-3.5">
          <span className="text-[14.5px] font-semibold text-ink">{copy.chatTitle}</span>
          <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-ink-muted">{copy.chat}</span>
        </div>
        <div className="flex min-h-0 flex-1 flex-col justify-end gap-3 overflow-hidden px-[18px]">
          {t >= T.reqSent && <Bubble text={copy.request} />}
          {t >= T.read && <Step done label={copy.stepRead} meta="get_post_context" />}
          {t >= T.reply && <p className="shrink-0 text-[13.5px] leading-[1.5] text-ink">{typed(copy.reply, T.reply)}</p>}
          {t >= T.drafted && <Step done={t >= T.checked} label={copy.stepDrafted} meta="create_post" />}
          {t >= T.checked && <Step done label={copy.stepChecked} meta="9 / 9" />}
          {t >= T.appSent && <Bubble text={copy.approve} />}
          {t >= T.updated && <Step done label={copy.stepUpdated} meta="update_post" />}
          {t >= T.scheduling && (
            <Step done={t >= T.scheduled} label={t >= T.scheduled ? copy.stepScheduled : copy.stepScheduling} meta="schedule_post" />
          )}
          {t >= T.done && <p className="shrink-0 text-[13.5px] leading-[1.5] text-ink">{typed(copy.done, T.done)}</p>}
          {t >= T.attSent && (
            <div className="flex shrink-0 flex-col gap-2 bg-band px-3.5 py-3">
              <ReelChip />
              <span className="text-[13.5px] leading-[1.5] text-ink">{copy.attach}</span>
            </div>
          )}
          {t >= T.media && <Step done={t >= T.mediaDone} label={copy.stepMedia} meta="add_media" />}
          {t >= T.more && <Step done={t >= T.moreDone} label={copy.stepScheduledMore} meta="schedule_post" />}
          {t >= T.final && <p className="shrink-0 text-[13.5px] leading-[1.5] text-ink">{typed(copy.final, T.final)}</p>}
        </div>
        <div className="shrink-0 px-[18px] pt-3 pb-3.5">
          <div className="flex flex-col gap-2 rounded-[6px] border border-rule-strong py-3 pl-3.5 pr-3">
            {composer && composer.message.at === T.attach && <ReelChip />}
            <div className="flex items-end gap-2.5">
              <span className={cn('min-h-[20px] flex-1 text-[13px] leading-[1.5]', composer ? 'text-ink' : 'text-ink-muted')}>
                {composer ? (
                  <>
                    {composer.text}
                    {!composer.pressing && <span className="ml-px inline-block h-[14px] w-px translate-y-[2px] bg-ink" aria-hidden />}
                  </>
                ) : (
                  copy.input
                )}
              </span>
              <span
                className={cn(
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] transition-all',
                  composer ? (composer.pressing ? 'scale-90 bg-ink' : 'bg-flame') : 'bg-[#FFC9A8]'
                )}
                aria-hidden
              >
                <ArrowUp className={cn('h-3.5 w-3.5', composer?.pressing ? 'text-white' : 'text-ink')} />
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* The week, as it fills and then gets scheduled. */}
      <div className="hidden min-w-0 flex-1 flex-col lg:flex">
        <div className="flex items-center gap-2.5 border-b border-rule px-[18px] py-3">
          <span className="text-[15px] font-semibold text-ink">{copy.tableTitle}</span>
          <span className="h-4 w-px bg-rule" />
          <span className="text-[12.5px] text-ink-muted">{rowsShown > 0 ? copy.tableCount : '—'}</span>
          <span className="flex-1" />
          {badge && (
            <span
              className={cn(
                'rounded-[3px] border px-2.5 py-1 text-[12px] font-medium',
                badgeOk ? 'border-[#BFDCC9] bg-[#E8F3EC] text-ok' : 'border-[#FFD3B8] bg-flame-tint text-flame'
              )}
            >
              {badge}
            </span>
          )}
        </div>
        <div className="text-[12.5px]" role="table">
          <div role="row" className={cn(ROW, 'bg-band text-[12px] font-medium text-ink-soft')}>
            {[copy.colWhen, copy.colAccount, copy.colPost, copy.colStatus].map((c, n) => (
              <span key={n} role="columnheader" className={cn('px-3.5 py-2.5', n < 3 && 'border-r border-rule')}>
                {c}
              </span>
            ))}
          </div>
          {copy.rows.slice(0, rowsShown).map((r, i) => {
            const isFlipped = i < flipped
            // The two waiting for video turn scheduled, one after the other,
            // once the reel is attached.
            const videoOrder = copy.rows.slice(0, i).filter((x) => x.status === 'needsVideo').length
            const gotVideo = r.status === 'needsVideo' && t >= T.videoFlipsFrom + videoOrder * VIDEO_FLIP_GAP
            const status = !isFlipped ? 'draft' : gotVideo ? 'scheduled' : r.status
            const moved = i === X_ROW && t >= T.xMoved
            const justMoved = moved && t < T.xMoved + 1400
            return (
              <div key={i} role="row" className={cn(ROW, 'motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300')}>
                <span
                  role="cell"
                  className={cn(
                    'border-r border-rule px-3.5 py-[11px] font-mono text-[12px] transition-colors duration-700',
                    justMoved && 'bg-flame-tint text-flame'
                  )}
                >
                  {moved ? copy.xMovedTo : r.when}
                </span>
                <span role="cell" className="flex items-center gap-[7px] border-r border-rule px-3.5 py-[11px] font-mono text-[12px]">
                  <Image src={getPlatformLogo(r.platform) ?? ''} alt="" width={14} height={14} unoptimized className="h-3.5 w-3.5 object-contain" />
                  nighthawkpizza
                </span>
                <span role="cell" className="truncate border-r border-rule px-3.5 py-[11px]">{r.post}</span>
                <span role="cell" className="flex items-center gap-1.5 px-3.5 py-[11px] text-[12px] text-ink-soft">
                  <span
                    className={cn(
                      'h-1.5 w-1.5 rounded-full transition-colors',
                      status === 'scheduled' ? 'bg-ok' : status === 'needsVideo' ? 'bg-[#C27C0E]' : 'bg-rule-strong'
                    )}
                  />
                  {status === 'scheduled' ? copy.scheduled : status === 'needsVideo' ? copy.needsVideo : copy.draft}
                </span>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

const ROW = 'grid grid-cols-[130px_170px_minmax(0,1fr)_124px] border-b border-rule'

function ReelChip() {
  return (
    <span className="flex w-fit items-center gap-2.5 rounded-[4px] border border-rule-strong bg-white py-1.5 pl-1.5 pr-3">
      <span className="relative h-8 w-8 overflow-hidden rounded-[3px] bg-ink">
        <Image src="/branded-visual-bold.png" alt="" fill sizes="32px" className="object-cover opacity-80" />
        <Play className="absolute left-1/2 top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 fill-white text-white" aria-hidden />
      </span>
      <span className="flex flex-col">
        <span className="font-mono text-[11.5px] text-ink">bites-reel.mp4</span>
        <span className="font-mono text-[10.5px] text-ink-muted">0:24 · 9:16</span>
      </span>
    </span>
  )
}

function Bubble({ text }: { text: string }) {
  return <p className="shrink-0 bg-band px-3.5 py-3 text-[13.5px] leading-[1.5] text-ink motion-safe:animate-in motion-safe:fade-in">{text}</p>
}

function Step({ label, meta, done }: { label: string; meta: string; done?: boolean }) {
  return (
    <div className="flex shrink-0 items-center gap-2 text-[12.5px]">
      {done ? (
        <Check className="h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden />
      ) : (
        <Loader2 className="h-3.5 w-3.5 shrink-0 text-flame motion-safe:animate-spin" aria-hidden />
      )}
      <span className="text-ink-soft">{label}</span>
      <span className="truncate font-mono text-[11.5px] text-ink-muted">{meta}</span>
    </div>
  )
}
