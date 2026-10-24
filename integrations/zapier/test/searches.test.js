'use strict';

const { App, appTester, bundle, api, PREFIX } = require('./helpers');

describe('Find Post', () => {
  const perform = App.searches.find_post.operation.perform;

  it('returns the post in a one-item list', async () => {
    api().get(`${PREFIX}/posts/post_1`).reply(200, { object: 'post', id: 'post_1', status: 'draft' });
    expect(await appTester(perform, bundle({ post_id: 'post_1' }))).toEqual([{ object: 'post', id: 'post_1', status: 'draft' }]);
  });

  it('returns an empty list on 404', async () => {
    api()
      .get(`${PREFIX}/posts/missing`)
      .reply(404, { error: { type: 'invalid_request_error', code: 'post_not_found', message: 'No such post.' } });
    expect(await appTester(perform, bundle({ post_id: 'missing' }))).toEqual([]);
  });

  it('still throws on other errors', async () => {
    api().get(`${PREFIX}/posts/post_1`).reply(500, { error: { type: 'api_error', code: 'internal_error', message: 'Boom.' } });
    await expect(appTester(perform, bundle({ post_id: 'post_1' }))).rejects.toThrow();
  });
});
