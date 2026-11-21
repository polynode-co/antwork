import { checkReschedule, dateForPickedTime,isPastSchedule, scheduleInstant, toDateInputValue } from '@/lib/compose/schedule-time'

describe('toDateInputValue', () => {
  it("is the viewer's calendar day, where UTC's can differ", () => {
    // Whatever timezone the suite runs in, the day read back with local hours
    // has to be the same instant. `toISOString().split('T')[0]` fails this for
    // the hours where UTC is on another date (#3000).
    for (const hour of [0, 1, 5, 12, 20, 23]) {
      const at = new Date(2026, 10, 19, hour, 30)
      const time = `${String(hour).padStart(2, '0')}:30`
      expect(scheduleInstant(toDateInputValue(at), time)?.getTime()).toBe(at.getTime())
    }
  })

  it('pads the month and day', () => {
    expect(toDateInputValue(new Date(2027, 0, 5, 9))).toBe('2027-01-05')
  })
})

describe('isPastSchedule', () => {
  const now = new Date(2026, 10, 18, 16, 25).getTime()

  it('is true for a time earlier today and for this very minute', () => {
    expect(isPastSchedule('2026-11-18', '09:30', now)).toBe(true)
    expect(isPastSchedule('2026-11-18', '16:25', now)).toBe(true)
  })

  it('is false for a later time', () => {
    expect(isPastSchedule('2026-11-18', '16:26', now)).toBe(false)
    expect(isPastSchedule('2026-11-19', '09:30', now)).toBe(false)
  })

  it('is false while the date or time is missing or unreadable', () => {
    expect(isPastSchedule('', '09:30', now)).toBe(false)
    expect(isPastSchedule('2026-11-18', undefined, now)).toBe(false)
    expect(isPastSchedule('not-a-date', '09:30', now)).toBe(false)
  })
})

describe('checkReschedule', () => {
  const now = new Date(2026, 10, 18, 16, 25).getTime()

  it('is incomplete, never an Invalid Date, while the date or time is missing or unreadable (#3196)', () => {
    for (const [date, time] of [['2026-11-19', ''], ['', '09:30'], ['', ''], ['not-a-date', '09:30'], ['2026-11-19', 'soon']]) {
      expect(checkReschedule(date, time, now)).toEqual({ ok: false, reason: 'incomplete' })
    }
    expect(checkReschedule('2026-11-19', undefined, now)).toEqual({ ok: false, reason: 'incomplete' })
  })

  it('refuses a time that has gone', () => {
    expect(checkReschedule('2026-11-18', '16:25', now)).toEqual({ ok: false, reason: 'past' })
    expect(checkReschedule('2026-11-17', '23:00', now)).toEqual({ ok: false, reason: 'past' })
  })

  it("gives the instant on the viewer's own calendar day", () => {
    const check = checkReschedule('2026-11-19', '09:30', now)
    expect(check.ok && check.at.getTime()).toBe(new Date(2026, 10, 19, 9, 30).getTime())
    expect(check.ok && check.at.toISOString()).toEqual(expect.any(String))
  })
})

describe('dateForPickedTime', () => {
  const now = new Date(2026, 10, 18, 16, 25)

  it('takes tomorrow when no day is chosen', () => {
    expect(dateForPickedTime('', '09:30', now)).toBe('2026-11-19')
  })

  it('moves today to tomorrow for a time that has gone', () => {
    expect(dateForPickedTime('2026-11-18', '09:30', now)).toBe('2026-11-19')
  })

  it('keeps today for a time still ahead', () => {
    expect(dateForPickedTime('2026-11-18', '18:00', now)).toBe('2026-11-18')
  })

  it('leaves another chosen day alone', () => {
    expect(dateForPickedTime('2026-11-25', '09:30', now)).toBe('2026-11-25')
    expect(dateForPickedTime('2026-11-10', '09:30', now)).toBe('2026-11-10')
  })

  it('rolls over the end of a month', () => {
    expect(dateForPickedTime('2026-11-30', '09:30', new Date(2026, 10, 30, 22))).toBe('2026-12-01')
  })
})
