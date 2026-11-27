/**
 * The emails' days in both languages (#3491): month and day, with the year
 * only when the day falls in a later calendar year than the email's send.
 */
import { emailDates } from '@/lib/emails/email-dates'

const SENT = Date.parse('2026-11-25T09:00:00Z')

it('prints month and day for a day in the same year', () => {
  expect(emailDates('ends_on', Date.parse('2026-12-15T09:00:00Z'), SENT)).toEqual({
    ends_on_en: 'December 15',
    ends_on_es: '15 de diciembre',
  })
})

it('adds the year for a day in a later year', () => {
  expect(emailDates('ends_on', Date.parse('2027-11-23T09:00:00Z'), SENT)).toEqual({
    ends_on_en: 'November 23, 2027',
    ends_on_es: '23 de noviembre de 2027',
  })
})

it('adds no year without a send time, as the near-date emails call it', () => {
  expect(emailDates('trial_ends_on', Date.parse('2027-01-02T09:00:00Z')).trial_ends_on_en).toBe('January 2')
})
