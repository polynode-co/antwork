import { findTaggedMentions, mentionAt, mentionSpansForView, tagProfileUrl, tagsForPlatforms, withTagUrls } from '@/lib/posts/tagged-mentions'
import type { UserTag } from '@/types/database'

const MS: UserTag = { username: 'Exampleco', handle: 'exampleco', platform: 'linkedin', type: 'mention', platformId: 'urn:li:organization:100001' }

describe('findTaggedMentions', () => {
  it('finds each @mention of a confirmed tag, by name or handle', () => {
    const text = 'Thanks @Exampleco and @exampleco!'
    expect(findTaggedMentions(text, [MS]).map(s => text.slice(s.start, s.end))).toEqual(['@Exampleco', '@exampleco'])
  })

  it('ignores untagged names, longer words, emails and photo tags', () => {
    const photo: UserTag = { username: 'ana', platform: 'instagram', type: 'photo_tag' }
    expect(findTaggedMentions('@Examplecoie mail a@exampleco.com @ana @bob', [MS, photo])).toEqual([])
  })

  it('carries the tag platform for the colour', () => {
    expect(findTaggedMentions('@Exampleco', [MS])).toEqual([{ start: 0, end: 10, platform: 'linkedin', tag: MS }])
  })
})

describe('tagProfileUrl', () => {
  it('opens a LinkedIn Page by vanity name, else by organization id', () => {
    expect(tagProfileUrl(MS)).toBe('https://www.linkedin.com/company/exampleco/')
    expect(tagProfileUrl({ ...MS, handle: undefined })).toBe('https://www.linkedin.com/company/100001/')
  })

  it('opens a LinkedIn person by vanity name, and has no page from a URN alone', () => {
    expect(tagProfileUrl({ username: 'Ana Example', platform: 'linkedin', platformId: 'urn:li:person:abc' })).toBeNull()
    expect(tagProfileUrl({ username: 'Ana Example', handle: 'ana-example', platform: 'linkedin', platformId: 'urn:li:person:abc' }))
      .toBe('https://www.linkedin.com/in/ana-example/')
  })

  it('builds the profile of handle networks', () => {
    expect(tagProfileUrl({ username: 'exsa', platform: 'instagram' })).toBe('https://www.instagram.com/exsa/')
    expect(tagProfileUrl({ username: '@exsa', platform: 'x' })).toBe('https://x.com/exsa')
    expect(tagProfileUrl({ username: 'exsa.bsky.social', platform: 'bluesky' })).toBe('https://bsky.app/profile/exsa.bsky.social')
    expect(tagProfileUrl({ username: 'ana@mastodon.social', platform: 'mastodon' })).toBe('https://mastodon.social/@ana')
    expect(tagProfileUrl({ username: 'ana', platform: 'mastodon' })).toBeNull()
  })
})

describe('mentionAt', () => {
  it('finds the tag the caret is in or touching', () => {
    const spans = findTaggedMentions('Hi @Exampleco today', [MS])
    expect(mentionAt(spans, 5)?.tag).toBe(MS)
    expect(mentionAt(spans, 13)?.tag).toBe(MS)
    expect(mentionAt(spans, 1)).toBeNull()
  })
})

describe('withTagUrls', () => {
  it('adds each tag its page, and leaves tags without one as they are', () => {
    const person: UserTag = { username: 'Ana Example', platform: 'linkedin', platformId: 'urn:li:person:abc' }
    expect(withTagUrls([MS, person])).toEqual([{ ...MS, url: 'https://www.linkedin.com/company/exampleco/' }, person])
  })

  it('covers Telegram, Pinterest and a Facebook Page by vanity name', () => {
    expect(withTagUrls([
      { username: 'exsa', platform: 'telegram' },
      { username: 'exsa', platform: 'pinterest' },
      { username: 'EXSA', handle: 'EXSA', platform: 'facebook' },
      { username: 'EXSA', platform: 'facebook' },
    ]).map(t => t.url)).toEqual(['https://t.me/exsa', 'https://www.pinterest.com/exsa/', 'https://www.facebook.com/EXSA', undefined])
  })

  it('reads a missing list as none, and passes other entries through untouched', () => {
    expect(withTagUrls(undefined)).toEqual([])
    expect(withTagUrls([null, { type: 'user', handle: 'bob' }])).toEqual([null, { type: 'user', handle: 'bob' }])
  })
})

describe('each copy links on its own network', () => {
  const exsaLi: UserTag = { username: 'EXSA - Example Space Agency', handle: 'exsa', platform: 'linkedin', type: 'mention', platformId: 'urn:li:organization:100002' }
  const text = 'We won the @EXSA hackathon, thanks @exsahack.'
  const urls = (platforms: string[]) =>
    mentionSpansForView(text, [exsaLi], platforms).map(s => [text.slice(s.start, s.end), tagProfileUrl(s.tag)])

  it('the X copy links @EXSA to X, not to the LinkedIn company of that name', () => {
    expect(urls(['x'])).toEqual([['@EXSA', 'https://x.com/EXSA'], ['@exsahack', 'https://x.com/exsahack']])
  })

  it('the LinkedIn copy links only its confirmed tag', () => {
    expect(urls(['linkedin'])).toEqual([['@EXSA', 'https://www.linkedin.com/company/exsa/']])
  })

  it('shared copy across networks links only tags that apply to them', () => {
    expect(urls(['linkedin', 'x'])).toEqual([['@EXSA', 'https://www.linkedin.com/company/exsa/']])
    expect(urls(['instagram', 'x'])).toEqual([])
  })

  it('reads Mastodon and Bluesky handles whole, and leaves emails alone', () => {
    const t = 'cc @ana@mastodon.social and @bob.bsky.social, mail me@x.com.'
    expect(mentionSpansForView(t, [], ['mastodon']).map(s => t.slice(s.start, s.end))).toEqual(['@ana@mastodon.social', '@bob.bsky.social'])
  })

  it('a tag for another network is not one of this copy\'s tags', () => {
    expect(tagsForPlatforms([exsaLi, { username: 'exsa', platform: 'x' }, { username: 'any' }], ['x']).map(t => t.username)).toEqual(['exsa', 'any'])
  })
})
