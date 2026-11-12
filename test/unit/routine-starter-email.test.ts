import { routineStarter } from '@/lib/emails/lifecycle/routine-starter'
import { SUGGESTION_KEYS } from '@/components/routines/routine-suggestions'
import en from '@/messages/en.json'

describe('the day-3 Autopilot email', () => {
  it('links every routine it shows to a suggestion the form can open', () => {
    const keys = [...routineStarter.html.matchAll(/suggestion=([A-Za-z]+)/g)].map((m) => m[1])
    expect(new Set(keys)).toEqual(new Set(['linkedinRhythm', 'xWeekdays', 'weeklyRecap']))
    for (const key of keys) expect(SUGGESTION_KEYS).toContain(key)
  })

  it('shows the routine as the Autopilot page words it', () => {
    expect(routineStarter.html).toContain(en.routines.suggestions.presets.linkedinRhythm.brief.slice(0, 30))
    expect(routineStarter.text).toContain(en.routines.suggestions.presets.xWeekdays.name)
  })

  it('writes into the switched-off workflow step', () => {
    expect(routineStarter.target).toMatchObject({ kind: 'hog_flow_action', actionId: 'email_routine_starter' })
  })
})
