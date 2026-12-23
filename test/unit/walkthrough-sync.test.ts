import { readFileSync } from 'fs'
import path from 'path'
import { activeStepIndex, formatTimestamp, vttCueStarts } from '@/lib/walkthrough-sync'
import { CLAUDE_WALKTHROUGH } from '@/lib/mcp-install'

// Step starts as a hub with a walkthrough declares them (`video.chapters`).
// No hub shows one now: Claude's recording walks through the custom connector
// dialog, and its hub sends the reader to the plugin listing instead. The
// recording still plays in the in-app install panel.
const claude = CLAUDE_WALKTHROUGH
const chapters = [7.18, 10.618, 20.56, 33.71]

describe('activeStepIndex', () => {
  it('holds the first step through the intro', () => {
    expect(activeStepIndex(0, chapters)).toBe(0)
    expect(activeStepIndex(3, chapters)).toBe(0)
  })

  it('switches exactly at each start', () => {
    chapters.forEach((start, i) => {
      expect(activeStepIndex(start, chapters)).toBe(i)
      if (i > 0) expect(activeStepIndex(start - 0.01, chapters)).toBe(i - 1)
    })
  })

  it('stays on the last step until the end', () => {
    expect(activeStepIndex(claude.duration, chapters)).toBe(chapters.length - 1)
  })

  it('makes a seek to a step highlight that step', () => {
    // Seeking sets currentTime to the chapter start; the next timeupdate must
    // agree with the click, or the highlight would jump back a step.
    chapters.forEach((start, i) => expect(activeStepIndex(start, chapters)).toBe(i))
  })
})

describe('formatTimestamp', () => {
  it('floors like a player clock', () => {
    expect(formatTimestamp(7.7)).toBe('0:07')
    expect(formatTimestamp(66)).toBe('1:06')
    expect(formatTimestamp(0)).toBe('0:00')
  })
})

describe('vttCueStarts', () => {
  const cues = vttCueStarts(readFileSync(path.join(process.cwd(), 'public/automate', 'claude-setup.en.vtt'), 'utf8'))

  it('reads every cue of the recording, in order, inside its length', () => {
    expect(cues.length).toBeGreaterThan(4)
    const starts = cues.map((c) => c.start)
    expect([...starts].sort((x, y) => x - y)).toEqual(starts)
    expect(starts[starts.length - 1]).toBeLessThan(claude.duration)
    expect(cues.some((c) => c.text.includes('Now just ask'))).toBe(true)
  })
})
