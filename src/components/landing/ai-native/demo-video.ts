import { getConfig } from '@/lib/config'

/**
 * The product video, and the one place its shape is described.
 *
 * The recording is a scripted, narrated 72-second walk through the product
 * (its source project is not in this repo). Its beats are
 * fixed by the storyboard, so the timestamps below are real chapter starts,
 * not thirds of the runtime: a chapter here is a place the reader can be sent
 * to from anywhere on the landing — the hero CTA, a "watch this step" chip on
 * the how-it-works timeline — and land on the right frame.
 *
 * When the video is re-cut, update `start` here and nothing else: the player,
 * the scrubber, the captions and every deep link read from this list.
 */

// Served from the public-read `/landing/` path in Firebase Storage (see
// storage.rules). The file is versioned by name and cached as immutable, so a
// new cut is a new object and a new name here, never an overwrite.
export const DEMO_VIDEO_SRC = `https://firebasestorage.googleapis.com/v0/b/${getConfig().firebase.storageBucket}/o/landing%2Fproduct-video-2026-09.mp4?alt=media`

export const DEMO_VIDEO_POSTER = '/landing-demo-poster.jpg'

export const DEMO_CHAPTERS = [
  // The title card (0–7.5s) is not a chapter: nothing to jump to.
  { key: 'ask', start: 7.5, surface: 'claude.ai' },
  { key: 'compose', start: 24.4, surface: 'antwork.io/workspace/compose' },
  { key: 'calendar', start: 36.3, surface: 'antwork.io/workspace/calendar' },
  { key: 'analytics', start: 41.4, surface: 'antwork.io/workspace/analytics' },
  { key: 'setup', start: 52.3, surface: 'antwork.io/workspace/connections' },
] as const

export type DemoChapterKey = (typeof DEMO_CHAPTERS)[number]['key']

/** Where the end card begins; the last chapter runs until here. */
export const DEMO_END_CARD_AT = 64.4

/**
 * Narration lines, keyed by the second they start. The voice on the track is
 * English; these are the same lines as text so a muted autoplay still tells
 * the story, and so the Spanish page can follow along in Spanish.
 */
export const DEMO_CAPTIONS = [
  { key: 'title', start: 0.6 },
  { key: 'ask', start: 7.9 },
  { key: 'compose', start: 24.7 },
  { key: 'calendar', start: 36.6 },
  { key: 'analytics', start: 41.7 },
  { key: 'setup', start: 52.6 },
  { key: 'end', start: 64.7 },
] as const

export type DemoCaptionKey = (typeof DEMO_CAPTIONS)[number]['key']

/**
 * Anything on the landing can send the reader into the video at a moment,
 * with sound if they asked for it. The player listens; the sender does not
 * need a ref to it.
 */
export const DEMO_EVENT = 'antwork:demo'

export interface DemoRequest {
  /** Seconds into the video. Defaults to the start. */
  at?: number
  /** Unmute. Only honoured inside a user gesture, which every sender is. */
  sound?: boolean
}

export function requestDemo(detail: DemoRequest = {}) {
  window.dispatchEvent(new CustomEvent<DemoRequest>(DEMO_EVENT, { detail }))
}

export function chapterAt(seconds: number): number {
  return DEMO_CHAPTERS.reduce((acc, c, i) => (seconds >= c.start ? i : acc), 0)
}

export function captionAt(seconds: number): DemoCaptionKey {
  return DEMO_CAPTIONS.reduce<DemoCaptionKey>((acc, c) => (seconds >= c.start ? c.key : acc), 'title')
}

/** `m:ss`. Never `NaN:aN`, which is what an unloaded duration produces. */
export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const total = Math.floor(seconds)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}
