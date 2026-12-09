import { LIFECYCLE_EMAILS } from '@/lib/emails/lifecycle'
import { liquidGreeting } from '@/lib/emails/lifecycle/shell'
import { subscribedThankYou } from '@/lib/emails/lifecycle/subscribed-thank-you'
import { TESTIMONIAL_ASK_WORKFLOW, testimonialAsk } from '@/lib/emails/lifecycle/testimonial-ask'
import { renderLiquid, visibleText } from '../utils/liquid'

/**
 * The greeting every lifecycle email shares, and the day-7 "one line" ask a
 * week after someone pays.
 */

const greet = (person: Record<string, unknown>, locale: 'en' | 'es' = 'en') =>
  renderLiquid(
    locale === 'es' ? liquidGreeting((n) => `Hola ${n},`, 'Hola,') : liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    {},
    locale,
    person
  )

describe('the greeting', () => {
  it.each([
    [{ name: 'Ana García' }, 'Hi Ana,'],
    [{ displayName: 'José Luis' }, 'Hi José,'],
    [{ name: 'Mary-Jane Watson' }, 'Hi Mary-Jane,'],
    [{ name: '李雷' }, 'Hi 李雷,'],
    [{ name: '', displayName: 'Marta' }, 'Hi Marta,'],
  ])('uses a first name that looks real: %j', (person, expected) => {
    expect(greet(person)).toBe(expected)
  })

  it.each([
    [{ name: 'Avatar' }],
    [{ displayName: 'avatar' }],
    [{ name: 'User' }],
    [{ name: 'Usuario Nuevo' }],
    [{ name: 'Admin' }],
    [{ name: 'Mr Smith' }],
    [{ name: 'johndoe' }],
    [{ name: 'AVATAR' }],
    [{ name: 'user123' }],
    [{ name: 'j.doe' }],
    [{ name: 'jane@example.com' }],
    [{ name: 'the_brand' }],
    [{ name: 'A' }],
    [{ name: '<b>Ana</b>' }],
    [{}],
  ])('falls back to the neutral greeting for %j', (person) => {
    expect(greet(person)).toBe('Hi,')
    expect(greet(person, 'es')).toBe('Hola,')
  })

  it('the thank-you sent at payment greets through it', () => {
    const html = renderLiquid(subscribedThankYou.html, { plan: 'builder' }, 'en', { name: 'Avatar' })
    expect(visibleText(html)).toContain(' Hi, ')
    expect(visibleText(html)).not.toContain('Avatar')
    const named = renderLiquid(subscribedThankYou.text, { plan: 'builder' }, 'en', { name: 'Ana López' })
    expect(named.startsWith('Hi Ana,')).toBe(true)
  })

  it('every email that greets by name uses the checked name', () => {
    for (const email of LIFECYCLE_EMAILS) {
      if (!email.html.includes('first_name')) continue
      expect(email.html).toContain('name_placeholders contains name_key')
      expect(renderLiquid(email.text, {}, 'en', { name: 'Avatar' })).not.toContain('Avatar')
    }
  })
})

describe('the one-line ask a week after paying', () => {
  it('is a short note from Iker that asks for a reply, with no link to a form', () => {
    expect(testimonialAsk.sender).toBe('iker')
    for (const locale of ['en', 'es'] as const) {
      const text = renderLiquid(testimonialAsk.text, {}, locale, { name: 'Ana' })
      expect(text).toMatch(locale === 'es' ? /^Hola Ana,/ : /^Hi Ana,/)
      expect(text).toMatch(locale === 'es' ? /respondes a este email con una frase/ : /reply to this email with one line/)
      expect(text).not.toContain('/testimonial')
    }
    expect(testimonialAsk.html).not.toContain('antwork.io/testimonial')
  })

  type Props = Record<string, unknown>
  const DAY = 86_400_000
  const flow = TESTIMONIAL_ASK_WORKFLOW
  const step = (id: string) => flow.actions.find((a) => a.id === id)!
  const next = (from: string, branch?: number) =>
    flow.edges.find((e) => e.from === from && (branch === undefined ? e.type === 'continue' : 'index' in e && e.index === branch))!.to

  /** One person property filter, as PostHog reads it at the branch, `now` days after paying. */
  function matches(f: { key: string; operator: string; value: unknown }, person: Props, now: number): boolean {
    const v = person[f.key]
    switch (f.operator) {
      case 'is_set':
        return v !== undefined && v !== null
      case 'is_not_set':
        return v === undefined || v === null
      case 'exact':
        return (f.value as string[]).includes(String(v))
      case 'is_not':
        return !(f.value as string[]).includes(String(v))
      case 'is_date_before': {
        const days = Number(String(f.value).replace(/^-|d$/g, ''))
        return typeof v === 'number' && v < now - days * DAY
      }
      default:
        throw new Error(`operator ${f.operator} not simulated`)
    }
  }

  /** Runs the workflow for one payment at day 0; the person as they are on day 7. Days are in ms. */
  function sends(person: Props): boolean {
    expect(next('trigger')).toBe('wait_week')
    const wait = step('wait_week')
    if (wait.type !== 'delay') throw new Error('wait step moved')
    const now = Number(wait.config.delay_duration.replace('d', '')) * DAY
    const branch = step('skip')
    if (branch.type !== 'conditional_branch') throw new Error('branch moved')
    const hit = branch.config.conditions.findIndex((c) => c.filters.properties.every((f) => matches(f, person, now)))
    let at = hit === -1 ? next('skip') : next('skip', hit)
    const visited: string[] = []
    while (at !== 'exit') {
      visited.push(at)
      at = next(at)
    }
    return visited.includes('email_testimonial_ask')
  }

  it('starts on the first payment, never for internal or test accounts', () => {
    const trigger = flow.trigger.filters.events[0]
    expect(trigger.id).toBe('pro_subscribed')
    expect(trigger.properties).toContainEqual({ key: 'is_internal', type: 'event', value: ['true'], operator: 'is_not' })
    expect(flow.trigger.filters.filter_test_accounts).toBe(true)
  })

  it('sends a week later to someone still paying who published since', () => {
    expect(sends({ is_paying: true, last_published_at: 3 * DAY })).toBe(true)
    expect(sends({ is_paying: true, last_published_at: 0.5 * DAY })).toBe(true)
  })

  it('does not send without a publish since paying', () => {
    expect(sends({ is_paying: true })).toBe(false)
    expect(sends({ is_paying: true, last_published_at: -2 * DAY })).toBe(false)
  })

  it('does not send to someone who stopped paying, was asked before, or deleted the account', () => {
    expect(sends({ is_paying: false, last_published_at: 3 * DAY })).toBe(false)
    expect(sends({ is_paying: true, last_published_at: 3 * DAY, testimonial_ask_email_at: 1 })).toBe(false)
    expect(sends({ is_paying: true, last_published_at: 3 * DAY, account_disabled: true })).toBe(false)
  })

  it('stamps the person before the email, so it goes once for good, and honours unsubscribes', () => {
    expect(next('mark_sent')).toBe('email_testimonial_ask')
    const email = step('email_testimonial_ask')
    if (email.type !== 'function_email') throw new Error('email step moved')
    expect(email.config.message_category_type).toBe('marketing')
    expect(testimonialAsk.text).toContain('{{ unsubscribe_url }}')
  })
})
