import fs from 'fs'
import path from 'path'

import {
  LISTINGS,
  LISTING_SITE_ORIGIN,
  listingProfiles,
  listingUrl,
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
