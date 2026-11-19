/**
 * The agent's `image_aspect_ratio` refusals point at `add_media(fit=…)`
 * (`aspect-fit-hint.ts`): at send (`agentSendRefusal`) and on the internal
 * post-media route. Other refusals, and the REST API's, keep their words.
 */

import { ASPECT_FIT_NEXT_STEP, withAspectFit } from '@/lib/posts/aspect-fit-hint'
import { agentSendRefusal } from '@/lib/posts/send-refusal-payload'

const RATIO = { error: 'image_aspect_ratio', message: 'This image is 1080 x 1920 pixels.', nextStep: 'Antwork has no crop tool.' }

describe('withAspectFit', () => {
  it('names the fit call for the post, with the image when it is not on it yet', () => {
    expect(withAspectFit(RATIO, 'p1')).toEqual({
      ...RATIO,
      nextStep: ASPECT_FIT_NEXT_STEP,
      fixWith: { tool: 'add_media', arguments: { attach_to_post_ids: ['p1'], fit: 'crop' } },
    })
    expect(withAspectFit(RATIO, 'p1', 'https://x/a.jpg').fixWith).toEqual({
      tool: 'add_media',
      arguments: { media_urls: ['https://x/a.jpg'], attach_to_post_ids: ['p1'], fit: 'crop' },
    })
  })

  it('leaves every other refusal alone', () => {
    const other = { error: 'media_too_large', message: 'Too big.' }
    expect(withAspectFit(other, 'p1')).toBe(other)
  })
})

describe('agentSendRefusal', () => {
  it('adds fixWith to a dispatch refusal for the ratio', async () => {
    const res = await agentSendRefusal({ kind: 'dispatch', refusal: RATIO }, 'p1', 'published')
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: 'image_aspect_ratio', postId: 'p1', nextStep: ASPECT_FIT_NEXT_STEP, fixWith: { tool: 'add_media' } })
  })
})
