/**
 * The ideas engine's pure rules (`src/lib/ideas/ideas.ts`): what an idea may
 * hold, the title it shows, and the text a draft made from it starts with.
 */
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: jest.fn(), adminDb: {} }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn() }))
jest.mock('@/lib/posts/create-posts', () => ({ createPosts: jest.fn() }))
jest.mock('@/lib/workspace-access', () => ({
  canInWorkspace: jest.fn(),
  isWorkspaceMember: jest.fn(),
  workspaceBillingOwner: jest.fn(),
}))

import { deriveTitle, ideaDraftText, validateIdeaFields } from '@/lib/ideas/ideas'

describe('validateIdeaFields', () => {
  it('takes a title, notes, https links and a source', () => {
    const r = validateIdeaFields(
      { title: ' Oven ', notes: 'Dough at 6am', links: ['https://a.example/x'], source: 'Todoist' },
      false,
    )
    expect(r).toEqual({
      ok: true,
      fields: { title: 'Oven', notes: 'Dough at 6am', links: ['https://a.example/x'], mediaUrls: [], source: 'Todoist' },
    })
  })

  it('refuses an empty idea', () => {
    expect(validateIdeaFields({}, false)).toMatchObject({ ok: false, code: 'invalid_idea' })
  })

  it('refuses a link that is not https', () => {
    expect(validateIdeaFields({ notes: 'x', links: ['http://a.example'] }, false)).toMatchObject({
      ok: false,
      param: 'links',
    })
  })

  it('splits links given as one string and drops repeats', () => {
    const r = validateIdeaFields({ notes: 'x', links: 'https://a.example https://a.example\nhttps://b.example' }, false)
    expect(r.ok && r.fields.links).toEqual(['https://a.example', 'https://b.example'])
  })

  it('refuses over-long notes with the length, the limit and how to split them', () => {
    const r = validateIdeaFields({ notes: 'a'.repeat(12001) }, false)
    expect(r).toMatchObject({ ok: false, code: 'invalid_idea', param: 'notes' })
    const message = r.ok ? '' : r.message
    expect(message).toContain('these are 12001')
    expect(message).toContain('up to 5000 characters')
    expect(message).toContain('Split them into 3 ideas')
    // The same refusal on an edit.
    expect(validateIdeaFields({ notes: 'a'.repeat(5001) }, true)).toMatchObject({ ok: false, param: 'notes' })
    expect(validateIdeaFields({ notes: 'a'.repeat(5000) }, true)).toMatchObject({ ok: true })
  })

  it('on an edit, touches only the fields given', () => {
    expect(validateIdeaFields({ notes: 'new' }, true)).toEqual({ ok: true, fields: { notes: 'new' } })
  })
})

describe('deriveTitle', () => {
  it('keeps its own title', () => expect(deriveTitle('Poll', 'notes')).toBe('Poll'))
  it('else takes the first line of the notes, shortened', () => {
    expect(deriveTitle('', '\n  Pineapple yes or no?\nmore')).toBe('Pineapple yes or no?')
    expect(deriveTitle('', 'a'.repeat(120))).toHaveLength(80)
  })
})

describe('ideaDraftText', () => {
  it('starts from the notes and adds links not already in them', () => {
    expect(
      ideaDraftText({ title: 'T', notes: 'See https://a.example', links: ['https://a.example', 'https://b.example'] }),
    ).toBe('See https://a.example\n\nhttps://b.example')
  })
  it('falls back to the title with no notes', () => {
    expect(ideaDraftText({ title: 'Customer of the month', notes: '', links: [] })).toBe('Customer of the month')
  })
})
