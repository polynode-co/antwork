/**
 * What the compose page writes, and what it reads back.
 *
 * Four ways a draft lost what the user set, all on the web composer:
 *  - reopening a post never read its `platformMetadata` back, so TikTok
 *    privacy, YouTube titles, Pinterest boards and X communities reset;
 *  - LinkedIn mention tags were held by the canvas and never sent anywhere;
 *  - the silent auto-saves built their own payload without `platformMetadata`,
 *    and for a campaign wrote the first account onto the clicked document;
 *  - the textarea capped X at 280 plain characters, though X counts a link as 23.
 *
 * The payload is pure (`draft-payload.ts`), so it is pinned here directly; the
 * wiring in the page is pinned by source text, because reaching it in a render
 * test needs the whole compose tree and a Firestore draft.
 */

import { readFileSync } from 'fs'
import { join } from 'path'
import {
  buildTargetDraftPayload,
  campaignPlatformMetadata,
} from '@/components/workspace/compose/draft-payload'
import { mergeUserTags, userTagsForPlatform } from '@/lib/posts/user-tags'
import { plainTextHardCap } from '@/lib/platforms/common/text-validations'
import type { ScheduledPost, UserTag } from '@/types/database'

const ACCOUNTS = [
  { id: 'acc-li', platform: 'linkedin' as const },
  { id: 'acc-x', platform: 'x' as const },
  { id: 'acc-tt', platform: 'tiktok' as const },
]

const LI_TAG: UserTag = { username: 'Acme', platform: 'linkedin', platformId: 'urn:li:organization:1', type: 'mention' }
const ANY_TAG: UserTag = { username: 'everyone' }
const WHEN = new Date('2026-10-02T09:00:00Z')

describe('buildTargetDraftPayload', () => {
  const base = {
    text: 'shared body',
    mediaUrls: ['https://cdn/a.png'],
    scheduledFor: WHEN,
    socialAccounts: ACCOUNTS,
  }

  it("writes only the target's own options, keyed by its account", () => {
    const payload = buildTargetDraftPayload({
      ...base,
      accountId: 'acc-tt',
      platformMetadata: { 'acc-tt': { privacyLevel: 'SELF_ONLY' }, 'acc-x': { communityId: 'c1' } },
    })
    expect(payload.platformMetadata).toEqual({ 'acc-tt': { privacyLevel: 'SELF_ONLY' } })
    expect(payload.accountId).toBe('acc-tt')
  })

  it('omits platformMetadata when the target has none, so an update keeps what is stored', () => {
    const payload = buildTargetDraftPayload({ ...base, accountId: 'acc-li', platformMetadata: {} })
    expect(payload).not.toHaveProperty('platformMetadata')
  })

  it("keeps only the target platform's mention tags", () => {
    expect(buildTargetDraftPayload({ ...base, accountId: 'acc-li', userTags: [LI_TAG, ANY_TAG] }).content.userTags)
      .toEqual([LI_TAG, ANY_TAG])
    expect(buildTargetDraftPayload({ ...base, accountId: 'acc-x', userTags: [LI_TAG, ANY_TAG] }).content.userTags)
      .toEqual([ANY_TAG])
    expect(buildTargetDraftPayload({ ...base, accountId: 'acc-x', userTags: [LI_TAG] }).content)
      .not.toHaveProperty('userTags')
  })

  it("uses the account's fork when there is one, else the shared body", () => {
    const forkedTexts = { 'acc-x': 'short for X' }
    expect(buildTargetDraftPayload({ ...base, accountId: 'acc-x', forkedTexts }).content.text).toBe('short for X')
    expect(buildTargetDraftPayload({ ...base, accountId: 'acc-li', forkedTexts }).content.text).toBe('shared body')
  })

  it("writes the account's platform beside it, which every scheduling path reads", () => {
    expect(buildTargetDraftPayload({ ...base, accountId: 'acc-x' }).platform).toBe('x')
    expect(buildTargetDraftPayload({ ...base, accountId: 'acc-unknown' })).not.toHaveProperty('platform')
    expect(buildTargetDraftPayload({ ...base, accountId: undefined })).not.toHaveProperty('platform')
  })

  it('carries media and schedule through unchanged', () => {
    const payload = buildTargetDraftPayload({ ...base, accountId: 'acc-li' })
    expect(payload.content.mediaUrls).toEqual(['https://cdn/a.png'])
    expect(payload.scheduledFor).toBe(WHEN)
  })
})

describe('campaignPlatformMetadata', () => {
  it("gathers each sibling's own entry under its own account, and nothing else", () => {
    const siblings = [
      { accountId: 'acc-tt', platformMetadata: { 'acc-tt': { privacyLevel: 'PUBLIC_TO_EVERYONE' } } },
      // A stray entry for another account must not leak across.
      { accountId: 'acc-x', platformMetadata: { 'acc-x': { communityId: 'c1' }, 'acc-tt': { privacyLevel: 'SELF_ONLY' } } },
      { accountId: 'acc-li' },
    ] as Pick<ScheduledPost, 'accountId' | 'platformMetadata'>[]

    expect(campaignPlatformMetadata(siblings)).toEqual({
      'acc-tt': { privacyLevel: 'PUBLIC_TO_EVERYONE' },
      'acc-x': { communityId: 'c1' },
    })
  })
})

describe('userTagsForPlatform / mergeUserTags', () => {
  it('treats a tag with no platform as applying everywhere', () => {
    expect(userTagsForPlatform([LI_TAG, ANY_TAG], 'threads')).toEqual([ANY_TAG])
    expect(userTagsForPlatform(undefined, 'linkedin')).toEqual([])
  })

  it('rebuilds one list from several targets without duplicates', () => {
    expect(mergeUserTags([[LI_TAG, ANY_TAG], [ANY_TAG], undefined, [LI_TAG]])).toEqual([LI_TAG, ANY_TAG])
  })
})

describe('plainTextHardCap', () => {
  it('does not cap X by plain length (a link costs 23, not its length)', () => {
    expect(plainTextHardCap(['x'], 3000)).toBeUndefined()
  })

  it("takes the strictest plain-counting platform's limit when X is mixed in", () => {
    expect(plainTextHardCap(['x', 'threads'], 3000)).toBe(500)
    expect(plainTextHardCap(['x', 'linkedin'], 3000)).toBe(3000)
  })

  it('falls back when nothing is targeted', () => {
    expect(plainTextHardCap([], 3000)).toBe(3000)
  })
})

describe('compose page wiring', () => {
  const PAGE = readFileSync(
    join(process.cwd(), 'src/app/[locale]/(app)/workspace/[workspaceId]/compose/page.tsx'),
    'utf8',
  )

  it('reads platform options back when it loads a post', () => {
    expect(PAGE).toMatch(/loadPlatformConfigsFromPost\(configSource\)/)
    expect(PAGE).toMatch(/campaignPlatformMetadata\(siblings\)/)
  })

  it('restores per-account options from the local snapshot', () => {
    expect(PAGE).toMatch(/youtubeConfigs:\s*persistedState\?\.youtubeConfigs/)
  })

  it('no longer offers or persists an X community', () => {
    // Community posting was removed from every surface; an old snapshot's
    // `xCommunityConfigs` is simply never read.
    expect(PAGE).not.toMatch(/xCommunityConfigs/)
  })

  it('builds every draft save with the shared payload builder', () => {
    // Each `toWireDraft(` call's argument must be the builder. An inline
    // `{ content: ..., accountId: selectedPlatforms[0] }` is exactly how the
    // auto-saves lost platformMetadata. (handleClonePost copies an existing
    // post wholesale, platformMetadata included, and builds no payload.)
    const calls = PAGE.split('toWireDraft(').slice(1)
    expect(calls.length).toBeGreaterThanOrEqual(2)
    for (const call of calls) {
      expect(call.trimStart().startsWith('buildTargetDraftPayload(')).toBe(true)
    }
  })

  it('writes no post from the browser', () => {
    expect(PAGE).not.toMatch(/DatabaseService\.(saveDraftPost|updateDraftIfPresent|updateScheduledPost)/)
    expect(PAGE).toMatch(/draftSaver\.save\(/)
  })

  it('sends mention tags on publish and schedule', () => {
    expect(PAGE.match(/\.\.\.\(userTags\.length > 0 && \{ userTags \}\)/g)?.length).toBeGreaterThanOrEqual(2)
  })
})
