/**
 * Every route that commits a post emits the funnel's middle step.
 *
 * `post_scheduled` exists because the publish funnel had no middle: `post_created`
 * fires in one place and `post_published` in the publish worker, and nothing
 * accounted for the posts in between. It has now been
 * patched three times, each after someone noticed a specific path was dark —
 * `posts/create`, then `internal/schedule-post`, then these two.
 *
 * The pattern is the problem. Each fix covered the path that had just been
 * observed, and the next route to commit a post inherited the same silence. On
 * 2026-08-31 a real user's journey read `post_created` -> `post_published` with
 * nothing between, because they drafted over MCP and published from the web, and
 * neither of the two emitters covered that.
 *
 * So this asserts the whole set at once, in both directions: every committing
 * route emits, and every non-committing one does not. Adding a route that moves a
 * post into `scheduled` or `published` without an emit fails here rather than
 * six weeks later in a funnel that quietly under-reports.
 */

import fs from 'fs';
import path from 'path';

const API = path.join(process.cwd(), 'src/app/api');

/**
 * Routes that put a post into a committed state. These MUST emit.
 *
 * `commitPost` is the shared choke point, but it cannot own the emit: it does
 * not reliably know the platform. On the update path the platform is unchanged
 * and so absent from the write, and with every plan unlimited the function
 * returns before it ever reads the document. The caller has it; the choke point
 * would have to be handed it, which is three more parameters for one event.
 */
const MUST_EMIT = [
  'posts/create/route.ts',
  'posts/update/route.ts',
  'internal/workspace/[workspaceId]/schedule-post/route.ts',
  'internal/workspace/[workspaceId]/update-post/route.ts',
  'internal/workspace/[workspaceId]/publish-post/route.ts',
  // The public API: an edit that moves a scheduled post, and the send endpoints.
  'v1/posts/[postId]/route.ts',
  'v1/posts/[postId]/publish/route.ts',
  'v1/posts/[postId]/schedule/route.ts',
  'v1/campaigns/[campaignId]/publish/route.ts',
  'v1/campaigns/[campaignId]/schedule/route.ts',
];

/**
 * Routes that touch Cloud Tasks but move a post OUT of a committed state, or
 * sideways. Each needs a reason, because "it does not emit" is otherwise
 * indistinguishable from the bug this file exists to catch.
 */
const MUST_NOT_EMIT: Record<string, string> = {
  'internal/workspace/[workspaceId]/unschedule-post/route.ts':
    'removes a post from the schedule — the opposite transition',
  'posts/disapprove/route.ts':
    'moves a post back out of scheduled, and cancels its task',
  'workspace/[workspaceId]/route.ts':
    'cancels outstanding tasks when a workspace is deleted; no post is committed',
  'posts/retry/route.ts':
    'the web half of retry-post below, for the same reason: a retry re-queues a ' +
    'post that already emitted once.',
  'v1/posts/[postId]/unschedule/route.ts':
    'removes a post from the schedule, as the agent\'s unschedule-post does',
  'internal/workspace/[workspaceId]/retry-post/route.ts':
    're-queues a post that already spent its slot and already emitted once. A ' +
    'retry is the tail of post_publish_failed, not a new funnel entry, and ' +
    'counting it would inflate the middle above the top.',
};

/**
 * Where a route's committing logic actually lives, when it is not the route.
 *
 * `posts/create` delegates its fan-out, validation and write loop to
 * `createPosts()` so the MCP tools and the public API reach the same rules
 * instead of each keeping a copy — and the emit went with them. This guard
 * follows the code rather than the file, because what it protects is that every
 * committing path emits, not which file the call happens to sit in. A route
 * that delegates is still on the hook for the event.
 */
const DELEGATES_TO: Record<string, string[]> = {
  'posts/create/route.ts': ['src/lib/posts/create-posts.ts'],
  'posts/retry/route.ts': ['src/lib/posts/retry-post.ts'],
  'internal/workspace/[workspaceId]/retry-post/route.ts': ['src/lib/posts/retry-post.ts'],
  // An edit that schedules goes through `updatePost`, which schedules with
  // `schedulePostById` (the emit) and unschedules with `unschedulePostById`.
  'posts/update/route.ts': ['src/lib/posts/update-post.ts', 'src/lib/posts/schedule-post.ts'],
  'internal/workspace/[workspaceId]/update-post/route.ts': ['src/lib/posts/update-post.ts', 'src/lib/posts/schedule-post.ts'],
  // Both send through `publish-post.ts`: a publish emits there, a schedule
  // through `schedulePostById`.
  'internal/workspace/[workspaceId]/schedule-post/route.ts': ['src/lib/posts/publish-post.ts', 'src/lib/posts/schedule-post.ts'],
  'internal/workspace/[workspaceId]/publish-post/route.ts': ['src/lib/posts/publish-post.ts'],
  'internal/workspace/[workspaceId]/unschedule-post/route.ts': ['src/lib/posts/unschedule-post.ts'],
  // The API's send endpoints go through `api-v1/send.ts`: a publish (and a
  // failed post's retry) and a schedule, the same functions as the agent's routes.
  'v1/posts/[postId]/route.ts': ['src/lib/posts/update-post.ts', 'src/lib/posts/schedule-post.ts'],
  'v1/posts/[postId]/publish/route.ts': ['src/lib/api-v1/send.ts', 'src/lib/posts/publish-post.ts'],
  'v1/posts/[postId]/schedule/route.ts': ['src/lib/api-v1/send.ts', 'src/lib/posts/publish-post.ts', 'src/lib/posts/schedule-post.ts'],
  'v1/campaigns/[campaignId]/publish/route.ts': ['src/lib/api-v1/send.ts', 'src/lib/posts/publish-post.ts'],
  'v1/campaigns/[campaignId]/schedule/route.ts': ['src/lib/api-v1/send.ts', 'src/lib/posts/publish-post.ts', 'src/lib/posts/schedule-post.ts'],
  'v1/posts/[postId]/unschedule/route.ts': ['src/lib/posts/unschedule-post.ts'],
};

const read = (rel: string) => fs.readFileSync(path.join(API, rel), 'utf8');

/** A route's own source, plus the source it delegates the commit to. */
const sourcesFor = (rel: string): string[] => {
  const delegates = DELEGATES_TO[rel] ?? [];
  return [read(rel), ...delegates.map((d) => fs.readFileSync(path.join(process.cwd(), d), 'utf8'))];
};

const emits = (rel: string) => sourcesFor(rel).some((s) => s.includes('EVENTS.POST_SCHEDULED'));

describe('post_scheduled covers every committing route', () => {
  it.each(MUST_EMIT)('%s emits', (rel) => {
    expect(emits(rel)).toBe(true);
  });

  it.each(Object.entries(MUST_NOT_EMIT))('%s does not emit — %s', (rel) => {
    expect(emits(rel)).toBe(false);
  });

  it('knows about every route that schedules a Cloud Task', () => {
    // The guard against a fifth path appearing. A new route that mints a
    // scheduled task is in neither list, and lands here rather than in a
    // funnel nobody re-derives.
    const walk = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const full = path.join(dir, e.name);
        return e.isDirectory() ? walk(full) : e.name === 'route.ts' ? [full] : [];
      });

    const schedulers = walk(API)
      .map((f) => path.relative(API, f).split(path.sep).join('/'))
      .filter((rel) =>
        sourcesFor(rel).some((s) => /CloudTasksService|createScheduledPostTask/.test(s)),
      )
      .sort();

    expect(schedulers).toEqual(
      [...MUST_EMIT, ...Object.keys(MUST_NOT_EMIT)].sort(),
    );
  });

  it('emits the same property set everywhere, so they aggregate', () => {
    // A funnel step split across four files is only one step if the properties
    // agree. `platform` in particular is the breakdown that says which network
    // people abandon, and it is absent from `commitPost`.
    for (const rel of MUST_EMIT) {
      const source = sourcesFor(rel).find((s) => s.includes('EVENTS.POST_SCHEDULED')) ?? '';
      const call = source.slice(source.indexOf('EVENTS.POST_SCHEDULED'));
      const body = call.slice(0, call.indexOf('});'));
      for (const key of ['post_id', 'workspace_id', 'platform', 'publish_now', 'campaign_id', 'scheduled_for']) {
        // `key:` or the shorthand `key,` — `platform` is a bare variable in
        // publish-post, and rewriting it to `platform: platform` to satisfy a
        // regex would be the test dictating style.
        const present = new RegExp(`\\b${key}\\s*[:,]`).test(body);
        expect([rel, key, present]).toEqual([rel, key, true]);
      }
    }
  });
});
