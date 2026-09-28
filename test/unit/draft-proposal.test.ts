import { draftProposal } from '@/lib/posts/draft-proposal'

const created = new Date('2026-09-25T19:14:35Z')
const now = new Date('2026-09-28T10:00:00Z')

describe('draftProposal', () => {
  it('is none for anything that is not a draft', () => {
    expect(draftProposal({ status: 'scheduled', scheduledFor: new Date('2026-10-01T09:00:00Z'), createdAt: created }, now)).toBe('none')
  })

  it('is none when the date is just the creation stamp', () => {
    expect(draftProposal({ status: 'draft', scheduledFor: new Date(created.getTime() + 500), createdAt: created }, now)).toBe('none')
  })

  it('is proposed for a future time somebody chose', () => {
    expect(draftProposal({ status: 'draft', scheduledFor: new Date('2026-10-01T09:00:00Z'), createdAt: created }, now)).toBe('proposed')
  })

  // The 2026-09-25 case: a LinkedIn draft proposed for 23:00Z, still a draft days later.
  it('is passed when the proposed time is behind us', () => {
    expect(draftProposal({ status: 'draft', scheduledFor: new Date('2026-09-25T23:00:00Z'), createdAt: created }, now)).toBe('passed')
  })

  it('is none without a usable date', () => {
    expect(draftProposal({ status: 'draft', scheduledFor: null, createdAt: created }, now)).toBe('none')
    expect(draftProposal({ status: 'draft', scheduledFor: new Date('nope'), createdAt: created }, now)).toBe('none')
  })
})
