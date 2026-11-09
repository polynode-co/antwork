import { routineAiName, routineAlertProps, routineAlertReason } from '@/lib/routines/alert-props'
import { routineMissed } from '@/lib/emails/lifecycle/routine-missed'

const base = {
  name: 'Weekly specials',
  cadence: { kind: 'weekly', days: [4], time: '08:30', timezone: 'Europe/Madrid' },
  runs: [],
} as never

describe('routine missed-run email props', () => {
  it('names the AI from the trigger, or from the last run that had a client', () => {
    expect(routineAiName({ trigger: { kind: 'claude_routine' }, runs: [] } as never)).toBe('Claude')
    expect(routineAiName({ trigger: { kind: 'chatgpt_events' }, runs: [] } as never)).toBe('ChatGPT')
    expect(routineAiName({ runs: [{ client: 'grok_bot' }] } as never)).toBe('Grok')
    expect(routineAiName({ runs: [] } as never)).toBe('')
  })

  it('a routine on the AI\'s own schedule that did not run reads as never_started', () => {
    expect(routineAlertReason({} as never, null)).toBe('never_started')
    expect(routineAlertReason({ trigger: { kind: 'claude_routine' } } as never, 'token_invalid')).toBe('token_invalid')
  })

  it('carries the name and the due time in both languages, in the routine\'s zone', () => {
    const props = routineAlertProps(base, Date.UTC(2026, 10, 5, 7, 30), null)
    expect(props).toMatchObject({ routine_name: 'Weekly specials', reason: 'never_started' })
    expect(props.due_label_en).toBe('Thursday 08:30')
    expect(props.due_label_es).toBe('jueves 08:30')
  })

  it('the email branches on every reason it can be told', () => {
    for (const r of ['never_started', 'no_callback', 'token_invalid', 'no_subscriptions', 'no_endpoints']) {
      expect(routineMissed.html).toContain(`'${r}'`)
    }
    expect(routineMissed.subject).toContain('{{ event.properties.routine_name }}')
  })
})
