'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, PictureInPicture2, Play } from 'lucide-react'
import { cn } from '@/lib/utils'
import { CopyButton } from '@/components/docs/copy-button'
import type { WalkthroughVideo } from '@/components/video/walkthrough-video'
import { activeStepIndex, formatTimestamp } from '@/lib/walkthrough-sync'

export interface GuideLabels {
  follow: string
  pictureInPicture: string
  captions: string
  copy: string
  copied: string
  /** `{step}` and `{time}` are filled in per step. */
  seekTo: string
}

/**
 * The setup steps and the recording as one thing: the player stays pinned
 * beside the list, playback highlights the step on screen, and each step's
 * timestamp seeks the video. Whatever a step asks for (the server URL) sits on
 * the step itself with a copy button, so nobody pauses to transcribe it.
 *
 * Picture-in-picture is best-effort. Leaving the tab for ChatGPT tries to float
 * the player, but browsers may refuse without a click, so the explicit button
 * is the dependable path and the automatic one is a bonus.
 */
export function SyncedStepsGuide({
  video,
  src,
  steps,
  locale,
  copyValue,
  labels,
}: {
  /** `chapters` here is only the start times: which step each is lives in `steps`. */
  video: Omit<WalkthroughVideo, 'chapters'> & { chapters: number[] }
  /** Resolved on the server, so the storage config never ships to the client. */
  src: string
  steps: { title: string; body: string; copyUrl?: boolean }[]
  locale: string
  copyValue: string
  labels: GuideLabels
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const stepRefs = useRef<(HTMLLIElement | null)[]>([])
  const [active, setActive] = useState(0)
  const [follow, setFollow] = useState(true)
  const [playing, setPlaying] = useState(false)
  const [pipSupported, setPipSupported] = useState(false)
  const followRef = useRef(follow)
  useEffect(() => {
    followRef.current = follow
  }, [follow])

  const onTimeUpdate = useCallback(() => {
    const el = videoRef.current
    if (!el || !followRef.current) return
    setActive(activeStepIndex(el.currentTime, video.chapters))
  }, [video.chapters])

  const seek = (index: number) => {
    const el = videoRef.current
    if (!el) return
    el.currentTime = video.chapters[index]
    setActive(index)
    el.play().catch(() => {
      // error-reporting: log-only — autoplay policy can refuse; the seek stands.
    })
  }

  // Keep the current step visible from lg up, where the list sits beside the
  // player. Only while following and playing, and only if the player itself is
  // on screen, so reading elsewhere on the page is never interrupted.
  useEffect(() => {
    if (!follow || !playing) return
    const el = stepRefs.current[active]
    const player = videoRef.current
    if (!el || !player || !window.matchMedia('(min-width: 1024px)').matches) return
    const p = player.getBoundingClientRect()
    if (p.bottom < 0 || p.top > window.innerHeight) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' })
  }, [active, follow, playing])

  useEffect(() => {
    const el = videoRef.current
    if (!el) return
    setPipSupported(Boolean(document.pictureInPictureEnabled) && !el.disablePictureInPicture)

    const float = () => {
      if (el.paused || document.pictureInPictureElement) return
      el.requestPictureInPicture().catch(() => {
        // error-reporting: log-only — the browser wants a user gesture; the
        // explicit button remains.
      })
    }
    const onHidden = () => {
      if (document.visibilityState === 'hidden') float()
    }
    document.addEventListener('visibilitychange', onHidden)

    // Chrome can float a playing video on tab switch when the page asks.
    const session = typeof navigator !== 'undefined' ? navigator.mediaSession : undefined
    try {
      session?.setActionHandler('enterpictureinpicture' as MediaSessionAction, float)
    } catch {
      // error-reporting: log-only — unsupported action in this browser.
    }
    return () => {
      document.removeEventListener('visibilitychange', onHidden)
      try {
        session?.setActionHandler('enterpictureinpicture' as MediaSessionAction, null)
      } catch {
        // error-reporting: log-only — same unsupported action as above.
      }
    }
  }, [])

  const togglePip = () => {
    const el = videoRef.current
    if (!el) return
    const run = document.pictureInPictureElement
      ? document.exitPictureInPicture()
      : el.requestPictureInPicture()
    run.catch(() => {
      // error-reporting: log-only — refused by the browser, nothing to recover.
    })
  }

  const captionLangs = Object.keys(video.captions)
    .map((l) => l.toUpperCase())
    .join(' / ')

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,440px)_minmax(0,1fr)] gap-8 lg:gap-12 items-start">
      <div className="lg:order-2 lg:sticky lg:top-24 flex flex-col gap-3">
        <video
          ref={videoRef}
          controls
          playsInline
          preload="metadata"
          poster={video.poster}
          onTimeUpdate={onTimeUpdate}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          className="w-full bg-band border-[1.5px] border-ink rounded-[4px]"
          style={{ aspectRatio: video.aspect ?? 16 / 9 }}
          aria-label={video.title}
        >
          <source src={src} type="video/mp4" />
          {Object.entries(video.captions).map(([lang, src]) => (
            <track
              key={lang}
              kind="subtitles"
              src={src}
              srcLang={lang}
              label={lang === 'es' ? 'Español' : 'English'}
              default={lang === locale && locale !== 'en'}
            />
          ))}
        </video>

        <div className="flex items-center justify-between gap-4">
          <button
            type="button"
            role="switch"
            aria-checked={follow}
            onClick={() => {
              const next = !follow
              setFollow(next)
              if (next && videoRef.current) {
                setActive(activeStepIndex(videoRef.current.currentTime, video.chapters))
              }
            }}
            className="inline-flex items-center gap-2 rounded-[3px] focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40"
          >
            <span
              aria-hidden="true"
              className={cn(
                'relative w-7 h-4 rounded-full transition-colors',
                follow ? 'bg-flame' : 'bg-rule-strong'
              )}
            >
              <span
                className={cn(
                  'absolute top-0.5 left-0.5 w-3 h-3 rounded-full bg-white transition-transform motion-reduce:transition-none',
                  follow && 'translate-x-3'
                )}
              />
            </span>
            <span className="font-sans text-[12.5px] text-ink-soft">{labels.follow}</span>
          </button>

          <span className="flex items-center gap-3">
            {pipSupported ? (
              <button
                type="button"
                onClick={togglePip}
                aria-label={labels.pictureInPicture}
                title={labels.pictureInPicture}
                className="text-ink-warm hover:text-ink transition-colors rounded-[3px] focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40"
              >
                <PictureInPicture2 aria-hidden="true" className="w-4 h-4" strokeWidth={1.75} />
              </button>
            ) : null}
            <span className="font-mono text-[11px] text-ink-warm uppercase">
              {formatTimestamp(video.duration)} · {labels.captions} {captionLangs}
            </span>
          </span>
        </div>

        <p className="font-sans text-[13px] leading-[1.6] text-ink-muted">{video.note}</p>
      </div>

      <ol className="lg:order-1 flex flex-col gap-1.5">
        {steps.map((step, i) => {
          const state = i < active ? 'past' : i === active ? 'active' : 'upcoming'
          const time = formatTimestamp(video.chapters[i])
          return (
            <li
              key={step.title}
              ref={(el) => {
                stepRefs.current[i] = el
              }}
              aria-current={state === 'active' ? 'step' : undefined}
              className={cn(
                'flex gap-3.5 px-4 py-3 rounded-[4px] transition-colors motion-reduce:transition-none',
                state === 'active'
                  ? 'bg-white border-[1.5px] border-ink shadow-[0_3px_0_0_theme(colors.lift)]'
                  : 'border border-rule'
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'shrink-0 w-[26px] h-[26px] flex items-center justify-center rounded-[3px] font-mono text-[12px] font-semibold',
                  state === 'past' && 'bg-band border border-rule-strong text-ink-muted',
                  state === 'active' && 'bg-flame text-white',
                  state === 'upcoming' && 'border border-rule-strong text-ink'
                )}
              >
                {state === 'past' ? <Check className="w-3.5 h-3.5" strokeWidth={2} /> : i + 1}
              </span>

              <div className="flex-1 min-w-0 flex flex-col gap-[5px]">
                <div className="flex items-center justify-between gap-3">
                  {/* Opens the step without touching playback, for reading ahead.
                      While following a playing video the next timeupdate moves
                      the highlight back, which is the point of following. */}
                  <button
                    type="button"
                    onClick={() => setActive(i)}
                    aria-expanded={state === 'active'}
                    className={cn(
                      'text-left font-sans text-[14.5px] font-semibold rounded-[3px] focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40',
                      state === 'past' ? 'text-ink-muted' : 'text-ink'
                    )}
                  >
                    {step.title}
                  </button>
                  <button
                    type="button"
                    onClick={() => seek(i)}
                    aria-label={labels.seekTo.replace('{step}', step.title).replace('{time}', time)}
                    className={cn(
                      'shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[3px] font-mono text-[11px] transition-colors',
                      'focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40',
                      state === 'active' ? 'bg-flame-tint text-flame' : 'text-ink-warm hover:text-ink'
                    )}
                  >
                    <Play aria-hidden="true" className="w-2.5 h-2.5" strokeWidth={2.25} />
                    {time}
                  </button>
                </div>

                {/* Only the current step is open, so the list never outgrows the
                    player beside it; the rest are a title and a timestamp. */}
                {state === 'active' ? (
                  <p className="font-sans text-[13px] leading-[1.5] text-ink-soft">{step.body}</p>
                ) : null}

                {step.copyUrl && state === 'active' ? (
                  <div className="mt-1 flex items-center gap-2.5 pl-3 pr-1 py-1 bg-band border-[1.5px] border-rule-strong rounded-[4px]">
                    <code className="flex-1 min-w-0 truncate font-mono text-[13px] text-ink">{copyValue}</code>
                    <CopyButton
                      value={copyValue}
                      label={labels.copy}
                      copiedLabel={labels.copied}
                      className="bg-ink text-white px-2.5 py-[7px] rounded-[3px] hover:bg-ink/90"
                    />
                  </div>
                ) : null}
              </div>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
