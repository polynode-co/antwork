/**
 * Three composer follow-ups (2026-11-20):
 * - the fixed-width send button is named by its visible label alone;
 * - a post sent in place is not reopened from a lagging `useSearchParams`;
 * - a clone (Duplicate as a draft) opens as a New post, not "Edit post · Draft".
 */
// next-intl ships ESM jest cannot load; this reads the real message file and
// fills simple `{arg}` placeholders.
jest.mock('next-intl', () => {
  const en = jest.requireActual('@/messages/en.json')
  return {
    useTranslations: (ns: string) => (key: string, values: Record<string, unknown> = {}) => {
      const text = `${ns}.${key}`.split('.').reduce((node: any, part) => node?.[part], en) // eslint-disable-line @typescript-eslint/no-explicit-any
      return String(text ?? key).replace(/\{(\w+)\}/g, (m, name) => (name in values ? String(values[name]) : m))
    },
  }
})

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ComposeSendButton } from '@/components/workspace/compose/compose-send-button'
import { loadedStatusOf, postIdInUrl } from '@/lib/compose/loaded-post'

const renderButton = (props: Partial<React.ComponentProps<typeof ComposeSendButton>> = {}) =>
  renderToStaticMarkup(
    <ComposeSendButton
      publishMode="now"
      editPlatforms={['a']}
      platformValidations={{}}
      hasAccounts
      sendBlockedReason={null}
      isReadOnly={false}
      isPosting={false}
      isSavingDraft={false}
      onPostNow={() => {}}
      onSchedule={() => {}}
      {...props}
    />,
  )

describe('ComposeSendButton accessible name', () => {
  it('is the visible label, not the width-reserving sizers', () => {
    const html = renderButton({ editPlatforms: ['a', 'b'], publishMode: 'schedule', scheduledDate: '2999-01-01', scheduledTime: '10:00' })
    const name = html.match(/aria-label="([^"]*)"/)?.[1]
    expect(name).toBe('Schedule 2 posts')
  })

  it('names a single Post now just that', () => {
    expect(renderButton().match(/<button[^>]*aria-label="([^"]*)"/)?.[1]).toBe('Post Now')
  })

  it('hides every sizer from assistive tech, pointers and selection', () => {
    const sizers = renderButton().match(/<span[^>]*data-send-sizer[^>]*>/g) ?? []
    expect(sizers).toHaveLength(3)
    for (const sizer of sizers) {
      expect(sizer).toContain('aria-hidden="true"')
      expect(sizer).toMatch(/\binvisible\b/)
      expect(sizer).toMatch(/\bselect-none\b/)
      expect(sizer).toMatch(/\bpointer-events-none\b/)
      expect(sizer).not.toMatch(/tabindex/i)
    }
  })
})

describe('loadedStatusOf', () => {
  it('opens a clone as a New post, whatever the source was', () => {
    for (const status of ['draft', 'scheduled', 'failed', 'pending_approval', 'published']) {
      expect(loadedStatusOf({ status }, { asClone: true })).toBeNull()
    }
  })

  it('keeps the status of a post opened as itself', () => {
    expect(loadedStatusOf({ status: 'scheduled' })).toBe('scheduled')
    expect(loadedStatusOf({ status: 'failed' })).toBe('failed')
    expect(loadedStatusOf({ status: 'pending_approval' })).toBe('pending_approval')
    expect(loadedStatusOf({ status: 'draft' })).toBe('draft')
  })
})

describe('postIdInUrl', () => {
  it('reads the post and the reuse flag from the live URL', () => {
    expect(postIdInUrl('?postId=p1&reuse=true')).toEqual({ postId: 'p1', isReuse: true, reuseFor: null })
    expect(postIdInUrl('?postId=p1')).toEqual({ postId: 'p1', isReuse: false, reuseFor: null })
  })

  it('reads a Reuse for another account (the second-network offer, #3626)', () => {
    expect(postIdInUrl('?postId=p1&reuse=acc2')).toEqual({ postId: 'p1', isReuse: true, reuseFor: 'acc2' })
    expect(postIdInUrl('?postId=p1&reuse=false')).toEqual({ postId: 'p1', isReuse: false, reuseFor: null })
  })

  it('names no post once the composer stripped it', () => {
    expect(postIdInUrl('')).toEqual({ postId: null, isReuse: false, reuseFor: null })
    expect(postIdInUrl('?focus=media')).toEqual({ postId: null, isReuse: false, reuseFor: null })
  })

  it('is the only source the composer opens a post from', () => {
    // `useSearchParams` lags a replaceState: falling back to it reopened a
    // draft just scheduled in place over the cleared composer.
    const page = readFileSync(join(process.cwd(), 'src/app/[locale]/(app)/workspace/[workspaceId]/compose/page.tsx'), 'utf8')
    expect(page).toContain('postIdInUrl(window.location.search)')
    expect(page).not.toMatch(/(?<![.\w])searchParams\.get\('(postId|reuse)'\)/)
  })
})
