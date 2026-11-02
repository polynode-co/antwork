import fs from 'fs'
import path from 'path'

import {
  LISTINGS,
  LISTING_SITE_ORIGIN,
  listingProfiles,
  listingUrl,
  listingsDue,
} from '@/lib/distribution/listings'
import { organizationStructuredData, siteConfig } from '@/lib/seo'

const PUBLIC_DIR = path.join(process.cwd(), 'src/app/[locale]/(public)')

describe('distribution ledger', () => {
  it('derives utm_source from the id, so the two cannot drift', () => {
    for (const entry of LISTINGS) {
      expect(new URL(listingUrl(entry)).searchParams.get('utm_source')).toBe(entry.id)
      expect(new URL(listingUrl(entry)).searchParams.get('utm_medium')).toBe('referral')
    }
  })

  it('uses unique lowercase slugs for ids', () => {
    const ids = LISTINGS.map((l) => l.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) expect(id).toMatch(/^[a-z0-9-]+$/)
  })

  it('preserves a query string the landing path already carries', () => {
    expect(listingUrl({ id: 'x', landingPath: '/?ref=1' })).toBe(
      'https://antwork.io/?ref=1&utm_source=x&utm_medium=referral'
    )
  })

  it('points every listing at a path that actually resolves', () => {
    // The one failure with no undo: a dead URL shipped to a listing we cannot
    // edit. `/docs/mcp` and `/docs/skills` are live pages; `/` is the root.
    for (const entry of LISTINGS) {
      const [route] = entry.landingPath.split('?')
      const dir = route === '/' ? PUBLIC_DIR : path.join(PUBLIC_DIR, route)
      const exists =
        fs.existsSync(path.join(dir, 'page.tsx')) || fs.existsSync(path.join(dir, 'page.ts'))
      expect(`${entry.id} -> ${route} (${exists})`).toBe(`${entry.id} -> ${route} (true)`)
    }
  })

  it('keeps an unsubmitted listing free of submission facts', () => {
    for (const entry of LISTINGS.filter((l) => l.status === 'not-submitted')) {
      expect(entry.profileUrl).toBeNull()
      expect(entry.submittedAt).toBeNull()
    }
  })

  it('gives every open row an owner and a date or a place in the backlog', () => {
    // The ledger is also the follow-up tracker: a pending row with no date, or
    // a backlog row with no rank, is one nobody will come back to.
    for (const entry of LISTINGS.filter((l) => l.status === 'pending')) {
      expect(`${entry.id}: ${entry.nextStep ?? 'MISSING nextStep'}`).toMatch(/^[a-z0-9-]+: (Iker|Claude): /)
      expect(`${entry.id}: ${entry.followUpAt ?? 'MISSING followUpAt'}`).toMatch(/^[a-z0-9-]+: \d{4}-\d{2}-\d{2}$/)
    }
    const ranked = LISTINGS.filter((l) => l.status === 'not-submitted')
    for (const entry of ranked) {
      expect(`${entry.id}: ${entry.nextStep ?? 'MISSING nextStep'}`).toMatch(/^[a-z0-9-]+: (Iker|Claude): /)
      expect(`${entry.id}: ${typeof entry.priority}`).toBe(`${entry.id}: number`)
    }
    const priorities = ranked.map((l) => l.priority)
    expect(new Set(priorities).size).toBe(priorities.length)
  })

  it('lists overdue follow-ups oldest first and the top of the backlog', () => {
    const { due, next } = listingsDue('2099-01-01', 2)
    const dates = due.map((l) => l.followUpAt ?? '')
    expect(dates).toEqual([...dates].sort())
    expect(due.length).toBe(LISTINGS.filter((l) => l.followUpAt).length)
    // The two lowest priorities still in the backlog, whatever they are once
    // higher-ranked entries get submitted.
    const backlog = LISTINGS.filter((l) => l.status === 'not-submitted')
      .map((l) => l.priority ?? Infinity)
      .sort((a, b) => a - b)
    expect(next.map((l) => l.priority)).toEqual(backlog.slice(0, 2))
    expect(listingsDue('2000-01-01').due).toEqual([])
  })

  it('explains itself on every entry', () => {
    // A row with no note is a row the next session has to research again,
    // which is the exact cost this file exists to remove.
    for (const entry of LISTINGS) expect(entry.notes.length).toBeGreaterThan(20)
  })

  it('agrees with siteConfig on the site origin', () => {
    // The local constant exists to avoid an import cycle with seo.ts; this is
    // what stops it drifting.
    expect(LISTING_SITE_ORIGIN).toBe(siteConfig.url)
  })

  describe('sameAs', () => {
    it('publishes every live profile and nothing else', () => {
      const expected = LISTINGS.filter((l) => l.status === 'live' && l.profileUrl).map(
        (l) => l.profileUrl
      )
      expect(listingProfiles()).toEqual(expected)
      expect(listingProfiles()).not.toContain(null)
    })

    it('never leaks a tagged inbound URL into the graph', () => {
      // `sameAs` names profiles of this entity elsewhere. Our own campaign URL
      // is neither a profile nor somewhere else.
      for (const url of listingProfiles()) expect(url).not.toContain('utm_')
    })

    it('reaches the Organization JSON-LD', () => {
      const sameAs = organizationStructuredData('en').sameAs
      for (const url of listingProfiles()) expect(sameAs).toContain(url)
      expect(sameAs).toContain(siteConfig.links.twitter)
    })
  })
})
