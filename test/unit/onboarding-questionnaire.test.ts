import { parseQuestionnaireAnswers } from '@/lib/onboarding-questionnaire'

describe('parseQuestionnaireAnswers', () => {
  const valid = { foundVia: 'reddit', aiTools: ['claude'], activeSocials: ['linkedin', 'bluesky'] }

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

  it('refuses "none" next to a tool', () => {
    expect(parseQuestionnaireAnswers({ ...valid, aiTools: ['none', 'claude'] })).toBeNull()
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
