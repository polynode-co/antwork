/**
 * `draft-input.ts`: the model's draft arguments turned into what a post stores.
 *
 * Each function is a port of the agent's Python (`platform_options.py`,
 * `linkedin_mentions.py`, `pinterest_boards.py`, `post_defaults.py`,
 * `_media_outside_workspace`), and the refusals keep its codes and sentences:
 * they reach the model as tool results, and `mcp_results._EXPECTED_CODES`
 * classifies them by code.
 */

import { readFileSync } from 'fs'
import { join } from 'path'

// Storage holds every object but `missing.jpg` (#3601).
const mockStorageExists = jest.fn(async (path: string) => [!path.endsWith('/missing.jpg')])
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => {
    throw new Error('draft-input reads no Firestore of its own here')
  },
  getAdminStorage: () => ({ bucket: () => ({ file: (path: string) => ({ exists: () => mockStorageExists(path) }) }) }),
}))
jest.mock('@/lib/platforms/linkedin/companies', () => ({ findLinkedInCompany: jest.fn() }))
jest.mock('@/lib/platforms/common/token-utils', () => ({ ensureValidToken: jest.fn(async () => 'token') }))
jest.mock('@/lib/platforms/pinterest/token', () => ({ refreshPinterestToken: jest.fn() }))
jest.mock('@/lib/platforms/pinterest/boards', () => ({
  ...jest.requireActual('@/lib/platforms/pinterest/boards'),
  listPinterestBoards: jest.fn(),
}))
jest.mock('@/lib/media/media-types', () => ({
  ...jest.requireActual('@/lib/media/media-types'),
  getMediaTypesByUrl: jest.fn(async () => new Map([['https://cdn.example/in-library', 'image']])),
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))

import { findLinkedInCompany } from '@/lib/platforms/linkedin/companies'
import { listPinterestBoards, PinterestBoardsLookupError } from '@/lib/platforms/pinterest/boards'
import { reportServerError } from '@/lib/server-error-reporting'
import { YOUTUBE_CATEGORIES } from '@/lib/platforms/youtube/categories'
import {
  applyPostDefaults,
  assertLibraryMedia,
  createDraftContext,
  describePlatformOptions,
  draftBoardNotice,
  normalizePlatformOptions,
  resolveUserTags,
  validateBoardChoice,
  type DraftAccount,
} from '@/lib/posts/draft-input'
import { youtubeTagsLength } from '@/lib/platforms/youtube/tags'

// The MCP caller of `normalizePlatformOptions`: every assertion below is the
// one `normalizeMcpPlatformOptions` had, unchanged, so the generalisation
// cannot have moved the MCP answers.
const normalizeMcpPlatformOptions = (platform: string, options: unknown, opts: { allowActions?: boolean } = {}) =>
  normalizePlatformOptions(platform, options, { ...opts, caller: 'mcp' })

const findCompany = findLinkedInCompany as jest.Mock
const listBoards = listPinterestBoards as jest.Mock

const LINKEDIN: DraftAccount = { id: 'acc-li', platform: 'linkedin', workspaceId: 'ws-1', isActive: true }
const PINTEREST: DraftAccount = { id: 'acc-pin', platform: 'pinterest', workspaceId: 'ws-1', isActive: true }
const BOARDS = [
  { id: 'b1', name: 'Recipes', description: '' },
  { id: 'b2', name: 'Travel', description: '' },
]

beforeEach(() => {
  jest.clearAllMocks()
  listBoards.mockResolvedValue(BOARDS)
})

describe('normalizeMcpPlatformOptions', () => {
  it('stores what the composer stores, stripped, and an emptied text clears', () => {
    expect(
      normalizeMcpPlatformOptions('YouTube', { privacyStatus: 'unlisted', title: '  Launch  ', madeForKids: false })
    ).toEqual({ patch: { privacyStatus: 'unlisted', title: 'Launch', madeForKids: false } })
    expect(normalizeMcpPlatformOptions('pinterest', { pinTitle: '   ' })).toEqual({ patch: { pinTitle: null } })
    expect(normalizeMcpPlatformOptions('youtube', { title: null })).toEqual({ patch: { title: null } })
  })

  it.each([
    ['youtube', { resolution: '4k' }, "Unknown youtube setting 'resolution'. Valid settings: captions, categoryId, containsSyntheticMedia, defaultAudioLanguage, firstComment, madeForKids, playlist, privacyStatus, tags, thumbnailUrl, title."],
    ['pinterest', { boardId: 'x' }, "Unknown pinterest setting 'boardId'. Valid settings: link, newBoardName, pinTitle. The board is not a setting: pass its id as pinterest_board_id."],
    ['youtube', { privacyStatus: 'friends' }, 'privacyStatus must be one of: public, unlisted, private.'],
    ['youtube', { madeForKids: 'no' }, 'madeForKids must be true or false.'],
    ['youtube', { title: 7 }, 'title must be text.'],
    ['pinterest', { link: 'ftp://example.com' }, 'link must be a full web address starting with https://.'],
    ['pinterest', { link: 'https://localhost' }, 'link must be a full web address starting with https://.'],
    ['pinterest', { link: 42 }, 'link must be a web address.'],
  ])('%s %j is refused: %s', (platform, options, error) => {
    expect(normalizeMcpPlatformOptions(platform, options)).toEqual({ error })
  })

  // A length refusal carries its code beside the sentence, so the MCP
  // analytics score it as the product working (#3326).
  it.each([
    ['youtube', { title: 'x'.repeat(101) }, 'title is 101 characters; the limit is 100.'],
    ['pinterest', { link: `https://example.com/${'x'.repeat(2100)}` }, expect.stringMatching(/^link is \d+ characters; the limit is \d+\.$/)],
    ['threads', { topicTag: 'x'.repeat(51) }, 'topicTag is 51 characters; the limit is 50. Threads takes one topic per post.'],
  ])('%s %j is over its limit: over_character_limit', (platform, options, error) => {
    expect(normalizeMcpPlatformOptions(platform, options)).toEqual({ error, code: 'over_character_limit' })
  })

  it('a topic with a period is refused without a length code', () => {
    expect(normalizeMcpPlatformOptions('threads', { topicTag: 'Node.js' })).toEqual({
      error: 'topicTag cannot contain a period (.) or an ampersand (&). Threads takes one topic per post.',
    })
  })

  it('ignores options on a platform with none, with a note, when drafting; an edit still refuses', () => {
    expect(normalizeMcpPlatformOptions('discord', { publishType: 'story' })).toEqual({
      patch: {},
      note: 'platform_options was ignored: discord posts have no settings.',
    })
    // X's one setting is its thread (#2722): the same as LinkedIn's below.
    expect(normalizeMcpPlatformOptions('x', { publishType: 'story' })).toEqual({
      patch: {},
      note: 'platform_options was ignored: x posts take only threadParts.',
    })
    expect(normalizeMcpPlatformOptions('', { title: 'x' })).toEqual({
      patch: {},
      note: 'platform_options was ignored: this platform posts have no settings.',
    })
    // LinkedIn's one setting is the first comment: a draft that sets
    // something else is still ignored, an edit is told what it takes.
    expect(normalizeMcpPlatformOptions('linkedin', { title: 'x' })).toEqual({
      patch: {},
      note: 'platform_options was ignored: linkedin posts take only firstComment.',
    })
    expect(normalizeMcpPlatformOptions('linkedin', { title: 'x' }, { allowActions: true })).toEqual({
      error: "Unknown linkedin setting 'title'. Valid settings: firstComment.",
    })
  })

  it('takes YouTube video tags as a list, or one comma-separated string, held to 500 characters', () => {
    expect(normalizeMcpPlatformOptions('youtube', { tags: ['home battery', ' #solar power ', 'Solar Power', ''] })).toEqual({
      patch: { tags: ['home battery', 'solar power'] },
    })
    expect(normalizeMcpPlatformOptions('youtube', { tags: 'home battery, solar power' })).toEqual({
      patch: { tags: ['home battery', 'solar power'] },
    })
    // Empty or null clears them: the hashtags are the video tags again.
    expect(normalizeMcpPlatformOptions('youtube', { tags: [] })).toEqual({ patch: { tags: null } })
    expect(normalizeMcpPlatformOptions('youtube', { tags: null })).toEqual({ patch: { tags: null } })
    // YouTube counts the commas, and quotes around a tag with a space: 2 x (10 + 2) + 1 = 25.
    expect(youtubeTagsLength(['solar home', 'solar home'.toUpperCase()])).toBe(25)
    const many = Array.from({ length: 50 }, (_, i) => `tag number ${i}`)
    expect(normalizeMcpPlatformOptions('youtube', { tags: many })).toEqual({
      error: expect.stringMatching(/^tags come to \d+ characters .* the limit is 500\.$/),
      code: 'over_character_limit',
    })
    expect(normalizeMcpPlatformOptions('youtube', { tags: [3] })).toEqual({ error: 'tags must be a list of strings.' })
    expect(normalizeMcpPlatformOptions('youtube', { tags: ['<b>'] })).toEqual({ error: 'tags cannot contain < or >.' })
  })

  it('takes the words agents use for an Instagram or Facebook feed post, stored as timeline', () => {
    for (const word of ['reel', 'Reels', 'feed', 'post']) {
      expect(normalizeMcpPlatformOptions('instagram', { publishType: word })).toEqual({ patch: { publishType: 'timeline' } })
    }
    for (const word of ['feed', 'post']) {
      expect(normalizeMcpPlatformOptions('facebook', { publishType: word })).toEqual({ patch: { publishType: 'timeline' } })
    }
    // A Facebook Reel is its own type (#3217); an Instagram one is a feed video.
    for (const word of ['reel', 'Reel', 'Reels']) {
      expect(normalizeMcpPlatformOptions('facebook', { publishType: word })).toEqual({ patch: { publishType: 'reel' } })
    }
    expect(normalizeMcpPlatformOptions('facebook', { coverUrl: 'https://example.com/c.jpg' })).toEqual({
      patch: { coverUrl: 'https://example.com/c.jpg' },
    })
    expect(normalizeMcpPlatformOptions('instagram', { publishType: 'story' })).toEqual({ patch: { publishType: 'story' } })
    for (const word of ['Story', 'stories', 'STORIES']) {
      expect(normalizeMcpPlatformOptions('facebook', { publishType: word })).toEqual({ patch: { publishType: 'story' } })
    }
    expect(normalizeMcpPlatformOptions('instagram', { publishType: 'Timeline' })).toEqual({ patch: { publishType: 'timeline' } })
    expect(normalizeMcpPlatformOptions('instagram', { publishType: 'carousel' })).toEqual({
      error: 'publishType must be one of: timeline, story.',
    })
  })

  it('takes the YouTube altered-or-synthetic declaration', () => {
    expect(normalizeMcpPlatformOptions('youtube', { containsSyntheticMedia: true })).toEqual({
      patch: { containsSyntheticMedia: true },
    })
  })

  it('counts a title in code points, as the agent did', () => {
    expect(normalizeMcpPlatformOptions('youtube', { title: '😀'.repeat(100) })).toEqual({
      patch: { title: '😀'.repeat(100) },
    })
  })

  it('accepts a real pin link', () => {
    expect(normalizeMcpPlatformOptions('pinterest', { link: ' https://user@shop.example.com:8443/p?x=1 ' })).toEqual({
      patch: { link: 'https://user@shop.example.com:8443/p?x=1' },
    })
  })

  it('never lets the model set TikTok settings', () => {
    expect(normalizeMcpPlatformOptions('tiktok', { privacyLevel: 'PUBLIC_TO_EVERYONE' })).toMatchObject({
      error: 'tiktok_settings_need_the_creator',
    })
  })

  it('takes newBoardName only where actions are allowed (update_post)', () => {
    expect(normalizeMcpPlatformOptions('pinterest', { newBoardName: 'Ideas' })).toEqual({
      error:
        'newBoardName is accepted by update_post, once the draft exists: creating a board is a change on ' +
        'Pinterest, which create_post does not make.',
    })
    expect(normalizeMcpPlatformOptions('pinterest', { newBoardName: ' Ideas ' }, { allowActions: true })).toEqual({
      patch: {},
      newBoardName: 'Ideas',
    })
    expect(normalizeMcpPlatformOptions('pinterest', { newBoardName: ' ' }, { allowActions: true })).toEqual({
      error: 'newBoardName must be the name of the board to create.',
    })
  })

  it('changes nothing for no options', () => {
    expect(normalizeMcpPlatformOptions('youtube', undefined)).toEqual({ patch: {} })
    expect(normalizeMcpPlatformOptions('youtube', {})).toEqual({ patch: {} })
    expect(normalizeMcpPlatformOptions('youtube', ['title'])).toEqual({
      error: 'platform_options must be an object of setting → value.',
    })
  })
})

describe('normalizePlatformOptions for the API', () => {
  const api = (platform: string, options: unknown, opts: { allowActions?: boolean } = {}) =>
    normalizePlatformOptions(platform, options, { ...opts, caller: 'api' })

  it('accepts what MCP accepts, with the same stored values', () => {
    expect(api('YouTube', { privacyStatus: 'unlisted', title: '  Launch  ', madeForKids: false })).toEqual({
      patch: { privacyStatus: 'unlisted', title: 'Launch', madeForKids: false },
    })
    expect(api('instagram', { publishType: 'story', postToGrid: true })).toEqual({
      patch: { publishType: 'story', postToGrid: true },
    })
  })

  it('takes the Pinterest board as boardId, which MCP takes on its own', () => {
    expect(api('pinterest', { boardId: ' b1 ', pinTitle: 'Pin' })).toEqual({ patch: { pinTitle: 'Pin' }, boardId: 'b1' })
    expect(normalizeMcpPlatformOptions('pinterest', { boardId: 'b1' })).toEqual({
      error:
        "Unknown pinterest setting 'boardId'. Valid settings: link, newBoardName, pinTitle. The board is not a setting: pass its id as pinterest_board_id.",
    })
  })

  it.each(['board_id', 'board', 'pinterest_board_id'])('tells the AI that %s in platform_options goes in pinterest_board_id', (key) => {
    const result = normalizeMcpPlatformOptions('pinterest', { [key]: 'b1' })
    expect(result).toEqual({ error: expect.stringContaining('pass its id as pinterest_board_id') })
    expect((result as { error: string }).error.startsWith(`Unknown pinterest setting '${key}'.`)).toBe(true)
  })

  it('names no board for an unrelated Pinterest setting', () => {
    expect(normalizeMcpPlatformOptions('pinterest', { colour: 'red' })).toEqual({
      error: "Unknown pinterest setting 'colour'. Valid settings: link, newBoardName, pinTitle.",
    })
  })

  it('refuses with a code and every problem, each with its field', () => {
    expect(api('youtube', { resolution: '4k', privacyStatus: 'friends' })).toEqual({
      error: 'invalid_option',
      message:
        'unknown option. youtube accepts: captions, categoryId, containsSyntheticMedia, defaultAudioLanguage, firstComment, madeForKids, playlist, privacyStatus, tags, thumbnailUrl, title; ' +
        'privacyStatus must be one of: public, unlisted, private.',
      problems: [
        { field: 'resolution', message: 'unknown option. youtube accepts: captions, categoryId, containsSyntheticMedia, defaultAudioLanguage, firstComment, madeForKids, playlist, privacyStatus, tags, thumbnailUrl, title' },
        { field: 'privacyStatus', message: 'privacyStatus must be one of: public, unlisted, private.' },
      ],
    })
    expect(api('linkedin', { visibility: 'PUBLIC' })).toMatchObject({
      error: 'invalid_option',
      problems: [{ field: 'visibility', message: 'unknown option. linkedin accepts: firstComment' }],
    })
    expect(api('pinterest', { newBoardName: 'Ideas' })).toMatchObject({ error: 'invalid_option' })
  })

  it('refuses TikTok settings with the code MCP gives, worded for the API', () => {
    const refusal = api('tiktok', { privacyLevel: 'PUBLIC_TO_EVERYONE' })
    expect(refusal).toMatchObject({ error: 'tiktok_settings_need_the_creator' })
    expect(String((refusal as { message: string }).message)).toContain('tiktokSettings')
    expect(String((refusal as { message: string }).message)).not.toContain('platform_options')
  })
})

describe('describePlatformOptions', () => {
  it('shows the fields and this account’s own values', () => {
    const block = describePlatformOptions({
      platform: 'youtube',
      accountId: 'acc-yt',
      platformMetadata: { 'acc-yt': { privacyStatus: 'private' }, other: { title: 'not mine' } },
    })
    expect(block?.values).toEqual({ privacyStatus: 'private' })
    expect(block?.fields.map((f) => f.key)).toEqual(['privacyStatus', 'title', 'categoryId', 'defaultAudioLanguage', 'madeForKids', 'containsSyntheticMedia', 'thumbnailUrl', 'tags', 'playlist', 'captions', 'firstComment'])
  })

  it('TikTok has a block with no fields; LinkedIn only the first comment; X only its thread; Discord none', () => {
    expect(describePlatformOptions({ platform: 'tiktok', accountId: 'a' })).toEqual({
      platform: 'tiktok',
      fields: [],
      values: {},
    })
    expect(describePlatformOptions({ platform: 'linkedin', accountId: 'a' })?.fields.map((f) => f.key)).toEqual(['firstComment'])
    expect(describePlatformOptions({ platform: 'x', accountId: 'a' })?.fields.map((f) => f.key)).toEqual(['threadParts'])
    expect(describePlatformOptions({ platform: 'discord', accountId: 'a' })).toBeNull()
  })

  it('offers the composer’s YouTube categories', () => {
    const field = describePlatformOptions({ platform: 'youtube' })!.fields.find((f) => f.key === 'categoryId')!
    expect(field.options!.map((o) => o.value)).toEqual(YOUTUBE_CATEGORIES.map((c) => c.id))
  })

  it('reads the table the agent reads (the generated copy is current)', () => {
    const mirror = JSON.parse(readFileSync(join(process.cwd(), 'agent-service/app/mcp/platform_rules.json'), 'utf8'))
    const canonical = JSON.parse(
      readFileSync(join(process.cwd(), 'src/lib/platforms/common/platform-rules.json'), 'utf8')
    )
    expect(mirror.postSettings).toEqual(canonical.postSettings)
  })
})

describe('resolveUserTags', () => {
  it('normalizes Instagram tags and refuses a bad username', async () => {
    await expect(
      resolveUserTags({
        account: LINKEDIN,
        platform: 'instagram',
        text: 'hi',
        userTags: [{ username: ' @@Some.User ', type: 'photo_tag', x: 1.5, y: -2, mediaIndex: 2 }, 'not a tag'],
      })
    ).resolves.toEqual({
      userTags: [{ username: 'some.user', platform: 'instagram', type: 'photo_tag', x: 1, y: 0, mediaIndex: 2 }],
    })
    await expect(
      resolveUserTags({ account: LINKEDIN, platform: 'instagram', text: 'hi', userTags: [{ username: 'no way!', type: 'photo_tag' }] })
    ).resolves.toEqual({
      error: 'invalid_instagram_tag',
      message: "'no way!' is not an Instagram username (letters, numbers, . and _, up to 30).",
    })
  })

  it('stores an untyped tag on an Instagram account as a people tag, or refuses it', async () => {
    await expect(
      resolveUserTags({
        account: LINKEDIN,
        platform: 'instagram',
        text: 'hi',
        userTags: [{ username: '@Ana', platform: 'instagram' }, { username: 'bo' }, { username: 'carl', type: 'mention' }],
      })
    ).resolves.toEqual({
      userTags: [
        { username: 'ana', platform: 'instagram', type: 'photo_tag' },
        { username: 'bo', platform: 'instagram', type: 'photo_tag' },
        { username: 'carl', type: 'mention' },
      ],
    })
    await expect(
      resolveUserTags({ account: LINKEDIN, platform: 'instagram', text: 'hi', userTags: [{ username: 'Ana Smith', platform: 'instagram' }] })
    ).resolves.toMatchObject({ error: 'invalid_instagram_tag' })
    // On another platform an untyped tag stays as given.
    await expect(
      resolveUserTags({ account: LINKEDIN, platform: 'x', text: 'hi', userTags: [{ username: 'bo' }] })
    ).resolves.toEqual({ userTags: [{ username: 'bo' }] })
  })

  it('turns a LinkedIn Page URL into its URN and exact name', async () => {
    findCompany.mockResolvedValueOnce({
      ok: true,
      company: { urn: 'urn:li:organization:1', name: 'Acme Inc.', vanityName: 'acme' },
    })
    await expect(
      resolveUserTags({
        account: LINKEDIN,
        platform: 'linkedin',
        text: 'Thanks @Acme Inc. for the help',
        userTags: [{ company: 'https://www.linkedin.com/company/acme' }],
      })
    ).resolves.toEqual({
      userTags: [{ username: 'Acme Inc.', handle: 'acme', platformId: 'urn:li:organization:1', platform: 'linkedin', type: 'mention' }],
    })
    expect(findCompany.mock.calls[0][1]).toBe('https://www.linkedin.com/company/acme')
  })

  it('keeps the model’s own spelling as the handle when that is what the text says', async () => {
    findCompany.mockResolvedValueOnce({ ok: true, company: { urn: 'urn:li:organization:1', name: 'Acme Inc.', vanityName: 'acme-inc' } })
    const out = await resolveUserTags({
      account: LINKEDIN,
      platform: 'linkedin',
      text: 'Thanks @Acme!',
      userTags: [{ company: 'acme-inc', username: 'Acme' }],
    })
    expect(out).toMatchObject({ userTags: [{ handle: 'Acme', username: 'Acme Inc.' }] })
  })

  it('refuses a company the text never mentions, or on another platform', async () => {
    findCompany.mockResolvedValueOnce({ ok: true, company: { urn: 'urn:li:organization:1', name: 'Acme Inc.' } })
    await expect(
      resolveUserTags({ account: LINKEDIN, platform: 'linkedin', text: 'no tag here', userTags: [{ company: 'acme' }] })
    ).resolves.toMatchObject({ error: 'linkedin_company_not_in_text' })
    await expect(
      resolveUserTags({ account: LINKEDIN, platform: 'x', text: '@acme', userTags: [{ platformId: 'urn:li:organization:9' }] })
    ).resolves.toMatchObject({ error: 'linkedin_company_wrong_platform' })
  })

  it('relays LinkedIn’s refusal with the ref, and files an $exception only for a throw', async () => {
    findCompany.mockResolvedValueOnce({ ok: false, status: 404, error: 'linkedin_company_not_found', message: 'No such Page.' })
    await expect(
      resolveUserTags({ account: LINKEDIN, platform: 'linkedin', text: '@x', userTags: [{ company: 'nope' }] })
    ).resolves.toEqual({ error: 'linkedin_company_not_found', message: 'nope: No such Page.' })
    expect(reportServerError).not.toHaveBeenCalled()

    findCompany.mockRejectedValueOnce(new Error('boom'))
    await expect(
      resolveUserTags({ account: LINKEDIN, platform: 'linkedin', text: '@x', userTags: [{ company: 'nope' }] })
    ).resolves.toEqual({
      error: 'linkedin_company_lookup_failed',
      message: 'The LinkedIn Page could not be looked up right now.',
    })
    expect(reportServerError).toHaveBeenCalledTimes(1)
  })

  it('passes other tags through, and no tags as given', async () => {
    const person = { username: 'Jane', platformId: 'urn:li:person:1', platform: 'linkedin', type: 'mention' }
    await expect(resolveUserTags({ account: LINKEDIN, platform: 'linkedin', text: '', userTags: [person] })).resolves.toEqual({
      userTags: [person],
    })
    await expect(resolveUserTags({ account: LINKEDIN, platform: 'linkedin', text: '', userTags: undefined })).resolves.toEqual({
      userTags: null,
    })
    expect(findCompany).not.toHaveBeenCalled()
  })
})

describe('Pinterest boards', () => {
  it('looks the boards up once per account per request', async () => {
    const ctx = createDraftContext('ws-1')
    await validateBoardChoice(ctx, PINTEREST, 'b1')
    await validateBoardChoice(ctx, PINTEREST, 'b2')
    await draftBoardNotice(ctx, PINTEREST, null)
    expect(listBoards).toHaveBeenCalledTimes(1)
    await validateBoardChoice(createDraftContext('ws-1'), PINTEREST, 'b1')
    expect(listBoards).toHaveBeenCalledTimes(2)
  })

  it('refuses an unknown board with the real list, and accepts any when Pinterest cannot be asked', async () => {
    await expect(validateBoardChoice(createDraftContext('ws-1'), PINTEREST, 'b9')).resolves.toEqual({
      error: 'unknown_pinterest_board',
      message: "'b9' is not a board on this Pinterest account. Use one of the ids in `boards`.",
      boards: [
        { id: 'b1', name: 'Recipes' },
        { id: 'b2', name: 'Travel' },
      ],
    })
    listBoards.mockRejectedValueOnce(new PinterestBoardsLookupError(500, 'down'))
    await expect(validateBoardChoice(createDraftContext('ws-1'), PINTEREST, 'b9')).resolves.toBeNull()
  })

  it('asks for a board only when none was chosen', async () => {
    const ctx = createDraftContext('ws-1')
    await expect(draftBoardNotice(ctx, PINTEREST, 'b1')).resolves.toBeNull()
    await expect(draftBoardNotice(ctx, PINTEREST, null)).resolves.toMatchObject({
      boardChosen: false,
      boards: [{ id: 'b1' }, { id: 'b2' }],
    })

    listBoards.mockResolvedValueOnce([])
    await expect(draftBoardNotice(createDraftContext('ws-1'), PINTEREST, null)).resolves.toMatchObject({
      boards: [],
      cannotPublish: true,
    })

    listBoards.mockRejectedValueOnce(new PinterestBoardsLookupError(401, '{}'))
    await expect(draftBoardNotice(createDraftContext('ws-1'), PINTEREST, null)).resolves.toMatchObject({
      boards: null,
      reconnect: true,
    })
  })
})

describe('applyPostDefaults', () => {
  const ctx = () => createDraftContext('ws-1')

  it('fills only the gaps from the account’s last post', async () => {
    const account = { id: 'acc-yt', platform: 'youtube', postDefaults: { privacyStatus: 'unlisted', categoryId: '28', madeForKids: false } }
    await expect(applyPostDefaults(ctx(), account, { privacyStatus: 'public' })).resolves.toEqual({
      categoryId: '28',
      madeForKids: false,
    })
  })

  it('keeps a remembered board that still exists and drops a deleted one', async () => {
    await expect(applyPostDefaults(ctx(), { ...PINTEREST, postDefaults: { boardId: 'b1' } }, null)).resolves.toEqual({ boardId: 'b1' })
    await expect(applyPostDefaults(ctx(), { ...PINTEREST, postDefaults: { boardId: 'gone' } }, null)).resolves.toEqual({})
  })

  it('never prefills TikTok', async () => {
    await expect(
      applyPostDefaults(ctx(), { id: 'acc-tt', platform: 'tiktok', postDefaults: { privacyLevel: 'PUBLIC_TO_EVERYONE' } }, null)
    ).resolves.toEqual({})
  })
})

describe('assertLibraryMedia', () => {
  const STORAGE = 'https://firebasestorage.googleapis.com/v0/b/b/o/workspaces%2Fws-1%2Fa.jpg?alt=media'

  it('lets the workspace’s own files through and refuses the rest', async () => {
    await expect(assertLibraryMedia('ws-1', [STORAGE, 'https://cdn.example/in-library'])).resolves.toBeNull()
    await expect(assertLibraryMedia('ws-1', [STORAGE, 'https://elsewhere.example/a.jpg'])).resolves.toEqual({
      error: 'media_not_in_library',
      message:
        "media_urls takes files already in this workspace's media library. Any other link, " +
        "another workspace's library file included, goes in with " +
        'add_media(url=...) first; list_media lists what is there.',
      notInLibrary: ['https://elsewhere.example/a.jpg'],
    })
    await expect(assertLibraryMedia('ws-1', [])).resolves.toBeNull()
  })

  // #3601: create_post saved a well-formed link to a file that was not
  // stored, and publish then said the file was no longer in the library.
  it('refuses a workspace storage link whose file is not stored, and names it', async () => {
    const GONE = 'https://firebasestorage.googleapis.com/v0/b/b/o/workspaces%2Fws-1%2Fmissing.jpg?alt=media'
    const refusal = await assertLibraryMedia('ws-1', [STORAGE, GONE])
    expect(refusal).toEqual({
      error: 'media_not_in_library',
      message:
        `No file is stored at ${GONE}: it was deleted, or the link is mistyped. Nothing was saved. ` +
        'Use a URL that list_media returns, or upload the file again with add_media.',
      notInLibrary: [GONE],
    })
    expect(mockStorageExists).toHaveBeenCalledWith('workspaces/ws-1/missing.jpg')
  })

  it('says both when an outside link and a missing stored file are refused together', async () => {
    const GONE = 'https://firebasestorage.googleapis.com/v0/b/b/o/workspaces%2Fws-1%2Fmissing.jpg?alt=media'
    const refusal = await assertLibraryMedia('ws-1', ['https://elsewhere.example/a.jpg', GONE])
    expect(refusal?.notInLibrary).toEqual(['https://elsewhere.example/a.jpg', GONE])
    expect(refusal?.message).toMatch(/^media_urls takes files already .* No file is stored at https:\/\/firebasestorage/)
  })

  it('accepts the link when storage cannot be read', async () => {
    mockStorageExists.mockRejectedValueOnce(new Error('UNAVAILABLE'))
    const GONE = 'https://firebasestorage.googleapis.com/v0/b/b/o/workspaces%2Fws-1%2Fmissing.jpg?alt=media'
    await expect(assertLibraryMedia('ws-1', [GONE])).resolves.toBeNull()
  })
})
