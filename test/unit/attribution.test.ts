import {
  parseTouch,
  deriveChannel,
  isExternalTouch,
  encodeAttrParam,
  restoreAttributionFromParam,
  ATTRIBUTION_STORAGE_KEY,
  type AttributionTouch,
} from '@/lib/attribution'

const NOW = '2026-07-28T10:00:00.000Z'
const SELF = 'antwork.io'

const touch = (input: Parameters<typeof parseTouch>[0] = {}) =>
  parseTouch({ selfHost: SELF, now: NOW, pathname: '/', ...input })

describe('parseTouch — channel bucketing', () => {
  it('treats a bare visit with no referrer as direct', () => {
    const t = touch()
    expect(t.channel).toBe('direct')
    expect(t.source).toBeNull()
    expect(t.referrerHost).toBeNull()
  })

  it('buckets a Google referrer as organic_search', () => {
    const t = touch({ referrer: 'https://www.google.com/search?q=social+scheduler' })
    expect(t.channel).toBe('organic_search')
    expect(t.referrerHost).toBe('google.com')
    expect(t.source).toBe('google.com')
  })

  it('buckets an AI assistant referrer as ai_assistant, not organic_search', () => {
    expect(touch({ referrer: 'https://claude.ai/chat/abc' }).channel).toBe('ai_assistant')
    expect(touch({ referrer: 'https://chatgpt.com/' }).channel).toBe('ai_assistant')
    // gemini.google.com contains 'google.' — must not fall through to search
    expect(touch({ referrer: 'https://gemini.google.com/app' }).channel).toBe('ai_assistant')
  })

  it('buckets a utm-tagged social link as social and keeps the campaign', () => {
    const t = touch({
      search: '?utm_source=reddit&utm_medium=social&utm_campaign=launch',
      pathname: '/tools/character-counter',
    })
    expect(t.channel).toBe('social')
    expect(t.source).toBe('reddit')
    expect(t.medium).toBe('social')
    expect(t.campaign).toBe('launch')
    expect(t.landingPath).toBe('/tools/character-counter')
  })

  it('buckets a gclid link as paid_search and a fbclid link as paid_social', () => {
    expect(touch({ search: '?gclid=abc123' }).channel).toBe('paid_search')
    expect(touch({ search: '?gclid=abc123' }).clickId).toBe('gclid:abc123')
    expect(touch({ search: '?fbclid=xyz789' }).channel).toBe('paid_social')
  })

  it('buckets cpc medium as paid_search, or paid_social with a social source', () => {
    expect(touch({ search: '?utm_medium=cpc&utm_source=bing' }).channel).toBe('paid_search')
    expect(touch({ search: '?utm_medium=cpc&utm_source=linkedin' }).channel).toBe('paid_social')
  })

  it('buckets email medium as email', () => {
    expect(touch({ search: '?utm_medium=email&utm_source=resend' }).channel).toBe('email')
  })

  it('buckets an unrecognised external referrer as referral', () => {
    const t = touch({ referrer: 'https://someblog.example.com/post' })
    expect(t.channel).toBe('referral')
    expect(t.referrerHost).toBe('someblog.example.com')
  })

  it('ignores an internal referrer — same-site navigation is direct', () => {
    const t = touch({ referrer: 'https://www.antwork.io/pricing' })
    expect(t.channel).toBe('direct')
    expect(t.referrer).toBeNull()
    expect(t.referrerHost).toBeNull()
  })

  it('never stores the query string in landingPath', () => {
    const t = touch({ search: '?utm_source=x&email=someone%40example.com', pathname: '/pricing' })
    expect(t.landingPath).toBe('/pricing')
    expect(JSON.stringify(t)).not.toContain('someone@example.com')
  })

  it('is deterministic given an injected timestamp', () => {
    expect(touch().at).toBe(NOW)
  })
})

describe('deriveChannel', () => {
  const base: Omit<AttributionTouch, 'channel'> = {
    source: null, medium: null, campaign: null, content: null, term: null,
    clickId: null, referrer: null, referrerHost: null, landingPath: '/', at: NOW,
  }

  it('lets an explicit utm_medium win over referrer sniffing', () => {
    expect(deriveChannel({ ...base, medium: 'social', referrerHost: 'google.com' })).toBe('social')
  })

  it('falls back to referral for a tagged link with no referrer', () => {
    expect(deriveChannel({ ...base, source: 'podcast' })).toBe('referral')
  })
})

describe('isExternalTouch', () => {
  it('is true for tagged or off-site arrivals and false for internal navigation', () => {
    expect(isExternalTouch(touch({ search: '?utm_source=reddit' }))).toBe(true)
    expect(isExternalTouch(touch({ search: '?gclid=abc' }))).toBe(true)
    expect(isExternalTouch(touch({ referrer: 'https://news.ycombinator.com/' }))).toBe(true)
    expect(isExternalTouch(touch({ referrer: 'https://antwork.io/pricing' }))).toBe(false)
    expect(isExternalTouch(touch())).toBe(false)
  })
})

describe('magic-link attr param round trip', () => {
  const store = new Map<string, string>()

  beforeAll(() => {
    // The lib is browser-only by design; stub the minimum it reads. The repo's
    // jest env is node, so there's no window/localStorage otherwise.
    ;(globalThis as unknown as { window: unknown }).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
      },
    }
  })

  afterAll(() => {
    delete (globalThis as unknown as { window?: unknown }).window
  })

  beforeEach(() => store.clear())

  it('encodes stored first-touch and restores it into an empty browser', () => {
    const first = touch({
      search: '?utm_source=reddit&utm_medium=social&utm_campaign=launch',
      pathname: '/tools/character-counter',
    })
    store.set(ATTRIBUTION_STORAGE_KEY, JSON.stringify({ first, last: first }))

    const param = encodeAttrParam()
    expect(param).toBeDefined()
    expect(param).not.toContain('=')

    store.clear()
    restoreAttributionFromParam(param)

    const restored = JSON.parse(store.get(ATTRIBUTION_STORAGE_KEY) as string)
    expect(restored.first.channel).toBe('social')
    expect(restored.first.source).toBe('reddit')
    expect(restored.first.campaign).toBe('launch')
    expect(restored.first.landingPath).toBe('/tools/character-counter')
  })

  it('does not overwrite attribution this browser already has', () => {
    const local = touch({ search: '?utm_source=local' })
    store.set(ATTRIBUTION_STORAGE_KEY, JSON.stringify({ first: local, last: local }))

    const other = touch({ search: '?utm_source=reddit&utm_medium=social' })
    store.set('tmp', JSON.stringify({ first: other, last: other }))

    restoreAttributionFromParam(
      Buffer.from(JSON.stringify({ c: 'social', s: 'reddit' }), 'utf8').toString('base64url'),
    )

    const kept = JSON.parse(store.get(ATTRIBUTION_STORAGE_KEY) as string)
    expect(kept.first.source).toBe('local')
  })

  it('ignores a malformed param instead of throwing', () => {
    expect(() => restoreAttributionFromParam('not-base64-!!!')).not.toThrow()
    expect(store.get(ATTRIBUTION_STORAGE_KEY)).toBeUndefined()
  })
})
