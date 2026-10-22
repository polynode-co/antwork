import { findTaggedMentions } from '@/lib/posts/tagged-mentions'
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
    expect(findTaggedMentions('@Microsoft', [MS])).toEqual([{ start: 0, end: 10, platform: 'linkedin' }])
  })
})
