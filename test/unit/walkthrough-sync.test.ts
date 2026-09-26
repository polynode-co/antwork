import { readFileSync } from 'fs'
import path from 'path'
import { activeStepIndex, formatTimestamp, vttCueStarts } from '@/lib/walkthrough-sync'
import { CLIENT_ANGLE } from '@/lib/automation-pages'

const chatgpt = CLIENT_ANGLE.chatgpt.en.video!
const chapters = chatgpt.chapters!.map((c) => c.start)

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
    expect(activeStepIndex(chatgpt.duration, chapters)).toBe(chapters.length - 1)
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

// The narration each step starts on. A re-recorded video that moves a line
// fails here instead of silently seeking to the wrong moment.
const WALKTHROUGHS = [
  {
    client: 'chatgpt',
    vtt: 'chatgpt-setup.en.vtt',
    expected: [
      'turn on Developer mode',
      'open Plugins',
      "create an app with Antwork's server URL",
      'Check the permissions and authorize',
      'Now just ask',
    ],
  },
  {
    client: 'claude-desktop',
    vtt: 'claude-setup.en.vtt',
    expected: [
      'open Customize, then Connectors',
      "add a custom connector with Antwork's server URL",
      'Check the permissions and authorize',
      'Now just ask',
    ],
  },
] as const

describe.each(WALKTHROUGHS)('$client walkthrough chapters', ({ client, vtt, expected }) => {
  const video = CLIENT_ANGLE[client].en.video!
  const starts = video.chapters!.map((c) => c.start)
  const cues = vttCueStarts(readFileSync(path.join(process.cwd(), 'public/automate', vtt), 'utf8'))

  it('has one chapter per written step, in order', () => {
    expect(starts).toHaveLength(expected.length)
    expect([...starts].sort((a, b) => a - b)).toEqual(starts)
  })

  it.each(expected.map((phrase, i) => [i, phrase] as const))(
    'step %i starts on the cue that says "%s"',
    (i, phrase) => {
      const cue = cues.find((c) => c.start === starts[i])
      expect(cue).toBeDefined()
      expect(cue!.text).toContain(phrase)
    }
  )

  it('marks exactly one step as the one that asks for the URL, on the URL cue', () => {
    const urlSteps = video.chapters!.filter((c) => c.copyUrl)
    expect(urlSteps).toHaveLength(1)
    expect(cues.find((c) => c.start === urlSteps[0].start)!.text).toContain('server URL')
  })

  it('uses the same chapters in every locale', () => {
    expect(CLIENT_ANGLE[client].es.video!.chapters).toEqual(video.chapters)
  })

  it('ends before the video does', () => {
    expect(starts[starts.length - 1]).toBeLessThan(video.duration)
  })
})
