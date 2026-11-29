/**
 * A YouTube spoken language (`defaultAudioLanguage`) that is not a language
 * code: the composer's box took any text, and YouTube refused the upload with
 * a 400 at publish (#3614). The composer and the dispatch guard share
 * `spokenLanguageProblem`.
 */

import { spokenLanguageProblem } from '@/lib/platforms/youtube/captions'
import { checkPlatformSettingsForPublish, draftSettingsNotice } from '@/lib/posts/post-readiness'

describe('spokenLanguageProblem', () => {
  it.each(['ar', 'en', 'pt-BR', 'es-419', ' fr ', '', '   '])('takes %p', (value) => {
    expect(spokenLanguageProblem(value)).toBeNull()
  })

  it('takes no value at all', () => {
    expect(spokenLanguageProblem(undefined)).toBeNull()
    expect(spokenLanguageProblem(null)).toBeNull()
  })

  it.each(['Arabic', 'English (US)', 'pt_BR', 'e'])('refuses %p, naming it', (value) => {
    expect(spokenLanguageProblem(value)).toBe(
      `The video's spoken language "${value}" is not a language code YouTube takes. Use a code such as "en", "es" or "pt-BR" in the post's YouTube settings.`
    )
  })

  it('refuses a value that is not text', () => {
    expect(spokenLanguageProblem(12)).toMatch(/must be a language code/)
  })
})

describe('the YouTube settings guard', () => {
  const post = (language: unknown) => ({
    id: 'p1',
    accountId: 'acc',
    platform: 'youtube',
    platformMetadata: { acc: { defaultAudioLanguage: language } },
  })

  it('refuses a language name with the settings link', () => {
    expect(checkPlatformSettingsForPublish('youtube', post('Arabic'), 'https://antwork.io/s')).toMatchObject({
      error: 'invalid_option',
      setting: 'defaultAudioLanguage',
      platform: 'youtube',
      postId: 'p1',
      settingsUrl: 'https://antwork.io/s',
    })
  })

  it('lets a code, an empty value and no setting through', () => {
    expect(checkPlatformSettingsForPublish('youtube', post('ar'), null)).toBeNull()
    expect(checkPlatformSettingsForPublish('youtube', post(''), null)).toBeNull()
    expect(checkPlatformSettingsForPublish('youtube', { id: 'p1', accountId: 'acc', platform: 'youtube' }, null)).toBeNull()
  })

  it('reads only the post account\'s own settings', () => {
    const other = { ...post('ar'), platformMetadata: { other: { defaultAudioLanguage: 'Arabic' }, acc: {} } }
    expect(checkPlatformSettingsForPublish('youtube', other, null)).toBeNull()
  })

  it('tells a draft which setting blocks the publish', () => {
    expect(draftSettingsNotice('youtube', post('Arabic'), null)).toMatchObject({
      setting: 'defaultAudioLanguage',
      blocksPublish: true,
    })
  })
})
