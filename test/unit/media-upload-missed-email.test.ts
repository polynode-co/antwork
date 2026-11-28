import { mediaUploadMissed } from '@/lib/emails/lifecycle/media-upload-missed'
import { renderLiquid, visibleText } from '../utils/liquid'

/**
 * The "media upload missed" email for a ChatGPT send held for its image
 * (`awaiting_send`, #3555): the draft's own link, and that the approved post
 * goes out once the image is added. An ordinary missed upload reads as before.
 */
const base = { post_id: 'p1', workspace_id: 'w1', platform: 'instagram', media_required: true }

const render = (props: Record<string, unknown>, locale: 'en' | 'es') => ({
  html: visibleText(renderLiquid(mediaUploadMissed.html, props, locale)),
  text: renderLiquid(mediaUploadMissed.text, props, locale),
  raw: renderLiquid(mediaUploadMissed.html, props, locale),
})

describe('media-upload-missed email', () => {
  it('links the affected draft with its media open', () => {
    expect(render({ ...base, awaiting_send: true }, 'en').raw).toContain('/workspace/w1/compose?postId=p1&amp;focus=media')
  })

  it('says a held publish goes out as soon as the image is added', () => {
    for (const body of Object.values(render({ ...base, awaiting_send: true, send_action: 'publish' }, 'en'))) {
      expect(body).toContain('You already approved this post, so it goes out as soon as you add the')
    }
    expect(render({ ...base, awaiting_send: true, send_action: 'publish' }, 'es').text).toContain('Ya aprobaste este post')
  })

  it('says a held schedule keeps the time picked', () => {
    const r = render({ ...base, awaiting_send: true, send_action: 'schedule' }, 'en')
    expect(r.text).toContain('it goes out at the time you picked as soon as you add the')
  })

  it('says nothing about an approval for an ordinary missed upload', () => {
    const r = render(base, 'en')
    expect(r.html).not.toContain('approved')
    expect(r.text).not.toContain('approved')
  })
})
