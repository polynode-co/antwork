'use strict';

const path = require('path');
const { App } = require('./helpers');

const schema = require(path.resolve(__dirname, '../node_modules/zapier-platform-core/src/tools/schema.js'));

describe('app definition', () => {
  it('passes the Zapier platform schema', () => {
    expect(schema.validateApp(schema.compileApp(App))).toEqual([]);
  });

  it('keeps the dropdown triggers hidden', () => {
    expect(App.triggers.workspaces.display.hidden).toBe(true);
    expect(App.triggers.accounts.display.hidden).toBe(true);
    expect(App.triggers.new_published_post.display.hidden).toBeFalsy();
  });

  it('takes exactly one account per draft (never one body across many accounts)', () => {
    const field = App.creates.create_draft_post.operation.inputFields.find((f) => f.key === 'account_id');
    expect(field.list).toBeFalsy();
    expect(field.required).toBe(true);
  });

  it('labels Publish Post as public', () => {
    expect(App.creates.publish_post.display.label).toMatch(/public/i);
    expect(App.creates.publish_post.display.description).toMatch(/public/i);
  });
});
