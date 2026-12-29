import { PLATFORM_ORDER } from '@/components/socials/platform-brand'
import { PUBLISH_FAILED_GRAPH, firstPublishFailed } from '@/lib/emails/lifecycle/first-publish-failed'
import { renderLiquid, visibleText } from '../utils/liquid'

/**
 * The "Publish failed" email, rendered for the events the publish route sends
 * (`post_publish_failed` in `src/app/api/posts/publish/[platform]/route.ts`).
 *
 * A YouTube upload refused by the project's daily allowance waits for the reset
 * and publishes on its own (`retry_after`, #3065). This email used to say the
 * video "did not go out" and would be retried "within a day" (#3425): wrong on
 * both counts, and an assistant reading it could retry into the same refusal.
 */
const youtubeQuota = {
  platform: 'youtube',
  reason: 'platform_rejected',
  failure_kind: 'ours',
  auto_retry: true,
  retry_after: '2026-12-01T08:05:00.000Z',
}

const render = (props: Record<string, unknown>, locale: 'en' | 'es') => ({
  subject: renderLiquid(firstPublishFailed.subject, props, locale),
  preheader: renderLiquid(firstPublishFailed.preheader, props, locale),
  html: visibleText(renderLiquid(firstPublishFailed.html, props, locale)),
  text: renderLiquid(firstPublishFailed.text, props, locale),
})

describe('publish-failed email', () => {
  describe('a YouTube video waiting for the daily upload reset', () => {
    it('says it is waiting and goes out on its own, in English', () => {
      const r = render(youtubeQuota, 'en')
      expect(r.subject).toBe('Your YouTube video is waiting to go out')
      expect(r.preheader).toContain('Nothing to do')
      for (const body of [r.html, r.text]) {
        expect(body).toContain('Your YouTube video is waiting to go out')
        expect(body).toContain('uploads it on its own once the limit resets, just after midnight Pacific time')
        expect(body).toContain('There is nothing for you to do')
        expect(body).toContain('within three days')
      }
      expect(r.html).toContain('waiting for the daily reset')
    })

    it('says it is waiting and goes out on its own, in Spanish', () => {
      const r = render(youtubeQuota, 'es')
      expect(r.subject).toBe('Tu vídeo de YouTube está en espera para publicarse')
      expect(r.preheader).toContain('No tienes que hacer nada')
      for (const body of [r.html, r.text]) {
        expect(body).toContain('Tu vídeo de YouTube está en espera para publicarse')
        expect(body).toContain('lo sube por sí solo en cuanto se reinicia el límite')
        expect(body).toContain('No tienes que hacer nada')
        expect(body).toContain('en tres días')
      }
      expect(r.html).toContain('en espera del reinicio diario')
    })

    it.each(['en', 'es'] as const)('never reads as a final failure or a one-day window (%s)', (locale) => {
      const all = Object.values(render(youtubeQuota, locale)).join('\n')
      for (const wrong of ['did not go out', 'within a day', 'no se ha publicado', 'en un día', 'Antwork is retrying']) {
        expect(all).not.toContain(wrong)
      }
    })
  })

  describe('a held YouTube video Antwork stopped trying', () => {
    const gaveUp = {
      ...youtubeQuota, auto_retry: false, retry_after: null, held_gave_up: true, gave_up_post_id: 'p1', post_id: 'p1', workspace_id: 'w1',
    }

    it.each([
      ['en', 'Your YouTube post did not go out', 'choose a new time or try again', 'Open the post', 'https://antwork.io/workspace/w1/posts/p1?'],
      ['es', 'Tu post de YouTube no se ha publicado', 'elige otra hora o vuelve a intentarlo', 'Abrir el post', 'https://antwork.io/es/workspace/w1/posts/p1?'],
    ] as const)('says it did not go out and what to do, with a link to it (%s)', (locale, subject, next, button, url) => {
      const r = render(gaveUp, locale)
      expect(r.subject).toBe(subject)
      for (const body of [r.html, r.text]) {
        expect(body).toContain(next)
        expect(body).toContain(button)
      }
      expect(r.text).toContain(url)
      expect(Object.values(r).join('\n')).not.toMatch(/waiting to go out|nothing for you to do|en espera para|No tienes que hacer nada/)
    })

    it('that needs a reconnect says that instead', () => {
      const r = render({ ...gaveUp, reason: 'account_unhealthy', failure_kind: undefined }, 'en')
      expect(r.html).toContain('Reconnect YouTube')
    })
  })

  describe('every other failure keeps its wording', () => {
    it('an X spend-cap retry (auto_retry, no retry_after) says Antwork is fixing it', () => {
      const props = { platform: 'x', reason: 'token_invalid', failure_kind: 'ours', auto_retry: true, retry_after: null }
      const en = render(props, 'en')
      expect(en.subject).toBe('Your X post did not go out')
      expect(en.text).toContain('We are fixing it, and Antwork will publish the post for you as soon as it works again')
      expect(en.html).toContain('Antwork is retrying')
      const es = render(props, 'es')
      expect(es.subject).toBe('Tu post de X no se ha publicado')
      expect(es.text).toContain('Lo estamos arreglando')
    })

    it('a dead connection still asks for a reconnect', () => {
      const props = { platform: 'linkedin', reason: 'token_invalid', failure_kind: 'theirs', auto_retry: false, retry_after: null }
      const en = render(props, 'en')
      expect(en.subject).toBe('Your LinkedIn post did not go out')
      expect(en.text).toContain('Your LinkedIn connection stopped working')
      expect(en.html).toContain('Reconnect LinkedIn')
    })
  })
})

/**
 * The wait between the failure and the email. A publish on another network
 * used to end it, so someone posting to several networks never heard that one
 * of them kept failing (#272).
 */
describe('publish-failed workflow graph', () => {
  const { steps, edges } = PUBLISH_FAILED_GRAPH
  const step = (id: string) => steps.find((s) => s.id === id)!
  const out = (from: string) => edges.filter((e) => e.from === from)
  type Filter = { key: string; type: string; value: string[]; operator: string }
  const waitPlatforms = (id: string) =>
    (step(id).config.events as Array<{ filters: { events: Array<{ id: string; properties?: Filter[] }> } }>).map((e) => ({
      event: e.filters.events[0].id,
      platforms: (e.filters.events[0].properties ?? []).filter((p) => p.key === 'platform').map((p) => p.value),
    }))

  it('is part of the email the sync writes', () => {
    expect(firstPublishFailed.graph).toBe(PUBLISH_FAILED_GRAPH)
  })

  it('branches every network to a wait that only that network’s publish ends', () => {
    const conditions = step('branch_platform').config.conditions as Array<{ filters: { properties: Filter[] } }>
    expect(conditions).toHaveLength(PLATFORM_ORDER.length)
    for (const [index, platform] of PLATFORM_ORDER.entries()) {
      expect(conditions[index].filters.properties).toEqual([{ key: 'platform', type: 'event', value: [platform], operator: 'exact' }])
      const branch = out('branch_platform').find((e) => e.type === 'branch' && e.index === index)
      expect(branch?.to).toBe(`wait_${platform}`)
      expect(waitPlatforms(`wait_${platform}`)).toEqual([{ event: 'post_published', platforms: [[platform]] }])
    }
  })

  it('every wait lasts 45 minutes, exits on the publish and emails otherwise', () => {
    const waits = steps.filter((s) => s.type === 'wait_until_condition')
    expect(waits.map((w) => w.id)).toEqual([...PLATFORM_ORDER.map((p) => `wait_${p}`), 'wait_for_recovery'])
    for (const wait of waits) {
      expect(wait.config.max_wait_duration).toBe('45m')
      expect(out(wait.id)).toEqual([
        { from: wait.id, to: 'exit', type: 'branch', index: 0 },
        { from: wait.id, to: 'email_user', type: 'continue' },
      ])
    }
  })

  it('keeps the old any-publish wait only for a failure on a network the branch does not list', () => {
    expect(out('branch_platform').filter((e) => e.type === 'continue')).toEqual([{ from: 'branch_platform', to: 'wait_for_recovery', type: 'continue' }])
    expect(waitPlatforms('wait_for_recovery')).toEqual([{ event: 'post_published', platforms: [] }])
  })

  it('emails a held upload given up at once, and only that', () => {
    expect(step('branch_held_gave_up').config.conditions).toEqual([
      { filters: { source: 'events', properties: [{ key: 'held_gave_up', type: 'event', value: ['true'], operator: 'exact' }] } },
    ])
    expect(out('branch_held_gave_up')).toEqual([
      { from: 'branch_held_gave_up', to: 'email_user', type: 'branch', index: 0 },
      { from: 'branch_held_gave_up', to: 'branch_platform', type: 'continue' },
    ])
  })

  it('counts a given-up post apart from the day\'s email, and keeps the Settings switch', () => {
    const { trigger, trigger_masking } = firstPublishFailed.workflow!
    expect(trigger_masking).toEqual({ hash: '{person.id}-{event.properties.platform}-{event.properties.gave_up_post_id}', ttl: 86_400, threshold: null })
    expect(trigger.filters.properties).toEqual([{ key: 'notify_publish_failed', type: 'person', value: ['false'], operator: 'is_not' }])
  })

  it('starts at the trigger, keeps the email step and points every edge at a step that exists', () => {
    expect(out('trigger')).toEqual([{ from: 'trigger', to: 'branch_held_gave_up', type: 'continue' }])
    expect(out('email_user')).toEqual([{ from: 'email_user', to: 'exit', type: 'continue' }])
    const ids = new Set(['trigger', 'email_user', ...steps.map((s) => s.id)])
    for (const e of edges) {
      expect(ids.has(e.from)).toBe(true)
      expect(ids.has(e.to)).toBe(true)
    }
    expect(new Set(steps.map((s) => s.id)).size).toBe(steps.length)
  })
})
