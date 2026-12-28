import { LIFECYCLE_EMAILS } from '@/lib/emails/lifecycle'
import { WENT_QUIET_WORKFLOW, wentQuiet } from '@/lib/emails/lifecycle/went-quiet'
import { PLANS } from '@/lib/billing/entitlements'
import { renderLiquid, visibleText } from '../utils/liquid'

/**
 * The one-time "you went quiet" email (#3627): its copy, and a dry run of its
 * workflow graph over publish timelines.
 */

type Props = Record<string, unknown>
interface PropertyFilter {
  key: string
  type: string
  operator: string
  value: unknown
}
interface Publish {
  day: number
  /** The event's `posts_published_total`: lifetime published posts, this one included. */
  total: number
  internal?: boolean
}

const flow = WENT_QUIET_WORKFLOW
const actions = new Map<string, (typeof flow.actions)[number]>(flow.actions.map((a) => [a.id, a]))

function matches(filters: readonly PropertyFilter[], event: Props, person: Props): boolean {
  return filters.every((f) => {
    const v = (f.type === 'person' ? person : event)[f.key]
    const values = Array.isArray(f.value) ? f.value.map(String) : [String(f.value)]
    switch (f.operator) {
      case 'is_not':
        return !values.includes(String(v))
      case 'exact':
        return values.includes(String(v))
      case 'gte':
        return typeof v === 'number' && v >= Number(f.value)
      case 'is_set':
        return v !== undefined && v !== null
      default:
        throw new Error(`operator ${f.operator} not simulated`)
    }
  })
}

function next(from: string, branch?: number): string {
  const edge = flow.edges.find((e) =>
    branch === undefined ? e.from === from && e.type === 'continue' : e.from === from && 'index' in e && e.index === branch
  )
  if (!edge) throw new Error(`no edge from ${from}`)
  return edge.to
}

/**
 * Runs the workflow the way PostHog would: every `post_published` that passes
 * the trigger starts a run, the wait ends it on a later publish within 7 days,
 * and the runs that outlast the wait go on in the order they wake, against one
 * person whose properties the mask step writes. Returns the days it emailed.
 */
function dryRun(publishes: Publish[], person: Props = {}): number[] {
  const trigger = flow.trigger.filters.events[0]
  const wait = actions.get('wait_quiet')!
  if (wait.type !== 'wait_until_condition') throw new Error('wait step moved')
  const waitDays = Number(wait.config.max_wait_duration.replace('d', ''))
  const woke: Array<{ day: number; event: Props }> = []
  for (const p of publishes) {
    const event = { platform: 'linkedin', is_internal: p.internal ? 'true' : 'false', posts_published_total: p.total }
    if (!matches(trigger.properties, event, person)) continue
    let at = next('trigger')
    expect(at).toBe('wait_quiet')
    const again = publishes.some((o) => o.day > p.day && o.day <= p.day + waitDays)
    at = again ? next(at, 0) : next(at)
    if (at !== 'exit') woke.push({ day: p.day + waitDays, event })
  }
  const sent: number[] = []
  for (const run of woke.sort((a, b) => a.day - b.day)) {
    let at = 'not_sent_yet'
    while (at !== 'exit') {
      const step = actions.get(at)!
      if (step.type === 'conditional_branch') {
        const hit = step.config.conditions.findIndex((c) => matches(c.filters.properties, run.event, person))
        at = hit >= 0 ? next(at, hit) : next(at)
      } else if (step.type === 'function') {
        for (const [k, v] of Object.entries(step.config.inputs.set_once_properties.value)) person[k] ??= `${v}@day${run.day}`
        at = next(at)
      } else if (step.type === 'function_email') {
        if (matches(step.filters.properties, run.event, person)) sent.push(run.day)
        at = next(at)
      } else {
        throw new Error(`unexpected step ${step.type}`)
      }
    }
  }
  return sent
}

describe('went-quiet workflow (dry run)', () => {
  it('emails someone who published twice and then nothing for 7 days', () => {
    expect(dryRun([{ day: 0, total: 1 }, { day: 1, total: 2 }])).toEqual([8])
  })

  it('never emails someone who published only once', () => {
    expect(dryRun([{ day: 0, total: 1 }])).toEqual([])
  })

  it('a new publish inside the 7 days cancels it, and the wait restarts from that publish', () => {
    const publishes = [{ day: 0, total: 1 }, { day: 1, total: 2 }, { day: 6, total: 3 }]
    // Not on day 8 (published on day 6), only 7 days after the last one.
    expect(dryRun(publishes)).toEqual([13])
  })

  it('sends once per person, ever, however many quiet weeks follow', () => {
    const person: Props = {}
    const publishes = [
      { day: 0, total: 2 },
      // Back after the email, then quiet again.
      { day: 20, total: 3 },
      { day: 40, total: 4 },
    ]
    expect(dryRun(publishes, person)).toEqual([7])
    expect(person.went_quiet_email_at).toBeDefined()
  })

  it('skips deleted accounts and internal publishes', () => {
    expect(dryRun([{ day: 0, total: 2 }], { account_disabled: 'true' })).toEqual([])
    expect(dryRun([{ day: 0, total: 2, internal: true }])).toEqual([])
  })

  it('has no trigger mask (it would let one run in), filters test accounts, and sends as marketing so unsubscribes are honoured', () => {
    expect(flow.trigger_masking).toBeNull()
    expect(flow.trigger.filters.filter_test_accounts).toBe(true)
    const email = actions.get('email_went_quiet')!
    expect(email.type === 'function_email' && email.config.message_category_type).toBe('marketing')
  })
})

describe('went-quiet email', () => {
  const event = { platform: 'instagram', post_id: 'post_1', workspace_id: 'ws_last', account_id: 'acc_1' }
  const read = (locale: 'en' | 'es', person: Props) => visibleText(renderLiquid(wentQuiet.html, event, locale, person))

  it('is registered and targets the email step of its workflow', () => {
    expect(LIFECYCLE_EMAILS).toContain(wentQuiet)
    expect(wentQuiet.target).toEqual({
      kind: 'hog_flow_action',
      id: '01a22c18-ce2c-0000-4fed-ac422eb60f10',
      actionId: 'email_went_quiet',
    })
    // The step the sync writes is the one the workflow definition sends from.
    expect(wentQuiet.target.kind === 'hog_flow_action' && actions.get(wentQuiet.target.actionId)?.type).toBe('function_email')
    expect(wentQuiet.sender).toBe('iker')
  })

  /** Everything the reader sees, HTML and plain text, plus the one button's link. */
  const whole = (locale: 'en' | 'es', person: Props, props: Props = event) => {
    const fill = (template: string) => renderLiquid(template, props, locale, person)
    const html = fill(wentQuiet.html)
    const text = fill(wentQuiet.text)
    const links = [...html.matchAll(/href="([^"]*\/home\?[^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, '&'))
    return { subject: fill(wentQuiet.subject), preheader: fill(wentQuiet.preheader), seen: visibleText(html), text, links }
  }
  const waiting = (n: number): Props => ({
    waiting_drafts: n,
    waiting_drafts_workspace_id: 'ws_drafts',
    waiting_drafts_for: ['post_0', 'post_1'],
  })

  it.each([
    ['en', 1, 'Your draft is waiting for you', '1 draft', 'Open my draft'],
    ['en', 3, '3 drafts are waiting for you', '3 drafts', 'Open my 3 drafts'],
    ['es', 1, 'Tu borrador te está esperando', '1 borrador', 'Abrir mi borrador'],
    ['es', 3, 'Tienes 3 borradores esperándote', '3 borradores', 'Abrir mis 3 borradores'],
  ] as const)('%s, %i waiting: says how many and opens them where they are', (locale, n, subject, count, cta) => {
    const mail = whole(locale, waiting(n))
    expect(mail.subject).toBe(subject)
    expect(mail.preheader).toContain(String(n))
    const url = `https://antwork.io${locale === 'es' ? '/es' : ''}/home?to=posts&status=draft&workspace=ws_drafts&utm_source=antwork&utm_medium=email&utm_campaign=went-quiet&utm_content=drafts`
    expect(mail.links).toEqual([url])
    expect(mail.text).toContain(`${cta}: ${url}`)
    for (const body of [mail.seen, mail.text]) {
      expect(body).toContain('Instagram')
      expect(body).toContain(count)
      expect(body).toContain(cta)
      expect(body).not.toMatch(/<strong>|{[{%]/)
    }
  })

  it.each([
    ['none waiting', waiting(0)],
    ['never counted', {}],
    ['counted for an earlier quiet week', { ...waiting(3), waiting_drafts_for: ['post_old'] }],
  ])('%s: no mention of saved drafts, and a new post for the last account', (_name, person) => {
    for (const [locale, subject, cta] of [
      ['en', 'Ready for your next post?', 'Write my next post'],
      ['es', '¿Preparamos tu próximo post?', 'Escribir mi próximo post'],
    ] as const) {
      const mail = whole(locale, person)
      expect(mail.subject).toBe(subject)
      const url = `https://antwork.io${locale === 'es' ? '/es' : ''}/home?to=compose&workspace=ws_last&accountId=acc_1&platform=instagram&utm_source=antwork&utm_medium=email&utm_campaign=went-quiet&utm_content=new-post`
      expect(mail.links).toEqual([url])
      expect(mail.text).toContain(`${cta}: ${url}`)
      for (const body of [mail.subject, mail.preheader, mail.seen, mail.text]) {
        expect(body).not.toMatch(/\bdrafts?\b(?! (it|my next))|borrador/i)
      }
    }
  })

  it('a publish from before the event named its account falls back to the platform', () => {
    const { links } = whole('en', {}, { ...event, account_id: undefined })
    expect(links[0]).toContain('&workspace=ws_last&platform=instagram&')
  })

  it("says what Free still publishes only to people on Free, with Free's real numbers", () => {
    const line = `${PLANS.free.postsPerMonth} posts a month`
    expect(read('en', { plan_tier: 'free' })).toContain(`On Free you can still publish ${line}`)
    expect(read('en', { plan_tier: 'builder' })).not.toContain(line)
    expect(read('es', { plan_tier: 'free' })).toContain(`${PLANS.free.postsPerMonth} posts al mes`)
    const text = renderLiquid(wentQuiet.text, event, 'en', { plan_tier: 'free' })
    expect(text).toContain(`On Free you can still publish ${line}`)
  })

  it('offers no discount or price, and has no em dashes', () => {
    for (const body of [wentQuiet.html, wentQuiet.text, wentQuiet.subject, wentQuiet.preheader]) {
      expect(body).not.toMatch(/[$€]|%\s*off|discount|descuento|coupon|cupón/i)
      expect(body).not.toContain('—')
    }
  })
})
