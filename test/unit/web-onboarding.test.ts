/**
 * Web onboarding v2 (`src/lib/web-onboarding.ts`): the page order, resuming
 * mid-way, skipping each page, how the chosen AI is connected (one click,
 * written steps, or the setup prompt for an AI with neither), and what the
 * answers turn into.
 */

import {
  aiConnectPlan,
  answerEventValue,
  EMPTY_PROGRESS,
  firstPostNetwork,
  FLOW,
  flowFor,
  isFirstPostDone,
  nameFromWebsite,
  nextStep,
  parseFlowAnswers,
  parseFlowProgress,
  preferredTimes,
  previousStep,
  resumeProgress,
  webOnboardingV2On,
  websiteUrl,
  type FlowProgress,
} from '@/lib/web-onboarding'
import en from '@/messages/en.json'
import es from '@/messages/es.json'

const at = (step: FlowProgress['step'], ms: number, answers = {}): FlowProgress => ({
  step,
  answers,
  skipped: [],
  at: ms,
})

describe('web onboarding v2: pages', () => {
  it('asks the questions first, then sets up from them, and ends on done', () => {
    expect(FLOW).toEqual([
      'found_via',
      'about',
      'networks',
      'ai',
      'cadence',
      'connect_ai',
      'connect_socials',
      'first_post',
      'done',
    ])
  })

  it('leaves out the source question for someone who answered it on the consent screen', () => {
    expect(flowFor({ foundViaAnswered: true })[0]).toBe('about')
    expect(flowFor({ foundViaAnswered: false })[0]).toBe('found_via')
  })

  it('reads the flag as on for a boolean rollout or the test variant only', () => {
    expect(webOnboardingV2On(true)).toBe(true)
    expect(webOnboardingV2On('test')).toBe(true)
    expect(webOnboardingV2On('control')).toBe(false)
    expect(webOnboardingV2On(false)).toBe(false)
    expect(webOnboardingV2On(undefined)).toBe(false)
  })
})

describe('web onboarding v2: resume mid-way', () => {
  const steps = flowFor({ foundViaAnswered: false })

  it('starts on the first page with nothing saved', () => {
    expect(resumeProgress(null, null, steps)).toEqual({ ...EMPTY_PROGRESS, step: 'found_via' })
  })

  it('resumes at the page saved on the user document, on a new device', () => {
    const server = at('connect_socials', 100, { ai: 'chatgpt', networks: ['linkedin'] })
    expect(resumeProgress(null, server, steps)).toEqual(server)
  })

  it('takes the newer of this browser and the server', () => {
    const local = at('first_post', 200)
    const server = at('connect_ai', 100)
    expect(resumeProgress(local, server, steps).step).toBe('first_post')
    expect(resumeProgress(at('about', 50), server, steps).step).toBe('connect_ai')
  })

  it('moves past a page this person no longer sees', () => {
    const noSource = flowFor({ foundViaAnswered: true })
    expect(resumeProgress(at('found_via', 1), null, noSource).step).toBe('about')
  })

  it('round-trips progress through the parser, dropping what is not valid', () => {
    const parsed = parseFlowProgress({
      step: 'cadence',
      answers: { ai: 'claude', networks: ['x', 'myspace', 'x'], postsPerWeek: 4, timezone: 'Mars/Base' },
      skipped: ['connect_ai', 'nope'],
      at: 7,
    })
    expect(parsed).toEqual({
      step: 'cadence',
      answers: { ai: 'claude', networks: ['x'] },
      skipped: ['connect_ai'],
      at: 7,
    })
    expect(parseFlowProgress({ step: 'elsewhere' })).toBeNull()
  })
})

describe('web onboarding v2: skip at each step', () => {
  const steps = flowFor({ foundViaAnswered: false })

  it.each(steps.slice(0, -1))('skipping %s moves on to the next page', (step) => {
    const next = nextStep(step, steps)
    expect(steps.indexOf(next)).toBe(steps.indexOf(step) + 1)
  })

  it('stays on done, and Back never goes before the first page', () => {
    expect(nextStep('done', steps)).toBe('done')
    expect(previousStep('found_via', steps)).toBe('found_via')
    expect(previousStep('connect_ai', steps)).toBe('cadence')
  })

  it('records no answer for a page passed unanswered', () => {
    for (const step of steps) expect(answerEventValue(step, {})).toBeNull()
  })
})

describe('web onboarding v2: connecting the chosen AI', () => {
  it('is one click where the client opens with Antwork filled in', () => {
    expect(aiConnectPlan('chatgpt')).toMatchObject({ kind: 'one_click', client: { id: 'chatgpt' } })
    expect(aiConnectPlan('claude')).toMatchObject({ kind: 'one_click', client: { id: 'claude-desktop' } })
    expect(aiConnectPlan('cursor')).toMatchObject({ kind: 'one_click', client: { id: 'cursor' } })
  })

  it('is the written steps for a client with no one-click connect', () => {
    expect(aiConnectPlan('claude_code')).toMatchObject({ kind: 'steps', client: { id: 'claude-code' } })
    expect(aiConnectPlan('codex')).toMatchObject({ kind: 'steps', client: { id: 'codex' } })
  })

  it('is the copyable setup prompt for an AI with no client of ours, or none picked', () => {
    expect(aiConnectPlan('other')).toEqual({ kind: 'prompt' })
    expect(aiConnectPlan(undefined)).toEqual({ kind: 'prompt' })
  })
})

describe('web onboarding v2: what the answers set up', () => {
  it('turns the picked times of day into preferred times, the morning by default', () => {
    expect(preferredTimes(['evening', 'morning'])).toEqual(['09:00', '18:00'])
    expect(preferredTimes(undefined)).toEqual(['09:00'])
    expect(preferredTimes([])).toEqual(['09:00'])
  })

  it('stores the website as https and suggests a name from it', () => {
    expect(websiteUrl('www.acme-studio.com')).toBe('https://www.acme-studio.com')
    expect(websiteUrl('http://acme.com/')).toBe('https://acme.com/')
    expect(websiteUrl('not a site')).toBe('')
    expect(nameFromWebsite('https://www.acme-studio.com')).toBe('Acme Studio')
  })

  it('aims the first post at the first picked network that is connected', () => {
    expect(firstPostNetwork(['instagram', 'linkedin'], ['linkedin', 'x'])).toBe('linkedin')
    expect(firstPostNetwork(['instagram'], ['x'])).toBe('x')
    expect(firstPostNetwork(['instagram'], [])).toBe('instagram')
    expect(firstPostNetwork(undefined, [])).toBeNull()
  })

  it('counts a scheduled, published or held post as the first post done, not a draft', () => {
    expect(isFirstPostDone('scheduled')).toBe(true)
    expect(isFirstPostDone('published')).toBe(true)
    expect(isFirstPostDone('pending_approval')).toBe(true)
    expect(isFirstPostDone('draft')).toBe(false)
    expect(isFirstPostDone('failed')).toBe(false)
  })

  it('keeps no description or typed name, and only whether a website was given in the event', () => {
    // A description or name saved by an earlier build is dropped on read.
    const answers = parseFlowAnswers({ kind: 'business', name: 'Acme', description: 'Coffee tips', website: 'acme.com' })
    expect(answers).toEqual({ kinds: ['business'], website: 'acme.com' })
    expect(answerEventValue('about', answers)).toEqual({ value: ['business'], has_website: true })
  })

  it('keeps business, personal or both as a list, and reads the single value saved before', () => {
    expect(parseFlowAnswers({ kinds: ['personal', 'business', 'business', 'agency'] }).kinds).toEqual(['business', 'personal'])
    expect(parseFlowAnswers({ kinds: ['personal'] }).kinds).toEqual(['personal'])
    expect(parseFlowAnswers({ kind: 'personal' }).kinds).toEqual(['personal'])
    expect(parseFlowAnswers({ kinds: [] }).kinds).toBeUndefined()
    expect(answerEventValue('about', { kinds: ['business', 'personal'] })).toEqual({
      value: ['business', 'personal'],
      has_website: false,
    })
  })
})

describe('web onboarding v2: a Continue that waits says when it unlocks', () => {
  it.each([
    ['en', en],
    ['es', es],
  ] as const)('names the Continue button in both waiting lines (%s)', (_locale, messages) => {
    const flow = messages.onboarding.flow
    expect(flow.connectAi.unlocks).toContain(flow.continue)
    expect(flow.connectAi.unlocks).toContain('{ai}')
    expect(flow.firstPost.unlocks).toContain(flow.continue)
  })
})
