'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { Pause, Play } from 'lucide-react'
import { cn } from '@/lib/utils'
import { getConfig } from '@/lib/config'

// Served from the public-read `/landing/` path in Firebase Storage (see storage.rules).
// The 23MB file is gitignored (*.mp4) so it can't ship in the Next bundle.
const videoSrc = `https://firebasestorage.googleapis.com/v0/b/${getConfig().firebase.storageBucket}/o/landing%2Flanding-demo.mp4?alt=media`

/**
 * The demo, in a frame that says what you are looking at.
 *
 * It was a bare `<video controls>` on a black matte. The browser's own controls
 * are the same on every site, say nothing about the thing being played, and put
 * a fullscreen button and a download menu on the one asset that is meant to
 * make a single point in forty seconds.
 *
 * This is Pencil node the demo section: a chrome bar naming the surface the
 * recording was taken from, and a scrubber split into the three steps the video
 * actually walks through. The scrubber is the argument — you can see before
 * pressing play that this goes message → draft → published, which is the whole
 * pitch.
 *
 * The chapter boundaries are fractions rather than timestamps because the
 * recording gets re-cut. Equal thirds is what the design shows and what the
 * current cut roughly is; give them real times here when that stops being true.
 */
const CHAPTERS = [
  { key: 'message', start: 0 },
  { key: 'draft', start: 1 / 3 },
  { key: 'published', start: 2 / 3 },
] as const

export function VideoShowcase() {
  const t = useTranslations('aiNative.videoShowcase')
  const videoRef = React.useRef<HTMLVideoElement>(null)

  const [playing, setPlaying] = React.useState(false)
  const [progress, setProgress] = React.useState(0)
  const [duration, setDuration] = React.useState(0)
  const [current, setCurrent] = React.useState(0)

  const toggle = () => {
    const video = videoRef.current
    if (!video) return
    if (video.paused) void video.play()
    else video.pause()
  }

  /**
   * Seek to a fraction of the runtime.
   *
   * The native controls are gone, so this is the only way back to a moment you
   * missed. A scrubber that renders progress but cannot be scrubbed is worse
   * than no scrubber: it looks like the control it is not.
   */
  const seekTo = (fraction: number) => {
    const video = videoRef.current
    if (!video || !video.duration) return
    video.currentTime = clamp(fraction) * video.duration
  }

  const seekFromPointer = (e: React.MouseEvent<HTMLDivElement>) => {
    const { left, width } = e.currentTarget.getBoundingClientRect()
    if (width > 0) seekTo((e.clientX - left) / width)
  }

  const seekFromKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowLeft' ? -0.05 : e.key === 'ArrowRight' ? 0.05 : 0
    if (!step) return
    e.preventDefault()
    seekTo(progress + step)
  }

  const activeChapter = CHAPTERS.reduce(
    (acc, chapter, i) => (progress >= chapter.start ? i : acc),
    0,
  )

  return (
    <section
      id="demo"
      className="scroll-mt-24 px-[18px] md:px-10 py-16 md:py-20 bg-paper"
    >
      <div className="mx-auto w-full max-w-[1280px]">
      <div className="max-w-[1200px] mx-auto flex flex-col items-center gap-8 md:gap-[34px]">
        <div className="flex flex-col items-center gap-3 md:gap-4">
          <span className="font-mono text-[11px] font-semibold tracking-[0.13em] uppercase text-[#8C857D] text-center">
            {duration > 0 ? t('eyebrowWithLength', { seconds: Math.round(duration) }) : t('eyebrow')}
          </span>
          <h2 className="font-ibm-plex text-[32px] md:text-[40px] lg:text-[46px] font-bold leading-[1.11] text-ink text-center text-balance">
            {t('title')}
          </h2>
          <p className="font-sans text-[15px] md:text-[16px] leading-[26px] text-ink-soft text-center max-w-[660px]">
            {t('subtitle')}
          </p>
        </div>

        <div className="w-full flex flex-col bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_3px_0_0_theme(colors.lift)] overflow-hidden">
          {/* Chrome. Names where the recording was taken so the viewer knows
              this is a real client talking to Antwork, not a rendered mock. */}
          <div className="flex items-center justify-between gap-3 px-4 py-[11px] bg-band border-b-[1.5px] border-ink">
            <div className="flex items-center gap-[7px] shrink-0" aria-hidden>
              {[0, 1, 2].map((i) => (
                <span key={i} className="w-[9px] h-[9px] rounded-full bg-paper border border-[#D8D3C9]" />
              ))}
            </div>
            <span className="font-mono text-[11px] text-ink-muted truncate">{t('source')}</span>
            <span className="font-mono text-[11px] font-semibold text-[#8C857D] shrink-0 tabular-nums">
              {duration > 0 ? formatTime(duration) : '—'}
            </span>
          </div>

          <div className="relative bg-band">
            <video
              ref={videoRef}
              className="block w-full h-auto"
              src={videoSrc}
              autoPlay
              muted
              loop
              playsInline
              preload="metadata"
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
              onTimeUpdate={(e) => {
                const el = e.currentTarget
                setCurrent(el.currentTime)
                setProgress(el.duration ? el.currentTime / el.duration : 0)
              }}
              // Clicking the picture is what everyone tries first, and the
              // native controls that used to allow it are gone.
              onClick={toggle}
            />
          </div>

          <div className="flex items-center gap-3 md:gap-[18px] px-4 md:px-[18px] py-[15px] bg-paper border-t-[1.5px] border-ink">
            <button
              type="button"
              onClick={toggle}
              aria-label={playing ? t('pause') : t('play')}
              className={cn(
                'w-[38px] h-[38px] shrink-0 inline-flex items-center justify-center',
                'bg-flame border-[1.5px] border-ink rounded-[4px] text-white',
                'shadow-[0_2px_0_0_theme(colors.lift)] transition-[transform,box-shadow] duration-100',
                'hover:-translate-y-[1px] hover:shadow-[0_3px_0_0_theme(colors.lift)]',
                'active:translate-y-[2px] active:shadow-[0_0_0_0_theme(colors.lift)]',
                'focus:outline-none focus-visible:ring-2 focus-visible:ring-ink',
              )}
            >
              {playing ? (
                <Pause className="w-[15px] h-[15px]" fill="currentColor" strokeWidth={0} />
              ) : (
                <Play className="w-[15px] h-[15px] translate-x-[1px]" fill="currentColor" strokeWidth={0} />
              )}
            </button>

            <div className="flex-1 min-w-0 flex flex-col gap-2.5">
              <div
                role="slider"
                tabIndex={0}
                aria-label={t('seek')}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(progress * 100)}
                aria-valuetext={`${formatTime(current)} / ${formatTime(duration)}`}
                onClick={seekFromPointer}
                onKeyDown={seekFromKey}
                className="flex items-center gap-[5px] cursor-pointer py-1 -my-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-ink rounded-[3px]"
              >
                {CHAPTERS.map((chapter, i) => {
                  const end = CHAPTERS[i + 1]?.start ?? 1
                  const fill = clamp((progress - chapter.start) / (end - chapter.start))
                  return (
                    <div
                      key={chapter.key}
                      className={cn(
                        'flex-1 h-[6px] rounded-[3px] overflow-hidden bg-rule',
                        fill > 0 && 'border border-ink',
                      )}
                    >
                      <span
                        className="block h-full bg-flame"
                        style={{ width: `${fill * 100}%` }}
                      />
                    </div>
                  )
                })}
              </div>

              {/* Hidden below sm: three mono labels in a 320px row wrap into an
                  unreadable stack, and the segments still carry the shape. */}
              <div className="hidden sm:flex items-start gap-[5px]">
                {/* Clicking a chapter jumps to it — the labels look like an
                    index, so they should behave like one. */}
                {CHAPTERS.map((chapter, i) => (
                  <button
                    key={chapter.key}
                    type="button"
                    onClick={() => seekTo(chapter.start)}
                    className={cn(
                      'flex-1 min-w-0 text-left font-mono text-[10px] tracking-[0.08em] uppercase truncate',
                      'transition-colors hover:text-ink focus:outline-none focus-visible:ring-1 focus-visible:ring-ink',
                      i === activeChapter ? 'font-semibold text-ink' : 'text-[#8C857D]',
                    )}
                  >
                    {String(i + 1).padStart(2, '0')} {t(`chapters.${chapter.key}`)}
                  </button>
                ))}
              </div>
            </div>

            <span className="font-mono text-[11px] font-semibold text-ink-muted shrink-0 tabular-nums">
              {formatTime(current)} / {duration > 0 ? formatTime(duration) : '—'}
            </span>
          </div>
        </div>
      </div>
      </div>
    </section>
  )
}

function clamp(n: number): number {
  return Math.min(1, Math.max(0, Number.isFinite(n) ? n : 0))
}

/** `m:ss`. Never `NaN:aN`, which is what an unloaded duration produces. */
function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const total = Math.floor(seconds)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}
