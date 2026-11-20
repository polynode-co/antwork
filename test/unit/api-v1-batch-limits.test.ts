/**
 * One bound per batch, whichever way a user comes in (#3096).
 *
 * `src/lib/api-v1/batch-limits.ts` is what the REST routes enforce and the
 * docs pages print. This holds each constant to the MCP tool's own bound in
 * `agent-service/app/mcp/server.py`, and to the numbers the endpoint specs
 * (the source of `public/openapi.json`) write out, because a spec file may not
 * import a value. A bound changed in one place fails here until the others follow.
 */
import fs from 'fs'
import path from 'path'
import {
  MAX_BATCH_CHANGE,
  MAX_BATCH_COMMENTS,
  MAX_BATCH_MEDIA,
  MAX_BATCH_PUBLISH,
  MAX_BATCH_READ,
  MAX_BATCH_SCHEDULE,
} from '@/lib/api-v1/batch-limits'
import { listPostsComments } from '@/lib/api-v1/spec/comments'
import * as batchSpecs from '@/lib/api-v1/spec/post-batches'
import { listPosts } from '@/lib/api-v1/spec/posts'
import { schemas } from '@/lib/api-v1/spec/schemas'
import type { EndpointSpec } from '@/lib/api-v1/spec/types'

const ROOT = path.resolve(__dirname, '../..')
const SERVER = fs.readFileSync(path.join(ROOT, 'agent-service/app/mcp/server.py'), 'utf8')
const SEND = fs.readFileSync(path.join(ROOT, 'src/lib/api-v1/send.ts'), 'utf8')

/** `_MAX_SCHEDULES = 25` in the MCP server. */
const mcp = (name: string): number => {
  const found = new RegExp(`^${name} = (\\d+)$`, 'm').exec(SERVER)
  if (!found) throw new Error(`${name} is not a plain number in server.py`)
  return Number(found[1])
}

const specs = batchSpecs as unknown as Record<string, EndpointSpec>
const schema = (name: string) => (schemas as Record<string, { properties: Record<string, { maxItems?: number }> }>)[name]

describe('REST batch bounds', () => {
  it('are the MCP tools\' bounds', () => {
    expect(MAX_BATCH_READ).toBe(mcp('_MAX_BATCH_READ'))
    expect(MAX_BATCH_SCHEDULE).toBe(mcp('_MAX_SCHEDULES'))
    expect(MAX_BATCH_PUBLISH).toBe(mcp('_MAX_CAMPAIGN_POSTS'))
    expect(MAX_BATCH_CHANGE).toBe(mcp('_MAX_BULK_UPDATE'))
    expect(MAX_BATCH_COMMENTS).toBe(mcp('_COMMENTS_MAX_POSTS'))
    expect(MAX_BATCH_MEDIA).toBe(mcp('_MAX_ATTACH_UPDATES'))
  })

  it('publish as many posts as a campaign send does', () => {
    expect(SEND).toContain(`export const MAX_CAMPAIGN_POSTS = ${MAX_BATCH_PUBLISH};`)
  })

  it('are the numbers the OpenAPI schemas and descriptions name', () => {
    expect(schema('SchedulePostsBody').properties.postIds.maxItems).toBe(MAX_BATCH_SCHEDULE)
    expect(schema('SchedulePostsBody').properties.schedules.maxItems).toBe(MAX_BATCH_SCHEDULE)
    expect(specs.schedulePosts.description).toContain(`at most ${MAX_BATCH_SCHEDULE}.`)
    expect(schema('PublishPostsBody').properties.postIds.maxItems).toBe(MAX_BATCH_PUBLISH)
    expect(schema('PostIdsBody').properties.postIds.maxItems).toBe(MAX_BATCH_CHANGE)
    expect(schema('UpdatePostsBody').properties.updates.maxItems).toBe(MAX_BATCH_CHANGE)
    expect(specs.updatePosts.description).toContain(`at most ${MAX_BATCH_CHANGE}:`)
    expect(schema('DeletePostsBody').properties.postIds.maxItems).toBe(MAX_BATCH_CHANGE)
    expect(schema('PostsMediaBody').properties.updates.maxItems).toBe(MAX_BATCH_MEDIA)
    expect(specs.setPostsMedia.description).toContain(`at most ${MAX_BATCH_MEDIA}:`)
    expect(specs.publishPosts.description).toContain(`at most ${MAX_BATCH_PUBLISH}.`)
    expect(specs.unschedulePosts.description).toContain(`at most ${MAX_BATCH_CHANGE}.`)
    expect(specs.deletePosts.description).toContain(`at most ${MAX_BATCH_CHANGE}.`)
    expect(listPostsComments.description).toContain(`at most ${MAX_BATCH_COMMENTS}:`)
    expect(listPostsComments.params?.find((p) => p.name === 'ids')?.description).toContain(`at most ${MAX_BATCH_COMMENTS}.`)
    const ids = listPosts.params?.find((p) => p.name === 'ids')
    expect(ids?.description).toContain(`at most ${MAX_BATCH_READ}:`)
  })

  it('are what each route enforces', () => {
    const route = (name: string) => fs.readFileSync(path.join(ROOT, `src/app/api/v1/posts/${name}route.ts`), 'utf8')
    const schedule = fs.readFileSync(path.join(ROOT, 'src/lib/api-v1/schedule-batch.ts'), 'utf8')
    expect(schedule).toContain("tooManyPosts(ids.length, MAX_BATCH_SCHEDULE, 'postIds')")
    expect(schedule).toContain("tooManyPosts(raw.length, MAX_BATCH_SCHEDULE, 'schedules')")
    expect(route('publish/')).toContain("readPostIds(body.postIds, MAX_BATCH_PUBLISH, 'postIds')")
    const update = fs.readFileSync(path.join(ROOT, 'src/lib/api-v1/update-batch.ts'), 'utf8')
    expect(update).toContain("tooManyPosts(raw.length, MAX_BATCH_CHANGE, 'updates')")
    const media = fs.readFileSync(path.join(ROOT, 'src/lib/api-v1/media-batch.ts'), 'utf8')
    expect(media).toContain("tooManyPosts(raw.length, MAX_BATCH_MEDIA, 'updates')")
    expect(route('unschedule/')).toContain("readPostIds(body.postIds, MAX_BATCH_CHANGE, 'postIds')")
    expect(route('delete/')).toContain("readPostIds(body.postIds, MAX_BATCH_CHANGE, 'postIds')")
    expect(route('')).toContain("readPostIds(url.searchParams.get('ids'), MAX_BATCH_READ, 'ids')")
    expect(route('comments/')).toContain("readPostIds(query.get('ids'), MAX_BATCH_COMMENTS, 'ids')")
  })

  it.each(['en', 'es'])('are not typed into the %s batch page copy', (locale) => {
    const messages = JSON.parse(fs.readFileSync(path.join(ROOT, `src/messages/${locale}.json`), 'utf8'))
    const copy = JSON.stringify(messages.docsApi.pages.batch)
    // The page fills {read}, {publish} and {change} from the constants.
    for (const placeholder of ['{schedule}', '{read}', '{comments}', '{publish}', '{change}', '{media}']) expect(copy).toContain(placeholder)
    // A digit here is a status code or nothing: no bound is written out.
    for (const n of new Set([MAX_BATCH_SCHEDULE, MAX_BATCH_READ, MAX_BATCH_COMMENTS, MAX_BATCH_PUBLISH, MAX_BATCH_CHANGE, MAX_BATCH_MEDIA])) {
      expect(copy).not.toMatch(new RegExp(`(hasta|up to|at most|máximo) ${n}\\b`))
    }
  })

  // The MCP tools page states its tools' bounds in prose (`docsMcp`), and the
  // REST batch page prints the same constants: one number on both.
  it.each([
    ['en', (n: number) => `\`post_ids\` reads up to ${n} posts in one call`, (n: number) => `\`post_ids\` deletes up to ${n} in one call`, (n: number) => `\`schedules\` gives up to ${n} posts each its own time`],
    ['es', (n: number) => `\`post_ids\` lee hasta ${n} posts en una llamada`, (n: number) => `\`post_ids\` borra hasta ${n} en una llamada`, (n: number) => `\`schedules\` programa hasta ${n}, cada una a su hora`],
  ] as const)('are the bounds the %s MCP tools page states', (locale, read, remove, schedule) => {
    const messages = JSON.parse(fs.readFileSync(path.join(ROOT, `src/messages/${locale}.json`), 'utf8'))
    const copy = JSON.stringify(messages.docsMcp).replace(/\\"/g, '"')
    expect(copy).toContain(read(MAX_BATCH_READ))
    expect(copy).toContain(remove(MAX_BATCH_CHANGE))
    expect(copy).toContain(schedule(MAX_BATCH_SCHEDULE))
  })
})
