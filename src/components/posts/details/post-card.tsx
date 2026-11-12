'use client'

import { useState, type ReactNode } from 'react'
import Image from 'next/image'
import { FileText, ImageOff, Play } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { getImageUrl } from '@/lib/image-utils'
import { seekToPosterFrame } from '@/lib/media/media-display'
import { getPlatformLogo, platformLogoNeedsInvert } from '@/lib/platform-utils'
import { isPdfUrl, isVideoUrl } from '@/components/posts/shared/table-utils'
import { mediaExtension, mediaSummary } from './post-view'

/**
 * "The post" on the details page, Pencil `o8CNN` right column: the account as
 * the network shows it, the media one at a time with a counter and dots, the
 * text, and a strip of thumbnails with what the files are.
 */
export function PostCard({
  platform,
  name,
  subtitle,
  avatarUrl,
  text,
  mediaUrls,
  onOpenMedia,
  children,
}: {
  platform: string
  name: string
  subtitle: string | null
  avatarUrl: string | null
  text: string
  mediaUrls: string[]
  onOpenMedia: (index: number) => void
  /** Under the text, inside the card: live edit, the mobile first comment. */
  children?: ReactNode
}) {
  const t = useTranslations('posts.details')
  const tp = useTranslations('posts.details.page')
  const [index, setIndex] = useState(0)
  const [avatarFailed, setAvatarFailed] = useState(false)
  const [failed, setFailed] = useState<Set<string>>(() => new Set())
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  const markFailed = (url: string) => setFailed((prev) => (prev.has(url) ? prev : new Set(prev).add(url)))
  const logo = getPlatformLogo(platform)
  const summary = mediaSummary(mediaUrls)
  const current = Math.min(index, Math.max(0, mediaUrls.length - 1))
  const url = mediaUrls[current]
  const ext = mediaExtension(mediaUrls[0])

  const renderMedia = (src: string, i: number, thumb: boolean) => {
    const isVideo = isVideoUrl(src)
    const isPdf = !isVideo && isPdfUrl(src)
    const resolved = getImageUrl(src) || src
    if (failed.has(src) || isPdf) {
      return (
        <span className="w-full h-full flex flex-col items-center justify-center gap-1.5 px-4 py-8 text-center">
          {isPdf ? <FileText className="w-5 h-5 text-ink-muted" /> : <ImageOff className="w-5 h-5 text-ink-muted" />}
          {!thumb && (
            <span className="font-sans text-[12px] text-ink-muted">
              {isPdf ? t('mediaPdf') : isVideo ? t('mediaVideoUnavailable') : t('mediaUnavailable')}
            </span>
          )}
        </span>
      )
    }
    if (isVideo) {
      return (
        <>
          <video
            src={resolved}
            className="w-full h-full object-cover"
            muted
            playsInline
            preload="metadata"
            onLoadedMetadata={(e) => {
              seekToPosterFrame(e)
              if (!thumb && i === 0) setSize({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight })
            }}
            onError={() => markFailed(src)}
          />
          {!thumb && (
            <span className="absolute inset-0 flex items-center justify-center bg-black/15">
              <span className="w-10 h-10 flex items-center justify-center bg-white/95 rounded-full">
                <Play className="w-4 h-4 text-ink ml-0.5" />
              </span>
            </span>
          )}
        </>
      )
    }
    return (
      // Anything that is neither a video nor a PDF is tried as an image,
      // extension or not: plenty of CDN links carry none.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={resolved}
        alt=""
        className="w-full h-full object-cover"
        onLoad={(e) => {
          if (!thumb && i === 0) setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
        }}
        onError={() => markFailed(src)}
      />
    )
  }

  return (
    <div className="flex flex-col bg-white border border-rule rounded-[6px] overflow-hidden">
      <div className="flex items-center gap-2.5 px-3.5 py-3">
        <span className="w-[30px] h-[30px] shrink-0 flex items-center justify-center overflow-hidden bg-ink rounded-full">
          {avatarUrl && !avatarFailed ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={avatarUrl} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" onError={() => setAvatarFailed(true)} />
          ) : (
            <span className="font-sans text-[12px] font-semibold text-white">{(name || '?').replace(/^@/, '').charAt(0).toUpperCase()}</span>
          )}
        </span>
        <span className="flex-1 min-w-0 flex flex-col">
          <span className="font-sans text-[13.5px] font-semibold text-ink truncate">{name}</span>
          {subtitle && <span className="font-sans text-[12px] text-ink-soft truncate">{subtitle}</span>}
        </span>
        {logo && (
          <Image src={logo} alt="" width={15} height={15} className={cn('w-[15px] h-[15px] object-contain', platformLogoNeedsInvert(platform) && 'brightness-0')} />
        )}
      </div>

      {url && (
        <>
          <button
            type="button"
            onClick={() => onOpenMedia(current)}
            aria-label={t('viewMedia', { index: current + 1 })}
            className="relative block w-full aspect-square max-h-[480px] bg-band overflow-hidden"
          >
            {renderMedia(url, current, false)}
            {mediaUrls.length > 1 && (
              <span className="absolute top-3 right-3 px-2 py-0.5 bg-black/60 rounded-full font-mono text-[10.5px] text-white tabular-nums">
                {current + 1}/{mediaUrls.length}
              </span>
            )}
          </button>
          {mediaUrls.length > 1 && (
            <div className="flex justify-center gap-1.5 py-2">
              {mediaUrls.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setIndex(i)}
                  aria-label={t('viewMedia', { index: i + 1 })}
                  className={cn('w-1.5 h-1.5 rounded-full', i === current ? 'bg-ink' : 'bg-rule-strong')}
                />
              ))}
            </div>
          )}
        </>
      )}

      {text && (
        <p className={cn('px-3.5 pb-4 font-sans text-[13.5px] leading-[1.5] text-ink whitespace-pre-wrap break-words', !url && 'pt-0.5', url && mediaUrls.length < 2 && 'pt-3.5')}>
          {text}
        </p>
      )}
      {children && <div className="flex flex-col gap-3 px-3.5 pb-4">{children}</div>}

      {summary && (
        <div className="flex items-center gap-2 px-3.5 py-2.5 bg-band border-t border-rule">
          {mediaUrls.slice(0, 4).map((src, i) => (
            <button
              key={`${src}-${i}`}
              type="button"
              onClick={() => setIndex(i)}
              aria-label={t('viewMedia', { index: i + 1 })}
              className={cn(
                'relative w-[30px] h-[30px] shrink-0 overflow-hidden rounded-[4px] border bg-white',
                i === current ? 'border-ink' : 'border-rule',
              )}
            >
              {renderMedia(src, i, true)}
            </button>
          ))}
          {mediaUrls.length > 4 && <span className="font-mono text-[10.5px] text-ink-muted">+{mediaUrls.length - 4}</span>}
          <span className="pl-1 font-mono text-[10px] uppercase tracking-[0.08em] text-ink-muted truncate">
            {[
              tp(`mediaKinds.${summary.kind}`, { count: summary.count }),
              [size && size.w > 0 && size.h > 0 ? `${size.w}×${size.h}` : null, ext].filter(Boolean).join(' ') || null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </div>
      )}
    </div>
  )
}
