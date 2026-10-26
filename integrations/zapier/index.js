'use strict';

const authentication = require('./authentication');
const { handleErrors } = require('./lib/errors');
const workspaces = require('./triggers/workspaces');
const accounts = require('./triggers/accounts');
const newPublishedPost = require('./triggers/new_published_post');
const createDraftPost = require('./creates/create_draft_post');
const schedulePost = require('./creates/schedule_post');
const publishPost = require('./creates/publish_post');
const findPost = require('./searches/find_post');

const { addBearer, ...auth } = authentication;

module.exports = {
  version: require('./package.json').version,
  platformVersion: require('zapier-platform-core').version,

  authentication: auth,
  beforeRequest: [addBearer],
  afterResponse: [handleErrors],

  triggers: {
    [workspaces.key]: workspaces,
    [accounts.key]: accounts,
    [newPublishedPost.key]: newPublishedPost,
  },
  creates: {
    [createDraftPost.key]: createDraftPost,
    [schedulePost.key]: schedulePost,
    [publishPost.key]: publishPost,
  },
  searches: {
    [findPost.key]: findPost,
  },
};
