'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { Lock, Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  DEMO_CHAPTERS,
  DEMO_END_CARD_AT,
  DEMO_EVENT,
  DEMO_VIDEO_POSTER,
  DEMO_VIDEO_SRC,
  captionAt,
  chapterAt,
  formatTime,
  type DemoRequest,
} from './demo-video'

/**
 * The product video, in a frame that follows it.
 *
 * The recording is narrated, but it autoplays muted, because that is the only
 * autoplay a browser allows. So the frame carries the narration as text: the
 * line being spoken sits under the picture and changes with the beat, in the
 * page's language, and a sound button hands the voice back to anyone who wants
 * it. A reader who never touches the player still gets the whole argument.
 *
 * Two more things the frame does that a bare `<video>` cannot:
 *
 * The address bar names the surface on screen. The video crosses from Claude
 * into the Antwork dashboard and back to an OAuth screen, and "where am I" is
 * the question a first-time viewer has at every cut. It reads from the same
 * chapter list as the scrubber, so it is always right.
 *
 * Anything on the page can send the reader here. The hero's CTA and the
 * "watch this step" chips on the how-it-works timeline dispatch one event with
 * a timestamp; the player scrolls itself into view, seeks, and, because the
 * request came from a click, is allowed to turn the sound on.
 */
export function VideoShowcase() {
  const t = useTranslations('aiNative.videoShowcase')
  const sectionRef = React.useRef<HTMLElement>(null)
  const videoRef = React.useRef<HTMLVideoElement>(null)

  const [playing, setPlaying] = React.useState(false)
  const [muted, setMuted] = React.useState(true)
  const [duration, setDuration] = React.useState(0)
  const [current, setCurrent] = React.useState(0)

  const progress = duration > 0 ? current / duration : 0
  const chapter = chapterAt(current)
  const caption = captionAt(current)
  const onEndCard = current >= DEMO_END_CARD_AT

  const toggle = () => {
    const video = videoRef.current
    if (!video) return
    if (video.paused) void video.play()
    else video.pause()
  }

  const toggleSound = () => {
    const video = videoRef.current
    if (!video) return
    video.muted = !video.muted
    setMuted(video.muted)
    // Turning the sound on is a request to hear it, not to keep waiting.
    if (!video.muted && video.paused) void video.play()
  }

  const seekTo = (seconds: number) => {
    const video = videoRef.current
    if (!video || !video.duration) return
    video.currentTime = Math.min(video.duration, Math.max(0, seconds))
  }

  const seekToFraction = (fraction: number) => seekTo(clamp(fraction) * duration)

  const seekFromPointer = (e: React.MouseEvent<HTMLDivElement>) => {
    const { left, width } = e.currentTarget.getBoundingClientRect()
    if (width > 0) seekToFraction((e.clientX - left) / width)
  }

  const seekFromKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowLeft' ? -0.05 : e.key === 'ArrowRight' ? 0.05 : 0
    if (!step) return
    e.preventDefault()
    seekToFraction(progress + step)
  }

  // Deep links from elsewhere on the page.
  React.useEffect(() => {
    const onRequest = (e: Event) => {
      const { at = 0, sound = false } = (e as CustomEvent<DemoRequest>).detail ?? {}
      const video = videoRef.current
      const section = sectionRef.current
      if (!video || !section) return

      const header = document.querySelector('header')
      const offset = (header?.getBoundingClientRect().height ?? 64) + 24
      window.scrollTo({
        top: Math.max(0, section.getBoundingClientRect().top + window.scrollY - offset),
        behavior: 'smooth',
      })

      if (sound) {
        video.muted = false
        setMuted(false)
      }
      video.currentTime = at
      void video.play()
    }
    window.addEventListener(DEMO_EVENT, onRequest)
    return () => window.removeEventListener(DEMO_EVENT, onRequest)
  }, [])

  return (
    <section
      id="demo"
      ref={sectionRef}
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
          {/* Chrome. The address follows the video, so at every cut the frame
              says which surface is on screen. */}
          <div className="flex items-center gap-3 px-4 py-[11px] bg-band border-b-[1.5px] border-ink">
            <div className="flex items-center gap-[7px] shrink-0" aria-hidden>
              {[0, 1, 2].map((i) => (
                <span key={i} className="w-[9px] h-[9px] rounded-full bg-paper border border-[#D8D3C9]" />
              ))}
            </div>
            <span className="flex-1 min-w-0 flex items-center gap-2 h-[26px] px-2.5 bg-paper border border-[#D8D3C9] rounded-[3px] font-mono text-[11px] text-ink-muted">
              <Lock className="w-[10px] h-[10px] shrink-0 text-[#8C857D]" strokeWidth={2.5} aria-hidden />
              <span key={onEndCard ? 'end' : chapter} className="truncate animate-in fade-in duration-300">
                {onEndCard ? 'antwork.io' : current < DEMO_CHAPTERS[0].start ? 'antwork.io' : DEMO_CHAPTERS[chapter].surface}
              </span>
            </span>
            <button
              type="button"
              onClick={toggleSound}
              aria-pressed={!muted}
              aria-label={muted ? t('soundOn') : t('soundOff')}
              className={cn(
                'shrink-0 inline-flex items-center gap-1.5 h-[26px] px-2.5 rounded-[3px] border font-mono text-[10px] font-semibold tracking-[0.08em] uppercase',
                'transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ink',
                muted
                  ? 'bg-paper border-[#D8D3C9] text-ink-muted hover:border-ink hover:text-ink'
                  : 'bg-flame-tint border-ink text-ink',
              )}
            >
              {muted ? (
                <VolumeX className="w-[12px] h-[12px]" strokeWidth={2.25} />
              ) : (
                <Volume2 className="w-[12px] h-[12px] text-flame" strokeWidth={2.25} />
              )}
              <span className="hidden sm:inline">{muted ? t('soundOn') : t('soundOff')}</span>
            </button>
          </div>

          <div className="relative bg-band">
            <video
              ref={videoRef}
              className="block w-full h-auto"
              src={DEMO_VIDEO_SRC}
              poster={DEMO_VIDEO_POSTER}
              autoPlay
              muted
              loop
              playsInline
              preload="metadata"
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onVolumeChange={(e) => setMuted(e.currentTarget.muted)}
              onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
              onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
              // Clicking the picture is what everyone tries first.
              onClick={toggle}
            />
          </div>

          {/* The narration, as text. Same line the voice is saying, in the
              page's language, so the muted autoplay still tells the story. */}
          <div className="flex items-start gap-3 md:gap-4 px-4 md:px-[18px] py-3 bg-band border-t-[1.5px] border-ink min-h-[58px]">
            <span className="shrink-0 mt-[3px] font-mono text-[10px] font-semibold tracking-[0.13em] uppercase text-[#8C857D]">
              {t('captionLabel')}
            </span>
            <p
              key={caption}
              className="flex-1 min-w-0 font-sans text-[14px] md:text-[15px] leading-[1.55] text-ink animate-in fade-in slide-in-from-bottom-1 duration-300"
            >
              {t(`captions.${caption}`)}
            </p>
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
              {/* One segment per chapter, sized to the chapter's real length,
                  so the scrubber is also the table of contents. */}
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
                {segments(duration).map((seg) => {
                  const fill = clamp((current - seg.start) / (seg.end - seg.start))
                  return (
                    <div
                      key={seg.key}
                      style={{ flexGrow: seg.end - seg.start }}
                      className={cn(
                        'basis-0 h-[6px] rounded-[3px] overflow-hidden bg-rule',
                        fill > 0 && 'border border-ink',
                      )}
                    >
                      <span className="block h-full bg-flame" style={{ width: `${fill * 100}%` }} />
                    </div>
                  )
                })}
              </div>

              {/* Hidden below sm: five mono labels in a 320px row wrap into an
                  unreadable stack, and the segments still carry the shape. */}
              <div className="hidden sm:flex items-start gap-[5px]">
                {/* Title card segment: a spacer, so the labels line up under
                    their chapters. */}
                <span aria-hidden className="basis-0 shrink-0" style={{ flexGrow: DEMO_CHAPTERS[0].start }} />
                {DEMO_CHAPTERS.map((c, i) => (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => seekTo(c.start)}
                    style={{ flexGrow: (DEMO_CHAPTERS[i + 1]?.start ?? DEMO_END_CARD_AT) - c.start }}
                    className={cn(
                      'basis-0 min-w-0 text-left font-mono text-[10px] tracking-[0.08em] uppercase truncate',
                      'transition-colors hover:text-ink focus:outline-none focus-visible:ring-1 focus-visible:ring-ink',
                      i === chapter && !onEndCard && current >= c.start ? 'font-semibold text-ink' : 'text-[#8C857D]',
                    )}
                  >
                    {String(i + 1).padStart(2, '0')} {t(`chapters.${c.key}`)}
                  </button>
                ))}
                <span aria-hidden className="basis-0 shrink-0" style={{ flexGrow: Math.max(0, duration - DEMO_END_CARD_AT) }} />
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

/**
 * Scrubber segments: title card, one per chapter, end card. Widths are the
 * real lengths, so the bar reads as a map of the video. Before metadata
 * arrives the end card gets the storyboard's length so nothing jumps.
 */
function segments(duration: number) {
  const total = duration > DEMO_END_CARD_AT ? duration : DEMO_END_CARD_AT + 7
  const out: { key: string; start: number; end: number }[] = [{ key: 'title', start: 0, end: DEMO_CHAPTERS[0].start }]
  DEMO_CHAPTERS.forEach((c, i) => {
    out.push({ key: c.key, start: c.start, end: DEMO_CHAPTERS[i + 1]?.start ?? DEMO_END_CARD_AT })
  })
  out.push({ key: 'end', start: DEMO_END_CARD_AT, end: total })
  return out
}

function clamp(n: number): number {
  return Math.min(1, Math.max(0, Number.isFinite(n) ? n : 0))
}
