import { firstPublishFailed } from '@/lib/emails/lifecycle/first-publish-failed'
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
