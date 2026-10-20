'use client'

import React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Captions, CaptionsOff, Lock, Maximize, Minimize, Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  DEMO_CHAPTERS,
  DEMO_END_CARD_AT,
  DEMO_EVENT,
  DEMO_VIDEO_POSTER,
  DEMO_VIDEO_SRC,
  allCues,
  buildCaptionsVtt,
  chapterAt,
  cueAt,
  formatTime,
  type DemoRequest,
} from './demo-video'
import { PLAN_COPY_VARS } from '@/lib/billing/plan-copy-vars'

/**
 * The product video, in a frame that follows it.
 *
 * The recording is narrated, but it autoplays muted, because that is the only
 * autoplay a browser allows. So the narration is also on screen as subtitles,
 * burned over the picture the way subtitles belong, in the page's language,
 * appearing and leaving with the voice. A reader who never touches the player
 * still gets the whole argument; a sound button hands the voice back.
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
export function VideoShowcase({ embedded = false }: {
  /**
   * The player alone, for a parent that supplies its own heading and layout
   * (the v4 landing hero). Keeps `id="demo"` so every deep link still lands.
   */
  embedded?: boolean
} = {}) {
  const t = useTranslations('aiNative.videoShowcase')
  const locale = useLocale()
  const sectionRef = React.useRef<HTMLElement>(null)
  const frameRef = React.useRef<HTMLDivElement>(null)
  const videoRef = React.useRef<HTMLVideoElement>(null)

  const [playing, setPlaying] = React.useState(false)
  const [muted, setMuted] = React.useState(true)
  const [subtitles, setSubtitles] = React.useState(true)
  const [fullscreen, setFullscreen] = React.useState(false)
  const [duration, setDuration] = React.useState(0)
  const [current, setCurrent] = React.useState(0)

  const progress = duration > 0 ? current / duration : 0
  const chapter = chapterAt(current)
  const onEndCard = current >= DEMO_END_CARD_AT

  /**
   * The same lines as a WebVTT blob. Only iPhone fullscreen ever renders it
   * (see `toggleFullscreen`), but it is built here so the cues are the same
   * strings the overlay shows.
   *
   * The URL is minted in an effect rather than during render: `createObjectURL`
   * has no server equivalent, so building it inline puts a `<track>` in the
   * client tree that is absent from the SSR HTML, and hydration fails on the
   * whole page. The cue text is memoised on its own value, so a re-render that
   * produces the same VTT does not churn the blob.
   */
  const cues = React.useMemo(() => allCues((key) => t(`captions.${key}`, PLAN_COPY_VARS)), [t])
  const cue = cueAt(cues, current)

  const vtt = React.useMemo(() => buildCaptionsVtt((key) => t(`captions.${key}`, PLAN_COPY_VARS)), [t])
  const [vttUrl, setVttUrl] = React.useState<string>()

  React.useEffect(() => {
    const url = URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' }))
    setVttUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [vtt])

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

  /**
   * Fullscreen, by two different routes.
   *
   * Everywhere with a Fullscreen API, the whole frame goes fullscreen — our
   * controls, our chapter scrubber and our styled subtitles come along.
   *
   * iPhone Safari has no Fullscreen API for anything but a `<video>`, so
   * there it is the operating system's player, which knows nothing about this
   * component. The VTT track is switched on for exactly that case so the
   * subtitles survive the handover, and off again on the way back.
   */
  const toggleFullscreen = () => {
    const frame = frameRef.current
    const video = videoRef.current
    if (!frame || !video) return

    if (currentFullscreenElement()) {
      const doc = document as FullscreenDocument
      void (doc.exitFullscreen?.() ?? doc.webkitExitFullscreen?.())
      return
    }

    const el = frame as FullscreenElement
    const request = el.requestFullscreen ?? el.webkitRequestFullscreen
    if (request) {
      // error-reporting: log-only — a browser is entitled to refuse fullscreen
      // (no user gesture, an iframe without the permission, a user setting).
      // The video keeps playing in the page, which is the state we were in.
      void Promise.resolve(request.call(el)).then(lockLandscape).catch(() => {})
      return
    }

    const ios = video as IOSVideoElement
    if (ios.webkitEnterFullscreen) {
      showTextTrack(video, true)
      ios.webkitEnterFullscreen()
      // Nothing fires when the native player closes on older iOS, so the
      // track is put back the moment the video is on this page again.
      const restore = () => {
        showTextTrack(video, false)
        video.removeEventListener('webkitendfullscreen', restore)
      }
      video.addEventListener('webkitendfullscreen', restore)
    }
  }

  React.useEffect(() => {
    const onChange = () => setFullscreen(Boolean(currentFullscreenElement()))
    document.addEventListener('fullscreenchange', onChange)
    document.addEventListener('webkitfullscreenchange', onChange)
    return () => {
      document.removeEventListener('fullscreenchange', onChange)
      document.removeEventListener('webkitfullscreenchange', onChange)
    }
  }, [])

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
      className={embedded ? 'scroll-mt-24 w-full' : 'scroll-mt-24 px-[18px] md:px-10 py-16 md:py-20 bg-paper'}
    >
      <div className={embedded ? 'w-full' : 'mx-auto w-full max-w-[1280px]'}>
      <div className={embedded ? 'w-full flex flex-col' : 'max-w-[1200px] mx-auto flex flex-col items-center gap-8 md:gap-[34px]'}>
        <div className={embedded ? 'hidden' : 'flex flex-col items-center gap-3 md:gap-4'}>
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

        <div
          ref={frameRef}
          className={cn(
            'w-full flex flex-col overflow-hidden bg-paper',
            fullscreen
              ? 'h-full rounded-none border-0 shadow-none'
              : 'border-[1.5px] border-ink rounded-[4px] shadow-[0_3px_0_0_theme(colors.lift)]',
          )}
        >
          {/* Chrome. The address follows the video, so at every cut the frame
              says which surface is on screen. */}
          <div className="shrink-0 flex items-center gap-3 px-4 py-[11px] bg-band border-b-[1.5px] border-ink">
            <div className="flex items-center gap-[7px] shrink-0" aria-hidden>
              {[0, 1, 2].map((i) => (
                <span key={i} className="w-[9px] h-[9px] rounded-full bg-paper border border-[#D8D3C9]" />
              ))}
            </div>
            <span className="flex-1 min-w-0 flex items-center gap-2 h-[26px] px-2.5 bg-paper border border-[#D8D3C9] rounded-[3px] font-mono text-[11px] text-ink-soft">
              <Lock className="w-[10px] h-[10px] shrink-0 text-[#8C857D]" strokeWidth={2.5} aria-hidden />
              <span key={onEndCard ? 'end' : chapter} className="truncate animate-in fade-in duration-300">
                {onEndCard || current < DEMO_CHAPTERS[0].start ? 'antwork.io' : DEMO_CHAPTERS[chapter].surface}
              </span>
            </span>
          </div>

          <div
            className={cn(
              'relative bg-band',
              fullscreen && 'flex-1 min-h-0 flex items-center justify-center bg-[#0E0D0C]',
            )}
          >
            {/* The subtitles are positioned against this box, not against the
                area around it. In fullscreen the picture is letterboxed, and
                an overlay anchored to the container would sit in the black bar
                under the video instead of on it. `aspect-video` matches the
                recording's own 16:9, so the box is the picture. */}
            <div className={cn('relative w-full', fullscreen && 'aspect-video max-h-full')}>
            <video
              ref={videoRef}
              className={cn('block w-full', fullscreen ? 'h-full object-contain' : 'h-auto')}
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
            >
              {vttUrl && (
                <track kind="subtitles" src={vttUrl} srcLang={locale} label={t('captionsLabel')} />
              )}
            </video>

            {/* Subtitles, over the picture. They arrive and leave with the
                voice rather than sitting in a strip of their own, so a muted
                viewer reads them the way they read any other video. */}
            {subtitles && cue && (
              <div
                className={cn(
                  'pointer-events-none absolute inset-x-0 bottom-0 justify-center px-3 pb-[3%] md:pb-[3.5%]',
                  // On a phone the picture is ~200px tall and an overlay hid a
                  // third of it, so there they move to the strip below.
                  fullscreen ? 'flex' : 'hidden sm:flex',
                )}
                aria-live="polite"
              >
                <p
                  key={cue.start}
                  className={cn(
                    'max-w-[92%] md:max-w-[78%] px-3 py-[7px] md:px-4 md:py-2.5 rounded-[3px] text-center text-balance',
                    'bg-[#1A1A1A]/[0.88] text-white font-sans leading-[1.4] shadow-[0_2px_10px_rgba(0,0,0,0.25)]',
                    'animate-in fade-in duration-200',
                    fullscreen
                      ? 'text-[15px] md:text-[22px] lg:text-[25px]'
                      : 'text-[12px] sm:text-[14px] md:text-[16px]',
                  )}
                >
                  {cue.text}
                </p>
              </div>
            )}
            </div>
          </div>

          {/* Phone-only subtitle strip, under the picture rather than over it.
              It keeps its height when no line is showing, so the controls do
              not jump each time a cue ends. */}
          {subtitles && !fullscreen && (
            <div
              className="sm:hidden shrink-0 flex items-center justify-center min-h-[52px] px-3 py-2 bg-[#1A1A1A] border-t-[1.5px] border-ink"
              aria-live="polite"
            >
              {cue && (
                <p
                  key={cue.start}
                  className="text-center text-balance text-white font-sans text-[13px] leading-[1.4] animate-in fade-in duration-200"
                >
                  {cue.text}
                </p>
              )}
            </div>
          )}

          <div className="shrink-0 flex items-center gap-2.5 md:gap-[18px] px-3 md:px-[18px] py-[13px] md:py-[15px] bg-paper border-t-[1.5px] border-ink">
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
                className="flex items-center gap-[5px] cursor-pointer py-[9px] -my-[9px] focus:outline-none focus-visible:ring-2 focus-visible:ring-ink rounded-[3px]"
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
                      'basis-0 min-w-0 min-h-[24px] text-left font-mono text-[10px] tracking-[0.08em] uppercase truncate',
                      'transition-colors hover:text-ink focus:outline-none focus-visible:ring-1 focus-visible:ring-ink',
                      i === chapter && !onEndCard && current >= c.start ? 'font-semibold text-ink' : 'text-ink-soft',
                    )}
                  >
                    {String(i + 1).padStart(2, '0')} {t(`chapters.${c.key}`)}
                  </button>
                ))}
                <span aria-hidden className="basis-0 shrink-0" style={{ flexGrow: Math.max(0, duration - DEMO_END_CARD_AT) }} />
              </div>
            </div>

            <span className="hidden sm:block font-mono text-[11px] font-semibold text-ink-muted shrink-0 tabular-nums">
              {formatTime(current)} / {duration > 0 ? formatTime(duration) : '—'}
            </span>

            <div className="flex items-center gap-1.5 shrink-0">
              <IconToggle
                on={!muted}
                onClick={toggleSound}
                label={muted ? t('soundOn') : t('soundOff')}
                onIcon={<Volume2 className="w-[15px] h-[15px]" strokeWidth={2} />}
                offIcon={<VolumeX className="w-[15px] h-[15px]" strokeWidth={2} />}
              />
              <IconToggle
                on={subtitles}
                onClick={() => setSubtitles((v) => !v)}
                label={subtitles ? t('captionsOff') : t('captionsOn')}
                onIcon={<Captions className="w-[15px] h-[15px]" strokeWidth={2} />}
                offIcon={<CaptionsOff className="w-[15px] h-[15px]" strokeWidth={2} />}
              />
              <IconToggle
                on={fullscreen}
                onClick={toggleFullscreen}
                label={fullscreen ? t('exitFullscreen') : t('fullscreen')}
                onIcon={<Minimize className="w-[15px] h-[15px]" strokeWidth={2} />}
                offIcon={<Maximize className="w-[15px] h-[15px]" strokeWidth={2} />}
              />
            </div>
          </div>
        </div>
      </div>
      </div>
    </section>
  )
}

/** Square 34px control. Flame-tinted when the thing it controls is on. */
function IconToggle({
  on,
  onClick,
  label,
  onIcon,
  offIcon,
}: {
  on: boolean
  onClick: () => void
  label: string
  onIcon: React.ReactNode
  offIcon: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      aria-label={label}
      title={label}
      className={cn(
        'w-[34px] h-[34px] inline-flex items-center justify-center rounded-[3px] border transition-colors',
        'focus:outline-none focus-visible:ring-2 focus-visible:ring-ink',
        on
          ? 'bg-flame-tint border-ink text-flame'
          : 'bg-paper border-[#D8D3C9] text-ink-muted hover:border-ink hover:text-ink',
      )}
    >
      {on ? onIcon : offIcon}
    </button>
  )
}

/**
 * Scrubber segments: title card, one per chapter, end card. Widths are the
 * real lengths, so the bar reads as a map of the video. Before metadata
 * arrives the end card gets the storyboard's length so nothing jumps.
 */
function segments(duration: number) {
  const total = duration > DEMO_END_CARD_AT ? duration : DEMO_END_CARD_AT + 7
  const out: { key: string; start: number; end: number }[] = [
    { key: 'title', start: 0, end: DEMO_CHAPTERS[0].start },
  ]
  DEMO_CHAPTERS.forEach((c, i) => {
    out.push({ key: c.key, start: c.start, end: DEMO_CHAPTERS[i + 1]?.start ?? DEMO_END_CARD_AT })
  })
  out.push({ key: 'end', start: DEMO_END_CARD_AT, end: total })
  return out
}

function clamp(n: number): number {
  return Math.min(1, Math.max(0, Number.isFinite(n) ? n : 0))
}

/* -------------------------------------------------------------------------- */
/* Fullscreen: the vendor-prefixed surface, kept in one place                  */
/* -------------------------------------------------------------------------- */

type FullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void
}

type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null
  webkitExitFullscreen?: () => Promise<void> | void
}

type IOSVideoElement = HTMLVideoElement & {
  webkitEnterFullscreen?: () => void
}

function currentFullscreenElement(): Element | null {
  const doc = document as FullscreenDocument
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null
}

/**
 * A phone held upright shows a 16:9 video as a letterboxed sliver. Where the
 * browser allows it, fullscreen turns the phone sideways. Rejected everywhere
 * else, which is why nothing here depends on it working.
 */
function lockLandscape() {
  const orientation = window.screen?.orientation as
    | (ScreenOrientation & { lock?: (o: string) => Promise<void> })
    | undefined
  // error-reporting: log-only — every desktop browser rejects this, and so
  // does a phone with rotation locked. Refusal is the common case, not a fault.
  void orientation?.lock?.('landscape').catch(() => {})
}

/** The VTT track is only ever shown inside iPhone's own fullscreen player. */
function showTextTrack(video: HTMLVideoElement, show: boolean) {
  const track = video.textTracks?.[0]
  if (track) track.mode = show ? 'showing' : 'hidden'
}
