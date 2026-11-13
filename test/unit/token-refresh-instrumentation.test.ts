/**
 * Every refresh attempt has to leave a countable trace, success included.
 *
 * The failure path logged one `console.error` per account; the success path
 * logged nothing at all. So the only way to answer "is token renewal working?"
 * was to read `lastSyncAt` out of Firestore and infer — which is wrong as well
 * as laborious. `refreshLinkedInToken` never writes `lastSyncAt`, leaving
 * LinkedIn accounts unmeasurable, and `expiresAt` cannot tell a refresh
 * apart from the user reconnecting by hand, so an answer read that way
 * overcounts refreshes.
 *
 * That is not a reporting inconvenience. `refreshInstagramToken` was
 * unreachable behind a wrong guard for the entire life of the job while the
 * nightly run reported itself complete, and Instagram accounts died permanently.
 * A counter reading zero `refreshed` for instagram is the signal nobody had.
 */

import fs from 'fs';
import path from 'path';
import { itInfra, readInfra } from '../utils/infra'

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
const stripComments = (src: string) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('//') && !l.trimStart().startsWith('#'))
    .join('\n');

const SERVICE = stripComments(read('src/lib/services/token-refresh-service.ts'));
const METRICS = stripComments(readInfra('app/logging_metrics.tf'));

/** The closed set. Adding one means adding it here and to the metric's docs. */
const OUTCOMES = ['refreshed', 'unsupported', 'no_refresh_token', 'rejected', 'error'];

describe('every outcome is counted', () => {
  it('the exported entry point is a wrapper, so no return can skip the log', () => {
    // The inner function returns from six places. Logging at each of them is
    // how one of them eventually stops.
    expect(SERVICE).toContain('async function attemptRefresh(');
    const wrapper = SERVICE.slice(
      SERVICE.indexOf('export async function refreshAccountToken'),
      SERVICE.indexOf('async function attemptRefresh('),
    );
    expect(wrapper).toContain('attemptRefresh(account)');
    expect(wrapper).toContain("event: 'token_refresh_completed'");
  });

  it.each(OUTCOMES)('%s is reachable from the code', (outcome) => {
    expect([outcome, SERVICE.includes(`'${outcome}'`)]).toEqual([outcome, true]);
  });

  it('logs success at info and failure at warn, not everything at one level', () => {
    // A success stream logged at WARNING is indistinguishable from an outage in
    // any alert built on severity.
    expect(SERVICE).toContain("log[result.success ? 'info' : 'warn']");
  });

  it('keeps ids out of the fields that become metric labels', () => {
    // A label built from an account id files a new time series per account, so
    // nothing ever aggregates. Ids go in the payload, where cardinality is free.
    const call = SERVICE.slice(SERVICE.indexOf("event: 'token_refresh_completed'"));
    const fields = call.slice(0, call.indexOf('},'));
    expect(fields).toContain('platform: account.platform');
    expect(fields).toContain('outcome: result.outcome');
    expect(fields).toContain('account_id: account.id');
  });
});

describe('the metric matches what the code emits', () => {
  itInfra('filters on the event name the service actually writes', () => {
    expect(METRICS).toContain('token_refresh_completed');
    expect(METRICS).toContain('token_refresh_count');
  });

  itInfra('extracts exactly the two bounded labels', () => {
    const metric = METRICS.slice(METRICS.indexOf('"token_refresh_count"'));
    expect(metric).toContain('EXTRACT(jsonPayload.platform)');
    expect(metric).toContain('EXTRACT(jsonPayload.outcome)');
    // An id here would file a time series per account.
    expect(metric).not.toContain('EXTRACT(jsonPayload.account_id)');
    expect(metric).not.toContain('EXTRACT(jsonPayload.owner_id)');
  });

  itInfra('documents the same outcome set the type declares', () => {
    // Drift here is silent: the metric keeps working and its description lies.
    const metric = METRICS.slice(METRICS.indexOf('"token_refresh_count"'));
    for (const outcome of OUTCOMES) {
      expect([outcome, metric.includes(outcome)]).toEqual([outcome, true]);
    }
  });
});
