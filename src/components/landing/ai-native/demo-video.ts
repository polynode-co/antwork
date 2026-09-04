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
  { key: 'title', start: 0.6, length: 6.2 },
  { key: 'ask', start: 7.9, length: 10.4 },
  { key: 'compose', start: 24.7, length: 8.6 },
  { key: 'calendar', start: 36.6, length: 2.44 },
  { key: 'analytics', start: 41.7, length: 8.84 },
  { key: 'setup', start: 52.6, length: 9.32 },
  { key: 'end', start: 64.7, length: 4.72 },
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

/**
 * Broadcast subtitles run about two short lines at a time. One narration line
 * is eight to ten seconds of speech, which on a phone would be five lines
 * covering half the picture, so each line is broken into cues the way a
 * subtitler would break it, and each cue holds the screen for its share of
 * the line's window.
 *
 * The split happens on the translated text, so Spanish breaks at Spanish
 * sentence ends. The windows still come from the English audio, because that
 * is what is being spoken in every language.
 */
const MAX_CUE_CHARS = 74

export interface DemoCue {
  text: string
  start: number
  end: number
}

export function cueWindows(text: string, start: number, length: number): DemoCue[] {
  const parts = splitIntoCues(text)
  const total = parts.reduce((n, c) => n + c.length, 0) || 1
  let at = start
  return parts.map((part) => {
    const end = at + (part.length / total) * length
    const cue = { text: part, start: at, end }
    at = end
    return cue
  })
}

/** Sentences first, merged while they fit, and long ones broken on a space. */
function splitIntoCues(text: string): string[] {
  const sentences = text.match(/[^.!?]+[.!?]*\s*/g) ?? [text]
  const out: string[] = []
  for (const raw of sentences) {
    const piece = raw.trim()
    if (!piece) continue
    const last = out[out.length - 1]
    if (last && last.length + 1 + piece.length <= MAX_CUE_CHARS) {
      out[out.length - 1] = `${last} ${piece}`
    } else if (piece.length <= MAX_CUE_CHARS) {
      out.push(piece)
    } else {
      out.push(...breakOnSpaces(piece))
    }
  }
  return out.length > 0 ? out : [text]
}

function breakOnSpaces(piece: string): string[] {
  const out: string[] = []
  let line = ''
  for (const word of piece.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word
    if (next.length > MAX_CUE_CHARS && line) {
      out.push(line)
      line = word
    } else {
      line = next
    }
  }
  if (line) out.push(line)
  return out
}

/** Every cue of every line, in order. */
export function allCues(line: (key: DemoCaptionKey) => string): DemoCue[] {
  return DEMO_CAPTIONS.flatMap((c) => cueWindows(line(c.key), c.start, c.length))
}

export function cueAt(cues: DemoCue[], seconds: number): DemoCue | null {
  return cues.find((c) => seconds >= c.start && seconds < c.end) ?? null
}

/**
 * The same cues as a WebVTT file, for the one player we do not control.
 *
 * iPhone Safari has no Fullscreen API for ordinary elements, so fullscreen
 * there is the operating system's own video player and our overlay is not on
 * screen. A text track survives into it. Everywhere else this track stays
 * `hidden` and the styled overlay does the work.
 */
export function buildCaptionsVtt(line: (key: DemoCaptionKey) => string): string {
  const cues = allCues(line).map((c) => `${vttTime(c.start)} --> ${vttTime(c.end)}\n${c.text}`)
  return `WEBVTT\n\n${cues.join('\n\n')}\n`
}

function vttTime(seconds: number): string {
  const ms = Math.round(seconds * 1000)
  const pad = (n: number, w = 2) => String(n).padStart(w, '0')
  return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)}.${pad(ms % 1000, 3)}`
}

/** `m:ss`. Never `NaN:aN`, which is what an unloaded duration produces. */
export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const total = Math.floor(seconds)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}
