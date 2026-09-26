/**
 * The arithmetic behind a walkthrough whose written steps follow the video.
 *
 * Kept free of React and the DOM so the only thing that can drift — which step
 * a given second belongs to — is tested directly.
 */

/**
 * Which step the video is in at `time`: the last step that has started.
 *
 * Before the first step starts (the intro) the first step is current, so the
 * list never shows nothing highlighted while the video plays its opening line.
 */
export function activeStepIndex(time: number, starts: readonly number[]): number {
  let active = 0
  for (let i = 0; i < starts.length; i++) {
    if (time >= starts[i]) active = i
  }
  return active
}

/** `m:ss`, floored the way a player's clock reads. */
export function formatTimestamp(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

/** Start times, in seconds, of every cue in a WebVTT file. */
export function vttCueStarts(vtt: string): { start: number; text: string }[] {
  const cues: { start: number; text: string }[] = []
  const blocks = vtt.replace(/\r/g, '').split(/\n\n+/)
  for (const block of blocks) {
    const lines = block.split('\n')
    const timing = lines.findIndex((l) => l.includes('-->'))
    if (timing === -1) continue
    const match = /^(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)/.exec(lines[timing].trim())
    if (!match) continue
    const [, h, m, s] = match
    cues.push({
      start: Number(h ?? 0) * 3600 + Number(m) * 60 + Number(s),
      text: lines.slice(timing + 1).join(' '),
    })
  }
  return cues
}
