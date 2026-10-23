import React from 'react'
import Image from 'next/image'
import { CalendarCheck, ChevronDown, CircleAlert, FileText, Play, RotateCw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { samplePhotoSrc, type AskCards as AskCardsData, type AskMedia, type SamplePhoto } from '@/lib/automate-ask-cards'

/**
 * "Then ask for anything" on a leaf page: five cards, each led by one thing to
 * say and a picture of what happens. Copy and the rules behind it live in
 * `src/lib/automate-ask-cards.ts`; this only draws them.
 */
export interface AskCardsLabels {
  kicker: { attach: string; voice: string; when: string; privacy: string; learn: string; rhythm: string; fix: string }
  scheduled: string
  fix: { ask: string; caption: string; failed: (p: string) => string; retried: string }
}

type MarkAsset = { src: string; invert: boolean } | null

export function AskCards({
  cards,
  clientName,
  platformName,
  platformMark,
  labels,
}: {
  cards: AskCardsData
  clientName: string
  platformName: string
  platformMark: MarkAsset
  labels: AskCardsLabels
}) {
  const fill = (s: string) => s.split('{c}').join(clientName)
  const { attach, voice, third, fourth } = cards
  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_440px] gap-5">
        <Card tone="dark" kicker={labels.kicker.attach} ask={attach.ask} caption={fill(attach.caption)}>
          <MediaVisual media={attach.media} />
        </Card>
        <Card tone="tint" kicker={labels.kicker.voice} ask={voice.ask} caption={fill(voice.caption)}>
          <PastPosts kind={voice.past} />
        </Card>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {third.kind === 'when' ? (
          <Card tone="plain" kicker={labels.kicker.when} ask={third.ask} caption={fill(third.caption)}>
            <Scheduled slot={third.slot} thumb={third.thumb} label={labels.scheduled} mark={platformMark} platformName={platformName} />
          </Card>
        ) : (
          <Card tone="plain" kicker={labels.kicker.privacy} ask={third.ask} caption={fill(third.caption)}>
            <div className="flex flex-col bg-white border border-rule-strong rounded-[10px]">
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <span className="font-sans text-[13.5px] font-semibold text-ink">{third.who}</span>
                <span className="flex items-center gap-1.5 px-2.5 py-1 border border-rule-strong rounded-[6px] font-sans text-[13px] text-ink-muted">
                  {third.choose}
                  <ChevronDown aria-hidden="true" className="w-3.5 h-3.5 text-ink" strokeWidth={2} />
                </span>
              </div>
              {third.toggles.map((toggle) => (
                <div key={toggle} className="flex items-center justify-between px-3.5 py-2 border-t border-rule">
                  <span className="font-sans text-[13.5px] text-ink">{toggle}</span>
                  <span aria-hidden="true" className="w-[34px] h-5 p-0.5 rounded-full bg-rule-strong">
                    <span className="block w-4 h-4 rounded-full bg-white" />
                  </span>
                </div>
              ))}
            </div>
          </Card>
        )}
        {fourth.kind === 'learn' ? (
          <Card tone="plain" kicker={labels.kicker.learn} ask={fourth.ask} caption={fill(fourth.caption)}>
            <div aria-hidden="true" className="flex items-end gap-1.5 h-[110px]">
              {[30, 46, 26, 70, 40, 104, 52, 36, 60].map((h, i) => (
                <span key={i} className={cn('flex-1 rounded-t-[3px]', h === 104 ? 'bg-flame' : 'bg-rule-strong')} style={{ height: h }} />
              ))}
            </div>
          </Card>
        ) : (
          <Card tone="plain" kicker={labels.kicker.rhythm} ask={fourth.ask} caption={fill(fourth.caption)}>
            <ul className="flex flex-col bg-white border border-rule-strong rounded-[10px]">
              {fourth.slots.map(([day, time], i) => (
                <li key={day} className={cn('flex items-center gap-2.5 px-3.5 py-2', i > 0 && 'border-t border-rule')}>
                  <SmallMark mark={platformMark} label={platformName} />
                  <span className="flex-1 font-sans text-[14px] font-semibold text-ink">{day}</span>
                  <span className="font-mono text-[12.5px] text-ink-soft">{time}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}
        <Card tone="plain" kicker={labels.kicker.fix} ask={labels.fix.ask} caption={labels.fix.caption}>
          <div className="flex flex-col items-start gap-2">
            <span className="flex items-center gap-2 px-3 py-2 rounded-[7px] bg-[#FBEAE6] font-sans text-[13.5px] font-medium text-ink">
              <CircleAlert aria-hidden="true" className="w-[15px] h-[15px] text-[#C4402F]" strokeWidth={2} />
              {labels.fix.failed(platformName)}
            </span>
            <span className="flex items-center gap-2 px-3 py-2 rounded-[7px] bg-ok/10 font-sans text-[13.5px] font-medium text-ink">
              <RotateCw aria-hidden="true" className="w-[15px] h-[15px] text-ok" strokeWidth={2} />
              {labels.fix.retried}
            </span>
          </div>
        </Card>
      </div>
    </div>
  )
}

function Card({
  tone,
  kicker,
  ask,
  caption,
  children,
}: {
  tone: 'dark' | 'tint' | 'plain'
  kicker: string
  ask: string
  caption: string
  children: React.ReactNode
}) {
  const dark = tone === 'dark'
  return (
    <div
      className={cn(
        'flex flex-col gap-4 p-6 md:p-7 rounded-[18px] overflow-hidden',
        dark ? 'bg-ink' : tone === 'tint' ? 'bg-flame-tint' : 'bg-white border border-rule-strong'
      )}
    >
      <span className={cn('font-mono text-[11.5px] font-semibold tracking-[0.1em] uppercase', dark ? 'text-flame' : 'text-ink-soft')}>
        {kicker}
      </span>
      <p className={cn('font-ibm-plex text-[21px] md:text-[24px] font-semibold leading-[1.25]', dark ? 'text-white' : 'text-ink')}>
        &ldquo;{ask}&rdquo;
      </p>
      {children}
      <p className={cn('mt-auto pt-1 font-sans text-[14.5px] leading-[22px]', dark ? 'text-[#EDEAE4]' : 'text-ink-soft')}>{caption}</p>
    </div>
  )
}

function Photo({ photo, className }: { photo: SamplePhoto; className?: string }) {
  return (
    <span className={cn('relative block overflow-hidden rounded-[10px] bg-band', className)}>
      <Image src={samplePhotoSrc(photo)} alt="" fill sizes="(min-width: 1024px) 280px, 50vw" className="object-cover" />
    </span>
  )
}

function MediaVisual({ media }: { media: AskMedia }) {
  if (media.kind === 'photos') {
    return (
      <div className={cn('grid gap-2.5', media.photos.length === 3 ? 'grid-cols-3' : 'grid-cols-2')}>
        {media.photos.map((p) => (
          <Photo key={p} photo={p} className="h-[120px] md:h-[150px]" />
        ))}
      </div>
    )
  }
  if (media.kind === 'pdf-photo') {
    return (
      <div className="grid grid-cols-2 gap-2.5">
        <span className="flex flex-col justify-end gap-2 h-[120px] md:h-[150px] p-4 bg-white rounded-[10px]">
          <FileText aria-hidden="true" className="w-7 h-7 text-[#C4402F]" strokeWidth={1.75} />
          <span className="font-sans text-[13.5px] font-semibold text-ink">{media.file}</span>
          <span className="font-mono text-[11px] text-ink-muted">{media.pages}</span>
        </span>
        <Photo photo={media.photo} className="h-[120px] md:h-[150px]" />
      </div>
    )
  }
  return (
    <span className="relative block h-[200px] overflow-hidden rounded-[10px] bg-band">
      <Image src={samplePhotoSrc(media.poster)} alt="" fill sizes="(min-width: 1024px) 640px, 100vw" className="object-cover" />
      <span className="absolute inset-0 flex items-center justify-center">
        <span className="flex items-center justify-center w-11 h-11 rounded-full bg-ink/80">
          <Play aria-hidden="true" className="w-5 h-5 text-white fill-white" strokeWidth={2} />
        </span>
      </span>
    </span>
  )
}

function PastPosts({ kind }: { kind: 'photos' | 'text' }) {
  const photos: SamplePhoto[] = ['soup', 'risotto', 'squash', 'dining']
  return (
    <div aria-hidden="true" className="grid grid-cols-4 gap-1.5">
      {photos.map((p) =>
        kind === 'photos' ? (
          <Photo key={p} photo={p} className="h-[84px] rounded-[8px]" />
        ) : (
          <span key={p} className="flex flex-col gap-1.5 h-[84px] p-2.5 bg-white rounded-[8px]">
            {['w-full', 'w-full', 'w-full', 'w-1/3'].map((w, i) => (
              <span key={i} className={cn('h-1.5 rounded-full bg-rule-strong', w)} />
            ))}
          </span>
        )
      )}
    </div>
  )
}

function Scheduled({
  slot,
  thumb,
  label,
  mark,
  platformName,
}: {
  slot: string
  thumb: SamplePhoto | null
  label: string
  mark: MarkAsset
  platformName: string
}) {
  return (
    <div className="flex items-center gap-3.5 p-3.5 bg-flame-tint border-[1.5px] border-flame rounded-[10px]">
      {thumb ? (
        <Photo photo={thumb} className="w-14 h-14 shrink-0 rounded-[7px]" />
      ) : (
        <span className="flex items-center justify-center w-14 h-14 shrink-0 bg-white rounded-[7px]">
          <FileText aria-hidden="true" className="w-[22px] h-[22px] text-ink-muted" strokeWidth={1.75} />
        </span>
      )}
      <span className="flex-1 min-w-0 flex flex-col gap-0.5">
        <span className="flex items-center gap-1.5 font-mono text-[11px] font-semibold tracking-[0.08em] uppercase text-flame">
          <CalendarCheck aria-hidden="true" className="w-[13px] h-[13px]" strokeWidth={2} />
          {label}
        </span>
        <span className="font-ibm-plex text-[18px] md:text-[20px] font-bold text-ink">{slot}</span>
      </span>
      <SmallMark mark={mark} label={platformName} />
    </div>
  )
}

function SmallMark({ mark, label }: { mark: MarkAsset; label: string }) {
  if (!mark) return null
  return (
    <Image
      src={mark.src}
      alt={label}
      width={20}
      height={20}
      className={cn('shrink-0 object-contain', mark.invert && 'brightness-0')}
      style={{ width: 20, height: 20 }}
      unoptimized
    />
  )
}
