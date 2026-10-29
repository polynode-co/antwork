'use client'

import { useState } from 'react'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Check, CheckCircle2, FileText, Loader2, MessageSquare } from 'lucide-react'
import { PLATFORM_BRAND, type SocialPlatform } from '@/components/socials/platform-brand'
import { mediaDisplayUrl } from '@/lib/media/media-display'
import { reportHandledError } from '@/lib/error-reporting'
import { cn } from '@/lib/utils'
import type { ClientReviewPost } from '@/lib/client-links/review'
import { formatClientDay } from '@/lib/client-links/format'
import { Eyebrow } from './client-link-chrome'
import { usePublishPendingCount } from './review-count'

export type ClientReviewCard = ClientReviewPost & {
  /** "Thu 22 · 12:00" in the workspace's time zone, from the server. */
  goesOutLabel: string | null
  decidedLabel: string | null
}

type Override = Pick<ClientReviewCard, 'state' | 'note' | 'decidedLabel'>

/**
 * The review half of the client page: the posts held for this client's
 * approval, each with Approve and Request changes (an inline note, no modal),
 * and what they decided in the last two weeks.
 *
 * A decision goes to `/api/client/[token]/decision`; the card takes its new
 * state at once and the server page refreshes behind it. The title and the
 * "To review" tab both count these cards (`review-count.tsx`).
 */
export function ClientReview({
  token,
  locale,
  timeZone,
  sharedBy,
  posts,
}: {
  token: string
  locale: 'en' | 'es'
  timeZone: string | null
  sharedBy: string
  posts: ClientReviewCard[]
}) {
  const t = useTranslations('clientLink')
  const router = useRouter()
  const [overrides, setOverrides] = useState<Record<string, Override>>({})
  const [noteFor, setNoteFor] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})

  const cards = posts.map((p) => ({ ...p, ...(overrides[p.id] ?? {}) }))
  const pendingCount = cards.filter((c) => c.state === 'pending').length
  usePublishPendingCount(pendingCount)
  const firstPending = cards.find((c) => c.state === 'pending')?.id
  const name = sharedBy || t('theTeam')

  const decide = async (postId: string, decision: 'approve' | 'changes') => {
    setBusy(`${decision}:${postId}`)
    setErrors((e) => ({ ...e, [postId]: '' }))
    try {
      const res = await fetch(`/api/client/${encodeURIComponent(token)}/decision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ postId, decision, ...(decision === 'changes' ? { note: note.trim() } : {}) }),
      })
      const body = (await res.json().catch(() => {
        // error-reporting: log-only — an unreadable answer is worded generically below
        return null
      })) as { error?: string; code?: string } | null
      if (!res.ok) {
        // error-reporting: log-only — the route words its own refusals for the client
        setErrors((e) => ({
          ...e,
          [postId]: body?.code === 'rate_limited' ? t('errors.rate_limited') : body?.error || t('errors.generic'),
        }))
        return
      }
      const decidedLabel = formatClientDay(new Date().toISOString(), locale, timeZone)
      setOverrides((o) => ({
        ...o,
        [postId]:
          decision === 'approve'
            ? { state: 'approved', note: null, decidedLabel }
            : { state: 'changes_requested', note: note.trim() || null, decidedLabel },
      }))
      setNoteFor(null)
      setNote('')
      router.refresh()
    } catch (error) {
      reportHandledError(error, 'client_link.decision')
      setErrors((e) => ({ ...e, [postId]: t('errors.generic') }))
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Eyebrow>{sharedBy ? t('eyebrow', { name: sharedBy }) : t('eyebrowNoName')}</Eyebrow>
        <h1 className="font-sans text-[34px] font-normal leading-[1.1] tracking-[-0.02em] text-ink md:text-[40px]">
          {t('title', { count: pendingCount })}
        </h1>
        <p className="max-w-[720px] font-sans text-[15px] leading-[1.6] text-ink-soft">
          {cards.length === 0 ? t('empty') : t('intro', { name })}
        </p>
      </div>

      {cards.map((card) => {
        const platform = card.platform && card.platform in PLATFORM_BRAND ? (card.platform as SocialPlatform) : null
        const handle = card.accountHandle || card.accountName
        const media = card.media[0]
        const pending = card.state === 'pending'
        return (
          <article
            key={card.id}
            className={cn(
              'grid grid-cols-1 border-[1.5px] bg-paper md:grid-cols-[1fr_300px]',
              card.id === firstPending ? 'border-flame border-t-[3px]' : 'border-[#D8D3C9]'
            )}
          >
            <div className="flex min-w-0 flex-col gap-3 p-6">
              {(platform || handle) && (
                <div className="flex items-center gap-2">
                  {platform && (
                    <Image src={PLATFORM_BRAND[platform].logo} alt={PLATFORM_BRAND[platform].name} width={14} height={14} className="h-[14px] w-[14px] object-contain" />
                  )}
                  {handle && <span className="truncate font-sans text-[14px] font-semibold text-ink">{handle}</span>}
                </div>
              )}
              {card.text && <p className="whitespace-pre-wrap break-words font-sans text-[15px] leading-[1.55] text-ink">{card.text}</p>}
              {media && (
                <div className="relative mt-1 aspect-[2/1] w-full overflow-hidden bg-band">
                  {media.kind === 'image' ? (
                    <Image src={mediaDisplayUrl(media.url)} alt="" fill className="object-cover" unoptimized />
                  ) : media.kind === 'video' ? (
                    <video src={mediaDisplayUrl(media.url)} className="h-full w-full object-cover" controls preload="metadata" playsInline />
                  ) : (
                    <span className="flex h-full items-center justify-center gap-2 font-sans text-[13px] text-ink-muted">
                      <FileText className="h-4 w-4" />
                      {t('mediaFile')}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-3 border-t-[1.5px] border-[#D8D3C9] p-6 md:border-l-[1.5px] md:border-t-0">
              <span className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-ink-soft">[{t('goesOut')}]</span>
              <span className="font-mono text-[14px] text-ink">{card.goesOutLabel ?? t('whenApproved')}</span>

              {pending && noteFor !== card.id && (
                <div className="mt-2 flex flex-col gap-3">
                  <button
                    type="button"
                    onClick={() => void decide(card.id, 'approve')}
                    disabled={!!busy}
                    className="flex items-center justify-center gap-2 bg-flame px-4 py-[11px] font-sans text-[14px] font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
                  >
                    {busy === `approve:${card.id}` ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                    {busy === `approve:${card.id}` ? t('approving') : t('approve')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNoteFor(card.id)
                      setNote('')
                    }}
                    disabled={!!busy}
                    className="border-[1.5px] border-ink bg-paper px-4 py-[10px] font-sans text-[14px] font-semibold text-ink transition-colors hover:bg-band disabled:opacity-60"
                  >
                    {t('requestChanges')}
                  </button>
                </div>
              )}

              {pending && noteFor === card.id && (
                <div className="mt-2 flex flex-col gap-2">
                  <label className="sr-only" htmlFor={`note-${card.id}`}>{t('noteLabel')}</label>
                  <textarea
                    id={`note-${card.id}`}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    maxLength={2000}
                    rows={4}
                    autoFocus
                    placeholder={t('notePlaceholder')}
                    className="w-full resize-y border-[1.5px] border-[#D8D3C9] bg-paper px-3 py-2 font-sans text-[14px] text-ink placeholder:text-ink-faint focus:border-ink focus:outline-none"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void decide(card.id, 'changes')}
                      disabled={!!busy || !note.trim()}
                      className="flex flex-1 items-center justify-center gap-2 bg-ink px-3 py-[9px] font-sans text-[13px] font-semibold text-paper disabled:opacity-50"
                    >
                      {busy === `changes:${card.id}` && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      {busy === `changes:${card.id}` ? t('sending') : t('sendNote')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setNoteFor(null)}
                      disabled={!!busy}
                      className="px-3 py-[9px] font-sans text-[13px] font-semibold text-ink-soft hover:text-ink disabled:opacity-50"
                    >
                      {t('cancel')}
                    </button>
                  </div>
                </div>
              )}

              {card.state === 'changes_requested' && (
                <div className="mt-1 flex flex-col gap-3">
                  <span className="flex items-center gap-2 font-sans text-[14px] font-semibold text-[#C2410C]">
                    <MessageSquare className="h-4 w-4" />
                    {t('changesRequested')}
                  </span>
                  {card.note && (
                    <blockquote className="whitespace-pre-wrap break-words bg-band px-3 py-3 font-sans text-[13px] leading-[1.5] text-ink">
                      {card.note}
                    </blockquote>
                  )}
                  <span className="font-sans text-[12.5px] text-ink-muted">{t('changesFollowUp', { name })}</span>
                </div>
              )}

              {card.state === 'approved' && (
                <div className="mt-1 flex flex-col gap-2">
                  <span className="flex items-center gap-2 font-sans text-[14px] font-semibold text-ok">
                    <CheckCircle2 className="h-4 w-4" />
                    {t('approved')}
                  </span>
                  {card.decidedLabel && (
                    <span className="font-sans text-[12.5px] text-ink-muted">{t('approvedAt', { date: card.decidedLabel })}</span>
                  )}
                </div>
              )}

              {errors[card.id] && <p className="font-sans text-[12.5px] text-danger">{errors[card.id]}</p>}
            </div>
          </article>
        )
      })}
    </section>
  )
}
