/**
 * Calendar v3 (antwork.pen mDkvy): status reads by icon plus tint, a post's
 * versions fold into one entry with ×N, the gaps banner is a quiet white strip,
 * and every string exists in both locales without the word "campaign".
 */
let mockLocale: 'en' | 'es' = 'en'
// next-intl ships ESM jest cannot load; this reads the real message files and
// fills simple `{arg}` placeholders. A missing key renders as the bare key.
jest.mock('next-intl', () => {
  const catalogs = { en: jest.requireActual('@/messages/en.json'), es: jest.requireActual('@/messages/es.json') }
  return {
    useLocale: () => mockLocale,
    useTranslations: (ns: string) => (key: string, values: Record<string, unknown> = {}) => {
      const text = `${ns}.${key}`.split('.').reduce((node: any, part) => node?.[part], catalogs[mockLocale]) // eslint-disable-line @typescript-eslint/no-explicit-any
      if (typeof text !== 'string') return `MISSING:${ns}.${key}`
      return text.replace(/\{(\w+)\}/g, (m, name) => (name in values ? String(values[name]) : m))
    },
  }
})

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ScheduledPost } from '@/types/database'
import {
  DotLegend,
  EntryCard,
  GapsBanner,
  Legend,
  ListRow,
  PeriodNav,
  ViewSwitch,
} from '@/components/calendar/calendar-v3'

const post = {
  id: 'p1',
  status: 'scheduled',
  platform: 'instagram',
  scheduledFor: new Date(2026, 10, 11, 12, 0),
  content: { text: 'Bites drop Friday.\nGarlic knots' },
} as ScheduledPost

function html(node: React.ReactElement, locale: 'en' | 'es' = 'en') {
  mockLocale = locale
  return renderToStaticMarkup(node)
}

describe('calendar v3 entries', () => {
  it('tints a failed entry red and one to approve orange; scheduled stays plain ink', () => {
    const failed = html(<EntryCard variant="month" post={post} status="failed" platforms={['instagram']} onOpen={() => {}} />)
    expect(failed).toContain('bg-[#FDF3F1]')
    expect(failed).toContain('text-danger')

    const approval = html(<EntryCard variant="month" post={post} status="pending_approval" platforms={['instagram']} onOpen={() => {}} />)
    expect(approval).toContain('bg-flame-tint')

    const scheduled = html(<EntryCard variant="month" post={post} status="scheduled" platforms={['instagram']} onOpen={() => {}} />)
    expect(scheduled).not.toContain('bg-flame-tint')
    expect(scheduled).not.toContain('bg-[#FDF3F1]')
    expect(scheduled).toContain('12:00')
  })

  it('marks a published entry with the green check, muted', () => {
    const out = html(<EntryCard variant="card" post={post} status="published" platforms={['instagram']} onOpen={() => {}} />)
    expect(out).toContain('text-ok')
    expect(out).toContain('text-ink-soft')
  })

  it('folds versions into one entry with ×N and an expand state', () => {
    const out = html(
      <EntryCard variant="month" post={post} status="scheduled" platforms={['instagram', 'x', 'threads']} count={3} onOpen={() => {}} />,
    )
    expect(out).toContain('×3')
    expect(out).toContain('aria-expanded="false"')
  })

  it('lists a post by its first line, its status and the other versions', () => {
    const out = html(
      <ListRow post={post} status="scheduled" platforms={['instagram', 'x', 'threads']} count={3} onOpen={() => {}} />,
    )
    expect(out).toContain('Bites drop Friday.')
    expect(out).not.toContain('Garlic knots')
    expect(out).toContain('Scheduled')
    expect(out).toContain('×2')
  })
})

describe('calendar v3 chrome', () => {
  it.each(['en', 'es'] as const)('renders every string in %s, never "campaign"', (locale) => {
    const out = [
      html(<GapsBanner count={2} days="Thu 12, Sun 15" onWrite={() => {}} />, locale),
      html(<Legend showApproval showEmpty />, locale),
      html(<DotLegend showApproval />, locale),
      html(<ViewSwitch value="month" onChange={() => {}} />, locale),
      html(<PeriodNav onPrevious={() => {}} onToday={() => {}} onNext={() => {}} />, locale),
    ].join('')
    expect(out).not.toContain('MISSING:')
    expect(out.toLowerCase()).not.toMatch(/campaign|campaña/)
  })

  it('draws the gaps as a white strip with a flat Write a post button', () => {
    const out = html(<GapsBanner count={2} days="Thu 12, Sun 15" onWrite={() => {}} />)
    expect(out).toContain('bg-white')
    expect(out).toContain('Write a post')
    expect(out).toContain('Thu 12, Sun 15')
  })
})
