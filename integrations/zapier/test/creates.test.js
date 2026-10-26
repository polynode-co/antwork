'use strict';

const { App, appTester, bundle, api, PREFIX } = require('./helpers');

const accepted = {
  object: 'post_result',
  id: 'post_1',
  accountId: 'a1',
  platform: 'linkedin',
  status: 'accepted',
  reason: null,
  message: null,
  readiness: { characterCount: 5, characterLimit: 3000, overLimit: false, mediaRequired: false, settingsRequired: false, publishBlocker: null },
  editUrl: 'https://antwork.io/en/workspace/ws_1/compose?postId=post_1',
  settingsUrl: null,
};

describe('Create Draft Post', () => {
  const perform = App.creates.create_draft_post.operation.perform;

  it('always sends draft: true for one account, with an idempotency key', async () => {
    let seenKey;
    api()
      .post(`${PREFIX}/posts`, (body) => {
        expect(body).toEqual({ accounts: ['a1'], text: 'Hello', draft: true, workspaceId: 'ws_1' });
        return true;
      })
      .reply(function reply() {
        seenKey = this.req.headers['idempotency-key'];
        return [202, { object: 'post_batch', campaignId: null, posts: [accepted] }];
      });
    const result = await appTester(perform, bundle({ workspace_id: 'ws_1', account_id: 'a1', text: 'Hello' }));
    expect(result).toMatchObject({ id: 'post_1', status: 'draft', publishBlocker: null, editUrl: accepted.editUrl });
    expect(seenKey).toMatch(/^zapier-draft-[0-9a-f]{48}$/);
  });

  it('uses the same key for the same Zap and input (a replay makes one draft)', async () => {
    const keys = [];
    for (let i = 0; i < 2; i += 1) {
      api()
        .post(`${PREFIX}/posts`)
        .reply(function reply() {
          keys.push(this.req.headers['idempotency-key']);
          return [202, { object: 'post_batch', campaignId: null, posts: [accepted] }];
        });
      await appTester(perform, bundle({ workspace_id: 'ws_1', account_id: 'a1', text: 'Same' }));
    }
    expect(keys[0]).toBe(keys[1]);
  });

  it('imports media URLs into the library first and sends a proposed time', async () => {
    api()
      .post(`${PREFIX}/media`, { url: 'https://example.com/a.png', workspaceId: 'ws_1' })
      .matchHeader('idempotency-key', /^zapier-media-/)
      .reply(201, { object: 'media', id: 'm1', url: 'https://storage.antwork.io/m1.png' })
      .post(`${PREFIX}/media`, { url: 'https://example.com/b.mp4', workspaceId: 'ws_1' })
      .reply(201, { object: 'media', id: 'm2', url: 'https://storage.antwork.io/m2.mp4' })
      .post(`${PREFIX}/posts`, {
        accounts: ['a1'],
        text: 'With media',
        draft: true,
        workspaceId: 'ws_1',
        media: ['m1', 'm2'],
        scheduledFor: '2026-11-01T09:00:00.000Z',
      })
      .reply(202, { object: 'post_batch', campaignId: null, posts: [accepted] });
    await appTester(
      perform,
      bundle({
        workspace_id: 'ws_1',
        account_id: 'a1',
        text: 'With media',
        media_urls: ['https://example.com/a.png', ' https://example.com/b.mp4 '],
        proposed_time: '2026-11-01T09:00:00Z',
      }),
    );
  });

  it('fails the step when the API rejects the target in a 202', async () => {
    api()
      .post(`${PREFIX}/posts`)
      .reply(202, {
        object: 'post_batch',
        campaignId: null,
        posts: [{ ...accepted, id: null, status: 'rejected', reason: 'account_unresolved', message: 'No such account in this workspace.' }],
      });
    const err = await appTester(perform, bundle({ workspace_id: 'ws_1', account_id: 'nope', text: 'x' })).catch((e) => e);
    expect(JSON.parse(err.message)).toMatchObject({ code: 'account_unresolved', message: 'No such account in this workspace.' });
  });

  it('surfaces a 400 with its code and field', async () => {
    api()
      .post(`${PREFIX}/posts`)
      .reply(400, { error: { type: 'invalid_request_error', code: 'workspace_not_found', message: 'No such workspace.', param: 'workspaceId' } });
    const err = await appTester(perform, bundle({ workspace_id: 'bad', account_id: 'a1', text: 'x' })).catch((e) => e);
    expect(JSON.parse(err.message)).toMatchObject({
      code: 'workspace_not_found',
      status: 400,
      message: 'No such workspace. (field: workspaceId)',
    });
  });
});

describe('Schedule Post', () => {
  it('posts an ISO time to /schedule with an idempotency key', async () => {
    api()
      .post(`${PREFIX}/posts/post_1/schedule`, { scheduledFor: '2026-11-01T09:00:00.000Z' })
      .matchHeader('idempotency-key', /^zapier-schedule-post_1-/)
      .reply(202, { object: 'post', id: 'post_1', status: 'scheduled', scheduledFor: '2026-11-01T09:00:00.000Z', retried: false });
    const result = await appTester(
      App.creates.schedule_post.operation.perform,
      bundle({ post_id: 'post_1', scheduled_for: '2026-11-01T09:00:00Z' }),
    );
    expect(result).toMatchObject({ id: 'post_1', status: 'scheduled' });
  });

  it('explains a TikTok post that needs the owner\'s choices', async () => {
    api()
      .post(`${PREFIX}/posts/post_t/schedule`)
      .reply(400, {
        error: {
          type: 'invalid_request_error',
          code: 'tiktok_choices_needed',
          message: 'TikTok needs choices.',
          settingsUrl: 'https://antwork.io/x',
        },
      });
    const err = await appTester(
      App.creates.schedule_post.operation.perform,
      bundle({ post_id: 'post_t', scheduled_for: '2026-11-01T09:00:00Z' }),
    ).catch((e) => e);
    const parsed = JSON.parse(err.message);
    expect(parsed.code).toBe('tiktok_choices_needed');
    expect(parsed.message).toMatch(/made by you, per post, in Antwork/);
    expect(parsed.message).toMatch(/https:\/\/antwork\.io\/x/);
  });
});

describe('Publish Post', () => {
  it('posts to /publish with a per-post idempotency key', async () => {
    api()
      .post(`${PREFIX}/posts/post_1/publish`)
      .matchHeader('idempotency-key', /^zapier-publish-post_1-/)
      .reply(202, { object: 'post', id: 'post_1', status: 'scheduled', retried: false });
    const result = await appTester(App.creates.publish_post.operation.perform, bundle({ post_id: 'post_1' }));
    expect(result.id).toBe('post_1');
  });

  it('maps a 409 conflict', async () => {
    api()
      .post(`${PREFIX}/posts/post_1/publish`)
      .reply(409, { error: { type: 'invalid_request_error', code: 'post_already_published', message: 'Already published.' } });
    const err = await appTester(App.creates.publish_post.operation.perform, bundle({ post_id: 'post_1' })).catch((e) => e);
    expect(JSON.parse(err.message)).toMatchObject({ code: 'post_already_published', status: 409 });
  });

  it('retries later when the same request is in flight', async () => {
    api()
      .post(`${PREFIX}/posts/post_1/publish`)
      .reply(409, { error: { type: 'invalid_request_error', code: 'idempotency_in_flight', message: 'In flight.' } });
    const err = await appTester(App.creates.publish_post.operation.perform, bundle({ post_id: 'post_1' })).catch((e) => e);
    expect(err.name).toBe('ThrottledError');
  });
});
