/**
 * TikTok's Direct Post rules for one post's settings (`post-settings.ts`), the
 * module the composer, the publisher, MCP and the API all check with.
 *
 * Creator info comes from `test/fixtures/tiktok-creator-info.json`, TikTok's
 * `creator_info/query` response shape, parsed by the real
 * `fetchTikTokCreatorInfo` so a change to the parser shows here too.
 *
 * https://developers.tiktok.com/doc/content-sharing-guidelines
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import { fetchTikTokCreatorInfo, TikTokCreatorInfoError, type TikTokCreatorInfo } from '@/lib/platforms/tiktok/creator-info'
import {
  isTikTokSendToApp,
  parseTikTokSendToApp,
  parseTikTokSettings,
  tiktokChoices,
  tiktokConfigProblems,
  tiktokConfigToInput,
  TIKTOK_DECLARATION,
  TIKTOK_LEGAL_LINKS,
} from '@/lib/platforms/tiktok/post-settings'
import type { SocialAccount } from '@/types/database'

const RESPONSES = JSON.parse(readFileSync(join(process.cwd(), 'test/fixtures/tiktok-creator-info.json'), 'utf8')) as Record<
  string,
  unknown
>
const ACCOUNT = { id: 'acc_tt', accountName: 'Antwork', accessToken: 'tok' } as unknown as SocialAccount

async function creator(name: string): Promise<TikTokCreatorInfo> {
  const body = RESPONSES[name]
  const fetchMock = jest.fn(async () => ({ ok: true, status: 200, text: async () => JSON.stringify(body) }))
  ;(global as unknown as { fetch: unknown }).fetch = fetchMock
  return fetchTikTokCreatorInfo(ACCOUNT)
}

// The choices block is plain JSON read back field by field.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = Record<string, any>

/** VALID without one key, as a caller that skipped a question sends it. */
function without(key: string) {
  return Object.fromEntries(Object.entries(VALID).filter(([k]) => k !== key))
}

const VALID = {
  privacyLevel: 'PUBLIC_TO_EVERYONE',
  allowComment: false,
  allowDuet: false,
  allowStitch: false,
  commercialContent: { enabled: false },
  userConsented: true,
}

let pub: TikTokCreatorInfo
let priv: TikTokCreatorInfo
let unaudited: TikTokCreatorInfo

beforeAll(async () => {
  pub = await creator('publicCreator')
  priv = await creator('privateCreator')
  unaudited = await creator('unauditedClient')
})

const codes = (r: ReturnType<typeof parseTikTokSettings>) => (r.ok ? [] : r.problems.map((p) => p.code))

describe('the fixture parses as TikTok answers it', () => {
  it('reads nickname, options, disabled interactions and the duration cap', () => {
    expect(priv).toMatchObject({
      nickname: 'Private One',
      privacyLevelOptions: ['FOLLOWER_OF_CREATOR', 'MUTUAL_FOLLOW_FRIENDS', 'SELF_ONLY'],
      commentDisabled: true,
      duetDisabled: true,
      stitchDisabled: false,
      maxVideoPostDurationSec: 60,
    })
  })

  it('a creator who cannot post now is an error that says to try later', async () => {
    await expect(creator('cannotPostNow')).rejects.toThrow(TikTokCreatorInfoError)
    await expect(creator('cannotPostNow')).rejects.toThrow(/Try again later/)
  })
})

describe('privacy level: the user chooses, no default, only what TikTok offers', () => {
  it('accepts an offered level and stores the publisher config', () => {
    expect(parseTikTokSettings(VALID, pub)).toEqual({
      ok: true,
      config: {
        privacyLevel: 'PUBLIC_TO_EVERYONE',
        allowComments: false,
        allowDuet: false,
        allowStitch: false,
        brandedContent: false,
        brandOrganic: false,
        aiGenerated: false,
      },
    })
  })

  it('refuses a missing level rather than picking one', () => {
    expect(codes(parseTikTokSettings(without('privacyLevel'), pub))).toEqual(['privacy_required'])
  })

  it('refuses a level this creator is not offered', () => {
    expect(codes(parseTikTokSettings(VALID, priv))).toContain('privacy_not_offered')
    expect(codes(parseTikTokSettings(VALID, unaudited))).toContain('privacy_not_offered')
    expect(parseTikTokSettings({ ...VALID, privacyLevel: 'SELF_ONLY' }, unaudited).ok).toBe(true)
  })

  it('refuses branded content posted as Only me', () => {
    const r = parseTikTokSettings(
      { ...VALID, privacyLevel: 'SELF_ONLY', commercialContent: { enabled: true, brandedContent: true } },
      pub,
    )
    expect(codes(r)).toEqual(['branded_not_private'])
  })

  it('the choices offer exactly the creator\'s options, with a null default', () => {
    const c = tiktokChoices(priv, { preview: { text: 'hi', mediaUrls: ['v.mp4'] }, caller: 'mcp' }) as Loose
    expect(c.privacyLevel.default).toBeNull()
    expect(c.privacyLevel.options.map((o: { value: string }) => o.value)).toEqual(priv.privacyLevelOptions)
    expect(c.creator.nickname).toBe('Private One')
  })
})

describe('interactions: off unless the user turns each on', () => {
  it('requires each to be answered, never assumed', () => {
    expect(codes(parseTikTokSettings(without('allowDuet'), pub))).toEqual(['interaction_required'])
  })

  it('stores what the user turned on', () => {
    const r = parseTikTokSettings({ ...VALID, allowComment: true, allowStitch: true }, pub)
    expect(r.ok && r.config).toMatchObject({ allowComments: true, allowDuet: false, allowStitch: true })
  })

  it('cannot turn on one the creator disabled', () => {
    const r = parseTikTokSettings({ ...VALID, privacyLevel: 'SELF_ONLY', allowComment: true, allowDuet: true }, priv)
    expect(codes(r)).toEqual(['interaction_disabled', 'interaction_disabled'])
    expect(parseTikTokSettings({ ...VALID, privacyLevel: 'SELF_ONLY', allowStitch: true }, priv).ok).toBe(true)
  })

  it('the choices list each off by default, with disabled ones marked', () => {
    const c = tiktokChoices(priv, { preview: { text: '', mediaUrls: [] }, caller: 'api' }) as Loose
    expect(c.interactions).toEqual([
      { key: 'allowComment', label: 'Allow comments', default: false, disabledByCreator: true },
      { key: 'allowDuet', label: 'Allow Duet', default: false, disabledByCreator: true },
      { key: 'allowStitch', label: 'Allow Stitch', default: false, disabledByCreator: false },
    ])
  })

  it('a photo post offers only comments', () => {
    const photo = { privacyLevel: 'PUBLIC_TO_EVERYONE', allowComment: true, commercialContent: { enabled: false }, userConsented: true }
    expect(parseTikTokSettings(photo, pub, { mediaKind: 'photo' }).ok).toBe(true)
    expect(codes(parseTikTokSettings({ ...photo, allowDuet: true }, pub, { mediaKind: 'photo' }))).toEqual(['interaction_not_on_photo'])
    const c = tiktokChoices(pub, { mediaKind: 'photo', preview: { text: '', mediaUrls: [] }, caller: 'mcp' }) as Loose
    expect(c.interactions.map((i: { key: string }) => i.key)).toEqual(['allowComment'])
  })
})

describe('commercial content disclosure', () => {
  it('is required as an answer, and off is accepted', () => {
    expect(codes(parseTikTokSettings(without('commercialContent'), pub))).toEqual(['disclosure_required'])
  })

  it('on needs at least one of your brand / branded content', () => {
    expect(codes(parseTikTokSettings({ ...VALID, commercialContent: { enabled: true } }, pub))).toEqual(['disclosure_choice_required'])
    const yours = parseTikTokSettings({ ...VALID, commercialContent: { enabled: true, yourBrand: true } }, pub)
    expect(yours.ok && yours.config).toMatchObject({ brandOrganic: true, brandedContent: false })
    const paid = parseTikTokSettings({ ...VALID, commercialContent: { enabled: true, brandedContent: true } }, pub)
    expect(paid.ok && paid.config).toMatchObject({ brandOrganic: false, brandedContent: true })
  })

  it('off with a disclosure ticked is contradictory and refused', () => {
    expect(codes(parseTikTokSettings({ ...VALID, commercialContent: { enabled: false, yourBrand: true } }, pub))).toEqual(['invalid_shape'])
  })

  it('names the labels TikTok shows, as the composer words them', () => {
    const c = tiktokChoices(pub, { preview: { text: '', mediaUrls: [] }, caller: 'mcp' }) as Loose
    expect(c.commercialContent.default).toEqual({ enabled: false })
    expect(c.commercialContent.options).toEqual([
      expect.objectContaining({ key: 'yourBrand', label: 'Promoting your own brand', tiktokLabel: 'Promotional content' }),
      expect.objectContaining({ key: 'brandedContent', label: 'Paid partnership', tiktokLabel: 'Paid partnership' }),
    ])
    const en = JSON.parse(readFileSync(join(process.cwd(), 'src/messages/en.json'), 'utf8'))
    expect(en.compose.actions.tiktokBrandOrganic).toBe('Promoting your own brand')
    expect(en.compose.actions.tiktokBrandedContent).toBe('Paid partnership')
  })
})

describe('declaration and consent', () => {
  it('refuses without userConsented: true', () => {
    expect(codes(parseTikTokSettings({ ...VALID, userConsented: false }, pub))).toEqual(['consent_required'])
    expect(codes(parseTikTokSettings(without('userConsented'), pub))).toEqual(['consent_required'])
  })

  it('carries the declaration in the composer\'s words, with TikTok\'s links', () => {
    const en = JSON.parse(readFileSync(join(process.cwd(), 'src/messages/en.json'), 'utf8'))
    expect(TIKTOK_DECLARATION.standard).toBe(en.compose.actions.tiktokConsent)
    expect(TIKTOK_DECLARATION.branded).toBe(en.compose.actions.tiktokConsentBranded)
    const c = tiktokChoices(pub, { preview: { text: '', mediaUrls: [] }, caller: 'mcp' }) as Loose
    expect(c.declaration).toEqual({
      text: TIKTOK_DECLARATION.standard,
      textWithBrandedContent: TIKTOK_DECLARATION.branded,
      links: {
        musicUsageConfirmation: 'https://www.tiktok.com/legal/page/global/music-usage-confirmation/en',
        brandedContentPolicy: 'https://www.tiktok.com/legal/page/global/bc-policy/en',
      },
      requiresConsent: true,
    })
    expect(TIKTOK_LEGAL_LINKS.musicUsageConfirmation).toMatch(/^https:\/\/www\.tiktok\.com\/legal\//)
  })
})

describe('duration, preview, shape', () => {
  it('refuses a video over the creator\'s cap', () => {
    expect(codes(parseTikTokSettings({ ...VALID, privacyLevel: 'SELF_ONLY' }, priv, { videoDurationSec: 61 }))).toEqual(['video_too_long'])
    expect(parseTikTokSettings({ ...VALID, privacyLevel: 'SELF_ONLY' }, priv, { videoDurationSec: 60 }).ok).toBe(true)
    const c = tiktokChoices(priv, { videoDurationSec: 30, preview: { text: '', mediaUrls: [] }, caller: 'mcp' }) as Loose
    expect(c).toMatchObject({ maxVideoPostDurationSec: 60, videoDurationSec: 30 })
  })

  it('previews the text and the media link', () => {
    const c = tiktokChoices(pub, { preview: { text: 'New clip', mediaUrls: ['https://x/v.mp4'] }, caller: 'mcp' }) as Loose
    expect(c.preview).toEqual({ text: 'New clip', mediaUrls: ['https://x/v.mp4'] })
  })

  it('tells the model to ask, never to choose, in the parameter its surface takes', () => {
    const mcp = tiktokChoices(pub, { preview: { text: '', mediaUrls: [] }, caller: 'mcp' }) as Loose
    const api = tiktokChoices(pub, { preview: { text: '', mediaUrls: [] }, caller: 'api' }) as Loose
    expect(mcp.nextStep).toContain('tiktok_settings=')
    expect(api.nextStep).toContain('tiktokSettings=')
    expect(mcp.nextStep).toMatch(/Never pick for them/)
  })

  it('refuses unknown keys and a non-object', () => {
    expect(codes(parseTikTokSettings({ ...VALID, defaultForever: true }, pub))).toEqual(['invalid_shape'])
    expect(codes(parseTikTokSettings('public', pub))).toEqual(['invalid_shape'])
  })

  it('an unknown key names the accepted keys once, so TikTok\'s own API names can be corrected (#3581)', () => {
    const r = parseTikTokSettings(
      { privacy_level: 'PUBLIC_TO_EVERYONE', disable_comment: true, disable_duet: true, disable_stitch: true, userConsented: true },
      pub
    )
    const unknown = r.ok ? [] : r.problems.filter((p) => p.message.startsWith('is not a TikTok setting'))
    expect(unknown.map((p) => p.field)).toEqual(['privacy_level', 'disable_comment', 'disable_duet', 'disable_stitch'])
    for (const key of ['privacyLevel', 'allowComment', 'allowDuet', 'allowStitch', 'commercialContent', 'aiGenerated', 'userConsented', 'sendToApp']) {
      expect(unknown[0].message).toContain(`\`${key}\``)
    }
    expect(unknown.slice(1).every((p) => p.message === 'is not a TikTok setting')).toBe(true)

    const toApp = parseTikTokSendToApp({ sendToApp: true, privacy_level: 'SELF_ONLY' })
    expect(toApp && !toApp.ok && toApp.problems[0].message).toContain('`privacyLevel`')
  })
})

describe('tiktokConfigProblems: the stored config, as the composer and publisher check it', () => {
  it('no audience, branded private, too long, in that order', () => {
    expect(tiktokConfigProblems({}, null).map((p) => p.code)).toEqual(['privacy_required'])
    expect(
      tiktokConfigProblems({ privacyLevel: 'SELF_ONLY', brandedContent: true }, { maxVideoPostDurationSec: 10 }, { videoDurationSec: 20 }).map(
        (p) => p.code,
      ),
    ).toEqual(['branded_not_private', 'video_too_long'])
  })

  it('checks the audience against live options only when they are known', () => {
    expect(tiktokConfigProblems({ privacyLevel: 'PUBLIC_TO_EVERYONE' }, null)).toEqual([])
    expect(tiktokConfigProblems({ privacyLevel: 'PUBLIC_TO_EVERYONE' }, priv).map((p) => p.code)).toEqual(['privacy_not_offered'])
  })
})

describe('send to the TikTok app (#3573): the creator finishes the post there', () => {
  it('takes {sendToApp: true} alone and asks no Direct Post choice', () => {
    expect(parseTikTokSettings({ sendToApp: true }, pub)).toEqual({ ok: true, config: { sendToApp: true } })
    expect(parseTikTokSettings({ sendToApp: true, userConsented: true }, unaudited)).toEqual({ ok: true, config: { sendToApp: true } })
    expect(parseTikTokSendToApp({ sendToApp: true })).toEqual({ ok: true, config: { sendToApp: true } })
  })

  it('refuses a Direct Post choice sent with it, since TikTok asks those in the app', () => {
    const r = parseTikTokSettings({ sendToApp: true, privacyLevel: 'PUBLIC_TO_EVERYONE', nope: 1 }, pub)
    expect(r.ok).toBe(false)
    const problems = r.ok ? [] : r.problems
    expect(problems.map((p) => p.field).sort()).toEqual(['nope', 'privacyLevel'])
    expect(problems.find((p) => p.field === 'privacyLevel')?.message).toContain('chosen in the TikTok app')
  })

  it('sendToApp: false is the Direct Post answers as before', () => {
    expect(parseTikTokSettings({ ...VALID, sendToApp: false }, pub).ok).toBe(true)
    expect(parseTikTokSendToApp({ ...VALID, sendToApp: false })).toBeNull()
    expect(codes(parseTikTokSettings({ ...VALID, sendToApp: 'yes' }, pub))).toContain('invalid_shape')
  })

  it('a stored sendToApp config has no problems: no audience, no length cap', () => {
    expect(tiktokConfigProblems({ sendToApp: true }, priv, { videoDurationSec: 9999 })).toEqual([])
    expect(isTikTokSendToApp({ sendToApp: true })).toBe(true)
    expect(isTikTokSendToApp({ privacyLevel: 'SELF_ONLY' })).toBe(false)
  })

  it('the choices offer it, off by default, and the next step names it', () => {
    const choices = tiktokChoices(pub, { preview: { text: 'hi', mediaUrls: [] }, caller: 'mcp' }) as Loose
    expect(choices.sendToApp).toMatchObject({ default: false, settings: { sendToApp: true }, pendingLimit: 5 })
    expect(choices.sendToApp.description).toContain('takes the caption with photos, not with a video')
    expect(choices.nextStep).toContain('tiktok_settings={"sendToApp": true}')
    const api = tiktokChoices(pub, { preview: { text: 'hi', mediaUrls: [] }, caller: 'api' }) as Loose
    expect(api.nextStep).toContain('tiktokSettings={"sendToApp": true}')
  })

  it('the stored config reads back in the chat/API shape', () => {
    expect(tiktokConfigToInput({ sendToApp: true, privacyLevel: 'SELF_ONLY' })).toEqual({ sendToApp: true })
  })
})
