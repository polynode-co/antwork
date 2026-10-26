/**
 * Telegram takes 4096 characters as a message and 1024 as the caption of a
 * photo, video or album. The text is never split, so a post with media is
 * held to 1024 everywhere a limit is checked: the compose bar and create
 * (`validateTextForPlatform`), and MCP draft and dispatch (`charLimitInfo`,
 * `assessPost`).
 */
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => {
    throw new Error('never reads Firestore: lookups are injected');
  },
}))

import { validateTextForPlatform } from '@/lib/platforms/common/text-validations'
import { assessPost, charLimitInfo, type MediaLookups } from '@/lib/posts/post-readiness'

const lookups: MediaLookups = { mediaTypes: async () => new Map(), mediaDurations: async () => new Map() }
const photo = 'https://firebasestorage.googleapis.com/v0/b/b/o/ws%2Fa.jpg?alt=media'

describe('Telegram caption limit', () => {
  it('validates text alone against 4096 and a caption against 1024', () => {
    const text = 'x'.repeat(2000)
    expect(validateTextForPlatform('telegram', text).valid).toBe(true)
    const caption = validateTextForPlatform('telegram', text, undefined, { hasMedia: true })
    expect(caption).toMatchObject({ valid: false, maxLength: 1024 })
    expect(caption.error).toContain('captions on a post with media')
    // Other platforms keep their one limit with media.
    expect(validateTextForPlatform('linkedin', text, undefined, { hasMedia: true }).maxLength).toBe(3000)
  })

  it('reports the caption limit to MCP drafts and refuses it at dispatch', async () => {
    const text = 'y'.repeat(1500)
    expect(charLimitInfo('telegram', text)).toMatchObject({ characterLimit: 4096 })
    const info = charLimitInfo('telegram', text, true)
    expect(info).toMatchObject({ characterLimit: 1024, overLimit: true })
    expect(info.characterLimitWarning).toContain('caption limit for a post with media')

    const post = { id: 'p', workspaceId: 'w', platform: 'telegram', accountId: 'a', text, mediaUrls: [photo] }
    const draft = await assessPost(post, { phase: 'draft', lookups })
    expect(draft.chars.overLimit).toBe(true)
    const dispatch = await assessPost(post, { phase: 'dispatch', lookups })
    expect(dispatch.refusal).toMatchObject({ error: 'over_character_limit', characterLimit: 1024 })

    const textOnly = await assessPost({ ...post, mediaUrls: [] }, { phase: 'dispatch', lookups })
    expect(textOnly.refusal).toBeNull()
  })
})
