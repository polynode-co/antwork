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
  EntryCard,
  ListRow,
  PeriodNav,
  StatusLegend,
  ViewSwitch,
} from '@/components/calendar/calendar-v3'
import { legendStatuses } from '@/components/calendar/calendar-status'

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
  it('colours every entry by status: scheduled blue, failed red, published green, to approve orange', () => {
    for (const variant of ['month', 'card'] as const) {
      const scheduled = html(<EntryCard variant={variant} post={post} status="scheduled" platforms={['instagram']} onOpen={() => {}} />)
      expect(scheduled).toContain('bg-info/[0.07]')
      expect(scheduled).toContain('border-l-info')
      expect(scheduled).toContain('12:00')

      const failed = html(<EntryCard variant={variant} post={post} status="failed" platforms={['instagram']} onOpen={() => {}} />)
      expect(failed).toContain('border-l-danger')
      expect(failed).toContain('text-danger')

      const approval = html(<EntryCard variant={variant} post={post} status="pending_approval" platforms={['instagram']} onOpen={() => {}} />)
      expect(approval).toContain('bg-flame-tint')
      expect(approval).toContain('border-l-flame')
    }
  })

  it('marks a published entry green with the check, its caption soft', () => {
    const out = html(<EntryCard variant="card" post={post} status="published" platforms={['instagram']} onOpen={() => {}} />)
    expect(out).toContain('border-l-ok')
    expect(out).toContain('text-ok')
    expect(out).toContain('text-ink-soft')
  })

  it('colours a folded post with versions by the status the group reports', () => {
    const out = html(
      <EntryCard variant="month" post={post} status="failed" platforms={['instagram', 'x']} count={2} onOpen={() => {}} />,
    )
    expect(out).toContain('border-l-danger')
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
      html(<StatusLegend statuses={legendStatuses(true)} hidden={['draft']} counts={{ scheduled: 2 }} onToggle={() => {}} showEmpty />, locale),
      html(<ViewSwitch value="month" onChange={() => {}} />, locale),
      html(<PeriodNav onPrevious={() => {}} onToday={() => {}} onNext={() => {}} />, locale),
    ].join('')
    expect(out).not.toContain('MISSING:')
    expect(out.toLowerCase()).not.toMatch(/campaign|campaña/)
  })

})

describe('calendar v3 tentative drafts', () => {
  const draft = { ...post, id: 'd1', status: 'draft' } as ScheduledPost

  it('draws a draft grey on a dashed outline with a "Draft" label, in both locales', () => {
    for (const variant of ['month', 'card'] as const) {
      const en = html(<EntryCard variant={variant} post={draft} status="draft" platforms={['instagram']} onOpen={() => {}} />)
      expect(en).toContain('border-dashed')
      expect(en).toContain('border-l-ink-muted')
      expect(en).toContain('bg-band')
      expect(en).toContain('>Draft<')
      expect(en).toContain('12:00')
    }
    const es = html(<EntryCard variant="card" post={draft} status="draft" platforms={['instagram']} onOpen={() => {}} />, 'es')
    expect(es).toContain('>Borrador<')
    expect(es).not.toContain('MISSING:')
  })


  it('says Draft in a list row', () => {
    expect(html(<ListRow post={draft} status="draft" platforms={['instagram']} onOpen={() => {}} />)).toContain('Draft')
  })
})

describe('calendar status legend', () => {
  const legend = (props: Partial<React.ComponentProps<typeof StatusLegend>> = {}, locale: 'en' | 'es' = 'en') =>
    html(
      <StatusLegend statuses={legendStatuses(false)} hidden={['draft']} onToggle={() => {}} {...props} />,
      locale,
    )

  const button = (out: string, status: string) => {
    const match = new RegExp(`<button[^>]*data-status="${status}"[^>]*>`).exec(out)
    expect(match).not.toBeNull()
    return match![0]
  }

  it('has one switch per status, To approve only when the calendar shows it', () => {
    const out = legend()
    for (const s of ['scheduled', 'draft', 'published', 'failed']) button(out, s)
    expect(out).not.toContain('data-status="pending_approval"')
    expect(legend({ statuses: legendStatuses(true) })).toContain('data-status="pending_approval"')
  })

  it('shows what is on as pressed and what is off as struck', () => {
    const out = legend()
    expect(button(out, 'scheduled')).toContain('aria-pressed="true"')
    expect(button(out, 'draft')).toContain('aria-pressed="false"')
    expect(button(out, 'draft')).toContain('line-through')
    expect(button(out, 'scheduled')).not.toContain('line-through')
  })

  it('names each switch and its count for screen readers, in both locales', () => {
    expect(button(legend({ counts: { draft: 3 } }), 'draft')).toContain('aria-label="Show or hide Draft posts (3 in this period)"')
    const es = legend({ counts: { scheduled: 1 } }, 'es')
    expect(button(es, 'scheduled')).toContain('Programado')
    expect(es).toContain('Borrador')
    expect(es).toContain('Publicado')
    expect(es).toContain('Fallido')
    expect(es).not.toContain('MISSING:')
  })

  it('shows the period counts next to each status when given', () => {
    const out = legend({ counts: { scheduled: 4, failed: 1 } })
    expect(out).toMatch(/Scheduled<span[^>]*>4<\/span>/)
    expect(out).toMatch(/Draft<span[^>]*>0<\/span>/)
    expect(legend()).not.toMatch(/Scheduled<span/)
  })

  it('wears each status colour on its swatch', () => {
    const out = legend()
    expect(out).toContain('bg-info')
    expect(out).toContain('border-dashed border-ink-muted')
    expect(out).toContain('bg-ok')
    expect(out).toContain('bg-danger')
  })

  it('calls back with the status clicked', () => {
    const onToggle = jest.fn()
    const element = StatusLegend({ statuses: legendStatuses(false), hidden: [], onToggle }) as React.ReactElement<{ children: React.ReactNode[] }>
    const items = React.Children.toArray(element.props.children[0]) as React.ReactElement<{ children: React.ReactElement<{ onClick: () => void }> }>[]
    items[1].props.children.props.onClick()
    expect(onToggle).toHaveBeenCalledWith('draft')
  })
})
