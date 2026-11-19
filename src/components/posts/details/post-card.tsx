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

/** Tiles shown before the rest fold into "+N" on the last one. */
const MAX_TILES = 6

/**
 * "The post" on the details page, the main column (Pencil "Post details ·
 * Post first"): the account as the network shows it, the text set large, then
 * every attached file side by side, and a line saying what the files are. A
 * post without media is its text alone, larger still.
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
  const [avatarFailed, setAvatarFailed] = useState(false)
  const [failed, setFailed] = useState<Set<string>>(() => new Set())
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  const markFailed = (url: string) => setFailed((prev) => (prev.has(url) ? prev : new Set(prev).add(url)))
  const logo = getPlatformLogo(platform)
  const summary = mediaSummary(mediaUrls)
  const count = mediaUrls.length
  const tiles = mediaUrls.slice(0, MAX_TILES)
  const hidden = count - tiles.length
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
      <div className="flex items-center gap-3 px-4 lg:px-6 pt-4 lg:pt-[18px]">
        <span className="w-[38px] h-[38px] shrink-0 flex items-center justify-center overflow-hidden bg-ink rounded-full">
          {avatarUrl && !avatarFailed ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={avatarUrl} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" onError={() => setAvatarFailed(true)} />
          ) : (
            <span className="font-sans text-[14px] font-semibold text-white">{(name || '?').replace(/^@/, '').charAt(0).toUpperCase()}</span>
          )}
        </span>
        <span className="flex-1 min-w-0 flex flex-col gap-0.5">
          <span className="font-sans text-[14.5px] font-semibold text-ink truncate">{name}</span>
          {subtitle && <span className="font-sans text-[12.5px] text-ink-soft truncate">{subtitle}</span>}
        </span>
        {logo && (
          <Image src={logo} alt="" width={18} height={18} className={cn('w-[18px] h-[18px] object-contain', platformLogoNeedsInvert(platform) && 'brightness-0')} />
        )}
      </div>

      {text && (
        <p
          className={cn(
            'max-w-[648px] px-4 lg:px-6 pt-4 lg:pt-[18px] pb-5 font-sans leading-[1.6] text-ink whitespace-pre-wrap break-words',
            count > 0 ? 'text-[15px] lg:text-[16.5px]' : 'text-[16px] lg:text-[19px] lg:pb-6',
          )}
        >
          {text}
        </p>
      )}

      {count === 1 && (
        <div className={cn('px-4 lg:px-6 pb-5 lg:pb-6', !text && 'pt-4 lg:pt-[18px]')}>
          <button
            type="button"
            onClick={() => onOpenMedia(0)}
            aria-label={t('viewMedia', { index: 1 })}
            className="relative block w-full h-[300px] sm:h-[420px] lg:h-[480px] bg-band border border-rule rounded-[6px] overflow-hidden [&_img]:object-contain [&_video]:object-contain"
          >
            {renderMedia(mediaUrls[0], 0, false)}
          </button>
        </div>
      )}
      {count > 1 && (
        <div
          className={cn(
            'grid gap-2 px-4 lg:px-6 pb-5 lg:pb-6',
            !text && 'pt-4 lg:pt-[18px]',
            count === 2 || count === 4 ? 'grid-cols-2' : 'grid-cols-3',
          )}
        >
          {tiles.map((src, i) => (
            <button
              key={`${src}-${i}`}
              type="button"
              onClick={() => onOpenMedia(i)}
              aria-label={t('viewMedia', { index: i + 1 })}
              className={cn(
                'relative block w-full bg-band border border-rule rounded-[6px] overflow-hidden',
                count === 2 ? 'aspect-square' : count === 4 ? 'aspect-[4/3]' : 'aspect-[4/5]',
              )}
            >
              {renderMedia(src, i, false)}
              <span className="absolute top-3 left-3 px-2 py-0.5 bg-black/70 rounded-full font-mono text-[10px] text-white tabular-nums">
                {i + 1}/{count}
              </span>
              {hidden > 0 && i === tiles.length - 1 && (
                <span className="absolute inset-0 flex items-center justify-center bg-black/55 font-ibm-plex font-light text-[28px] text-white tabular-nums">
                  +{hidden}
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {children && <div className="flex flex-col gap-3 px-4 lg:px-6 pb-5 empty:hidden">{children}</div>}

      {summary && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 lg:px-6 py-2.5 bg-band border-t border-rule">
          <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-ink-muted truncate">
            {[
              tp(`mediaKinds.${summary.kind}`, { count: summary.count }),
              [size && size.w > 0 && size.h > 0 ? `${size.w}×${size.h}` : null, ext].filter(Boolean).join(' ') || null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
          <span className="font-sans text-[11.5px] text-ink-soft">{tp('mediaOpenHint')}</span>
        </div>
      )}
    </div>
  )
}
