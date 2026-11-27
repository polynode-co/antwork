/**
 * The blog author's photo (#3501): the post template's header showed a
 * hardcoded "IG" circle instead of the photo. Every place that shows the
 * author (header, compare byline, closing author card) goes through
 * AuthorAvatar, which renders the photo when the author has one and the
 * initials only when they do not.
 */
jest.mock('@/i18n/routing', () => ({ Link: ({ children }: { children: React.ReactNode }) => children }))

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { AuthorAvatar, AuthorCard, ArticleByline, BYLINE_AUTHOR, authorPhoto } from '@/components/blog/article-chrome'

describe('AuthorAvatar', () => {
  it('renders the photo of an author who has one, not their initials', () => {
    const html = renderToStaticMarkup(<AuthorAvatar name={BYLINE_AUTHOR} size={36} />)
    expect(html).toMatch(/^<img /)
    expect(html).toContain('iker-avatar.png')
    expect(html).not.toContain('>IG<')
  })

  it('falls back to the initials when the author has no photo', () => {
    const html = renderToStaticMarkup(<AuthorAvatar name="Ada Lovelace" size={36} />)
    expect(html).not.toContain('<img')
    expect(html).toContain('>AL<')
  })

  it('shows the photo in the byline and the author card', () => {
    const byline = renderToStaticMarkup(
      <ArticleByline author={BYLINE_AUTHOR} role="Founder" dates="d" compactDates="d" />
    )
    const card = renderToStaticMarkup(<AuthorCard author={BYLINE_AUTHOR} title="Written by" bio="bio" />)
    for (const html of [byline, card]) expect(html).toContain('iker-avatar.png')
  })
})

describe('authorPhoto', () => {
  it('knows the byline author and nobody else', () => {
    expect(authorPhoto(BYLINE_AUTHOR)).toBe('/iker-avatar.png')
    expect(authorPhoto('Antwork')).toBeUndefined()
    expect(authorPhoto(undefined)).toBeUndefined()
  })
})
