import { readFileSync } from 'fs'
import path from 'path'
import { activeStepIndex, formatTimestamp, vttCueStarts } from '@/lib/walkthrough-sync'
import { CLIENT_ANGLE } from '@/lib/automation-pages'

const chatgpt = CLIENT_ANGLE.chatgpt.en.video!
const chapters = chatgpt.chapters!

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

describe('ChatGPT walkthrough chapters', () => {
  const vtt = readFileSync(path.join(process.cwd(), 'public/automate/chatgpt-setup.en.vtt'), 'utf8')
  const cues = vttCueStarts(vtt)

  // The narration each step starts on. A re-recorded video that moves a line
  // fails here instead of silently seeking to the wrong moment.
  const expected = [
    'turn on Developer mode',
    'open Plugins',
    "create an app with Antwork's server URL",
    'Check the permissions and authorize',
    'Now just ask',
  ]

  it('has one chapter per written step, in order', () => {
    expect(chapters).toHaveLength(expected.length)
    expect([...chapters].sort((a, b) => a - b)).toEqual(chapters)
  })

  it.each(expected.map((phrase, i) => [i, phrase] as const))(
    'step %i starts on the cue that says "%s"',
    (i, phrase) => {
      const cue = cues.find((c) => c.start === chapters[i])
      expect(cue).toBeDefined()
      expect(cue!.text).toContain(phrase)
    }
  )

  it('ends before the video does', () => {
    expect(chapters[chapters.length - 1]).toBeLessThan(chatgpt.duration)
  })
})
