/**
 * "Your AI" on Connections (#3488): a tap anywhere on a client's row opens its
 * install modal. Each openable row holds one button whose `::after` covers the
 * row, so the logo, name and status land on it and no button is nested in a
 * clickable row. A custom host has no modal, so its row stays still.
 */
jest.mock('next-intl', () => {
  const en = jest.requireActual('@/messages/en.json')
  return {
    useLocale: () => 'en',
    useTranslations: (ns: string) => (key: string, values: Record<string, unknown> = {}) => {
      const text = `${ns}.${key}`.split('.').reduce((node: any, part) => node?.[part], en) // eslint-disable-line @typescript-eslint/no-explicit-any
      return String(text ?? key).replace(/\{(\w+)\}/g, (m, name) => (name in values ? String(values[name]) : m))
    },
  }
})
jest.mock('next/image', () => ({ __esModule: true, default: () => null }))
jest.mock('@/i18n/routing', () => ({
  Link: ({ children, className }: { children: React.ReactNode; className?: string }) => <a className={className}>{children}</a>,
}))
jest.mock('@/components/onboarding/install-panel', () => ({ InstallPanel: () => null }))

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { AiClientsTable } from '@/components/connections/ai-clients-table'

function rowsOf(html: string): string[] {
  // Each row is a top-level <div> of the table card that starts with its client cell.
  return html.split('<div class="').filter((chunk) => chunk.includes('min-h-[40px]'))
}

const STRETCH = "after:absolute after:inset-0 after:content-[&#x27;&#x27;]"

describe('AiClientsTable rows', () => {
  const html = renderToStaticMarkup(
    <AiClientsTable
      hideFirstPrompt
      clients={[
        { clientId: 'a', clientName: 'Claude', lastActiveAt: new Date().toISOString() } as never,
        { clientId: 'b', clientName: 'Some custom agent', lastActiveAt: null } as never,
      ]}
    />,
  )
  const rows = rowsOf(html)

  it('makes a not-connected row tappable through its stretched Connect button', () => {
    const offered = rows.filter((r) => r.includes('Not connected'))
    expect(offered.length).toBeGreaterThan(0)
    for (const row of offered) {
      expect(row.startsWith('relative') || row.includes(' relative ')).toBe(true)
      expect(row).toContain('cursor-pointer')
      expect(row).toContain(STRETCH)
      expect(row.match(/<button/g)).toHaveLength(1)
    }
  })

  it('makes a connected known client reopen its modal from the name button', () => {
    const claude = rows.find((r) => r.includes('Claude: how to connect'))
    expect(claude).toBeDefined()
    expect(claude).toContain('cursor-pointer')
    expect(claude).toContain(STRETCH)
    expect(claude!.match(/<button/g)).toHaveLength(1)
  })

  it('opens the MCP guide from anywhere on the "Any other AI agent" row (#3624)', () => {
    const start = html.indexOf('flex flex-col gap-3 px-4 py-3')
    const any = html.slice(start, html.indexOf('</div>', start))
    expect(any).toContain('Any other AI agent')
    expect(any).toContain('cursor-pointer')
    // One stretched control, the Guide link; Copy sits above it.
    expect(any.split(STRETCH)).toHaveLength(2)
    expect(any).toMatch(/<a class="[^"]*after:absolute after:inset-0[^"]*">Setup guide/)
    expect(any).toMatch(/<span class="relative z-\[1\][^"]*"><span[^>]*>https:/)
  })

  it('leaves a custom host row still', () => {
    const custom = rows.find((r) => r.includes('Some custom agent'))
    expect(custom).toBeDefined()
    expect(custom).not.toContain('cursor-pointer')
    expect(custom).not.toContain('<button')
  })
})
