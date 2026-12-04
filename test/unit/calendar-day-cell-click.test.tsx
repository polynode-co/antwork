/**
 * @jest-environment jsdom
 */
/**
 * A click on the blank of a future month cell opens the composer on that day,
 * as "+ post" does. Entries, "+N more" and "+ post" keep their own clicks, and
 * a past day stays inert.
 */
jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'en' }))

import fs from 'fs'
import path from 'path'
import { isBlankDayClick } from '@/components/calendar/calendar-v3'

const read = (rel: string) => fs.readFileSync(path.join(__dirname, '../..', rel), 'utf8')

function cell() {
  const root = document.createElement('div')
  root.innerHTML = `
    <div data-day-index="3">
      <div class="head"><span class="num">4</span></div>
      <button type="button" class="entry" draggable="true"><span class="time">12:00</span></button>
      <button type="button" class="more">+2 more</button>
    </div>`
  document.body.appendChild(root)
  return root.querySelector('[data-day-index]') as HTMLElement
}

describe('isBlankDayClick', () => {
  it('takes a click on the cell itself or its day number', () => {
    const c = cell()
    expect(isBlankDayClick(c, c)).toBe(true)
    expect(isBlankDayClick(c.querySelector('.num'), c)).toBe(true)
    expect(isBlankDayClick(c.querySelector('.head'), c)).toBe(true)
  })

  it('leaves entries and buttons inside the cell to their own clicks', () => {
    const c = cell()
    expect(isBlankDayClick(c.querySelector('.entry'), c)).toBe(false)
    expect(isBlankDayClick(c.querySelector('.time'), c)).toBe(false)
    expect(isBlankDayClick(c.querySelector('.more'), c)).toBe(false)
  })

  it('ignores a click from outside the cell, such as a portal preview', () => {
    const c = cell()
    const portal = document.createElement('div')
    document.body.appendChild(portal)
    expect(isBlankDayClick(portal, c)).toBe(false)
    expect(isBlankDayClick(null, c)).toBe(false)
  })
})

describe('month cell', () => {
  const page = read('src/app/[locale]/(app)/workspace/[workspaceId]/calendar/page.tsx')

  it('opens the composer on the day from a blank click, only on a day still ahead', () => {
    expect(page).toContain('const canCompose = !isPastDate(day.fullDate)')
    expect(page).toMatch(/canCompose\s*\?\s*\(e\) => \{\s*if \(isBlankDayClick\(e\.target, e\.currentTarget\)\) openComposeOn\(day\.fullDate\)/)
  })

  it('looks clickable only where a click does something', () => {
    expect(page).toContain("canCompose && !isDragging && 'cursor-pointer'")
  })
})
