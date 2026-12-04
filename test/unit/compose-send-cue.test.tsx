/**
 * #3413: pressing the "When to publish" segment that is already on did
 * nothing, and people pressed it expecting it to send. It now flashes the top
 * bar's send button instead.
 */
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

const renderButton = (cue?: number) =>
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
      cue={cue}
    />,
  )

const read = (path: string) => readFileSync(join(__dirname, '../..', path), 'utf8')

describe('send button cue', () => {
  it('draws no ring until the page cues it', () => {
    expect(renderButton()).not.toContain('data-send-cue')
    expect(renderButton(0)).not.toContain('data-send-cue')
  })

  it('draws a fading ring, hidden from assistive tech and pointers, once cued', () => {
    const ring = renderButton(1).match(/<span[^>]*data-send-cue[^>]*>/)?.[0] ?? ''
    expect(ring).toContain('aria-hidden="true"')
    expect(ring).toMatch(/\banimate-send-cue\b/)
    expect(ring).toMatch(/\bpointer-events-none\b/)
  })

  it('keeps the accessible name the visible label', () => {
    expect(renderButton(3).match(/<button[^>]*aria-label="([^"]*)"/)?.[1]).toBe('Post Now')
  })

  it('has its animation defined', () => {
    const config = read('tailwind.config.js')
    expect(config).toMatch(/'send-cue':\s*\{/)
    expect(config).toMatch(/'send-cue':\s*'send-cue /)
  })
})

describe('"When to publish" switch', () => {
  const actions = read('src/components/workspace/compose/compose-actions.tsx')
  const canvas = read('src/components/workspace/compose-canvas.tsx')

  it('cues the send button from the segment that is already on, and changes mode only from the other', () => {
    expect(actions).toContain('onClick={() => (active ? onSelectedPublishModeTap?.() : onPublishModeChange(m))}')
  })

  it('is wired to the same cue the top bar send button reads', () => {
    expect(canvas).toMatch(/onSelectedPublishModeTap=\{sendButton \? cueSendButton : undefined\}/)
    expect(canvas).toMatch(/cue=\{sendCue\}/)
  })

  // The send button exists only on desktop, so the cue has to reach the
  // desktop rail. Wired only into the phone drawer, where `sendButton` is
  // always null, the press did nothing anywhere.
  it('reaches the desktop rail, the one sidebar that renders beside the send button', () => {
    const sidebars = canvas.split('<ComposeSidebar').slice(1)
    expect(sidebars).toHaveLength(2)
    const [desktop, phoneDrawer] = sidebars.map((s) => s.slice(0, s.indexOf('/>')))
    expect(desktop).toContain('onSelectedPublishModeTap={sendButton ? cueSendButton : undefined}')
    expect(phoneDrawer).not.toContain('onSelectedPublishModeTap')
    expect(canvas.indexOf('<ComposeSidebar')).toBeLessThan(canvas.indexOf('<Drawer open={mobileDrawerOpen}'))
  })
})
