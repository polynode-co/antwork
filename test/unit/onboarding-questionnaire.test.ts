import { existsSync } from 'fs'
import { join } from 'path'
import {
  ACTIVE_SOCIALS,
  AI_TOOL_CLIENT,
  AI_TOOLS,
  OPTION_LOGOS,
  parsePartialQuestionnaireAnswers,
  parseQuestionnaireAnswers,
} from '@/lib/onboarding-questionnaire'

describe('parseQuestionnaireAnswers', () => {
  const valid = { foundVia: 'reddit', aiTools: ['claude'], activeSocials: ['linkedin', 'pinterest'] }

  it('accepts a complete answer set', () => {
    expect(parseQuestionnaireAnswers(valid)).toEqual(valid)
  })

  it('requires all three questions', () => {
    expect(parseQuestionnaireAnswers({ ...valid, foundVia: undefined })).toBeNull()
    expect(parseQuestionnaireAnswers({ ...valid, aiTools: [] })).toBeNull()
    expect(parseQuestionnaireAnswers({ ...valid, activeSocials: [] })).toBeNull()
  })

  it('rejects values outside the lists instead of dropping them', () => {
    expect(parseQuestionnaireAnswers({ ...valid, foundVia: 'tv' })).toBeNull()
    expect(parseQuestionnaireAnswers({ ...valid, aiTools: ['claude', 'hal9000'] })).toBeNull()
  })

  it('accepts the terminal clients, and maps them to their install steps', () => {
    const parsed = parseQuestionnaireAnswers({ ...valid, aiTools: ['claude_code', 'codex'] })
    expect(parsed?.aiTools).toEqual(['claude_code', 'codex'])
    expect(AI_TOOL_CLIENT.claude_code).toBe('claude-code')
    expect(AI_TOOL_CLIENT.codex).toBe('codex')
  })

  // Cut to seven plus "other" on 2026-10-24; an answer from the old list
  // means the form and this list drifted.
  it('rejects options that were cut', () => {
    expect(parseQuestionnaireAnswers({ ...valid, aiTools: ['copilot'] })).toBeNull()
    expect(parseQuestionnaireAnswers({ ...valid, aiTools: ['none'] })).toBeNull()
    expect(parseQuestionnaireAnswers({ ...valid, activeSocials: ['threads'] })).toBeNull()
  })

  it('offers seven picks and "other" last, each pick with its logo', () => {
    for (const list of [AI_TOOLS, ACTIVE_SOCIALS]) {
      expect(list).toHaveLength(8)
      expect(list[list.length - 1]).toBe('other')
      for (const value of list.slice(0, -1)) {
        const logo = OPTION_LOGOS[value as keyof typeof OPTION_LOGOS]
        expect(logo).toBeDefined()
        expect(existsSync(join(process.cwd(), 'public', logo!))).toBe(true)
      }
    }
    for (const value of ['google', 'claude_directory', 'reddit', 'linkedin', 'x', 'youtube', 'instagram'] as const) {
      const logo = OPTION_LOGOS[value]
      expect(logo).toBeDefined()
      expect(existsSync(join(process.cwd(), 'public', logo!))).toBe(true)
    }
    expect(AI_TOOL_CLIENT.grok).toBe('grok')
    expect(AI_TOOL_CLIENT.gemini).toBe('gemini-app')
  })

  it('keeps free text only for "other", trimmed and capped', () => {
    expect(parseQuestionnaireAnswers({ ...valid, foundViaOther: 'a podcast' })).toEqual(valid)
    const other = parseQuestionnaireAnswers({ ...valid, foundVia: 'other', foundViaOther: `  ${'x'.repeat(300)} ` })
    expect(other?.foundViaOther).toHaveLength(120)
  })

  it('keeps "other" text on the AI and socials questions only when "other" is picked', () => {
    const parsed = parseQuestionnaireAnswers({
      ...valid,
      aiTools: ['other'],
      aiToolsOther: ' Perplexity ',
      activeSocials: ['linkedin'],
      activeSocialsOther: 'Mastodon',
    })
    expect(parsed?.aiToolsOther).toBe('Perplexity')
    expect(parsed?.activeSocialsOther).toBeUndefined()
  })

  it('dedupes repeated picks', () => {
    expect(parseQuestionnaireAnswers({ ...valid, aiTools: ['claude', 'claude'] })?.aiTools).toEqual(['claude'])
  })
})

/**
 * A skip keeps what was already answered. In prd, someone picked "Google
 * search", pressed OK, then "Skip for now" — and was recorded with no source.
 */
describe('parsePartialQuestionnaireAnswers', () => {
  it('keeps the answered question and leaves the rest absent', () => {
    expect(
      parsePartialQuestionnaireAnswers({ foundVia: 'google', aiTools: [], activeSocials: [] }),
    ).toEqual({ foundVia: 'google' })
  })

  it('treats no answers at all as an empty set, not an error', () => {
    expect(parsePartialQuestionnaireAnswers(undefined)).toEqual({})
    expect(parsePartialQuestionnaireAnswers({ foundVia: null, aiTools: [], activeSocials: [] })).toEqual({})
  })

  it('still rejects a value outside the lists', () => {
    expect(parsePartialQuestionnaireAnswers({ foundVia: 'tv' })).toBeNull()
    expect(parsePartialQuestionnaireAnswers({ aiTools: ['hal9000'] })).toBeNull()
  })

  it('keeps "other" text only for a question answered "other"', () => {
    expect(
      parsePartialQuestionnaireAnswers({ foundVia: 'other', foundViaOther: ' a podcast ', aiToolsOther: 'x' }),
    ).toEqual({ foundVia: 'other', foundViaOther: 'a podcast' })
  })
})
