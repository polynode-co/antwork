/**
 * "+ post" on an empty Calendar day opens the composer on that day (#3693).
 * Before, the button pushed a bare `/compose` and the day was lost: a draft
 * saved there was undated and never appeared on the day the person clicked.
 */
import fs from 'fs'
import path from 'path'
import { composeDayFromSearch, withoutComposeDay } from '@/lib/compose/schedule-time'

const read = (rel: string) => fs.readFileSync(path.join(__dirname, '../..', rel), 'utf8')

describe('composeDayFromSearch', () => {
  const now = new Date(2026, 11, 1, 16, 30)

  it('reads the day a Calendar link names', () => {
    expect(composeDayFromSearch('?date=2026-12-04', now)).toBe('2026-12-04')
    expect(composeDayFromSearch('date=2027-01-02', now)).toBe('2027-01-02')
  })

  it('takes today: the Calendar offers it while the day is still open', () => {
    expect(composeDayFromSearch('?date=2026-12-01', now)).toBe('2026-12-01')
  })

  it('ignores a day already gone, which could not be scheduled', () => {
    expect(composeDayFromSearch('?date=2026-11-30', now)).toBeNull()
  })

  it('ignores a link that opens a saved post: its own time wins', () => {
    expect(composeDayFromSearch('?postId=abc&date=2026-12-04', now)).toBeNull()
  })

  it('ignores anything that is not a real calendar day', () => {
    expect(composeDayFromSearch('', now)).toBeNull()
    expect(composeDayFromSearch('?date=', now)).toBeNull()
    expect(composeDayFromSearch('?date=2026-02-30', now)).toBeNull()
    expect(composeDayFromSearch('?date=2026-13-01', now)).toBeNull()
    expect(composeDayFromSearch('?date=4-12-2026', now)).toBeNull()
    expect(composeDayFromSearch('?date=2026-12-04T10:00', now)).toBeNull()
  })
})

describe('withoutComposeDay', () => {
  it('drops only the date and keeps every other param', () => {
    expect(withoutComposeDay('https://antwork.io/workspace/w/compose?date=2026-12-04&postId=p')).toBe(
      'https://antwork.io/workspace/w/compose?postId=p'
    )
  })

  it('is null when there is nothing to drop', () => {
    expect(withoutComposeDay('https://antwork.io/workspace/w/compose?postId=p')).toBeNull()
  })
})

describe('wiring', () => {
  it("both of the Calendar's \"+ post\" buttons pass their own day", () => {
    const calendar = read('src/app/[locale]/(app)/workspace/[workspaceId]/calendar/page.tsx')
    const fillButtons = calendar.match(/<FillDayButton[\s\S]*?\/>/g) ?? []
    expect(fillButtons).toHaveLength(2)
    expect(fillButtons[0]).toContain('openComposeOn(day.fullDate)')
    expect(fillButtons[1]).toContain('openComposeOn(d)')
    expect(calendar).toContain('compose?${COMPOSE_DAY_PARAM}=${toDateInputValue(day)}')
  })

  it('the composer opens on Schedule with that day, over a date left from an earlier session', () => {
    const page = read('src/app/[locale]/(app)/workspace/[workspaceId]/compose/page.tsx')
    expect(page).toContain('composeDayFromSearch(searchParams.toString())')
    expect(page).toContain("dayFromCalendar ? 'schedule' : persistedState?.publishMode || 'now'")
    expect(page).toContain("useState(dayFromCalendar || persistedState?.scheduledDate || '')")
  })
})
