/**
 * A parked account must have a way out that is not "pay" or "wait 48 hours".
 *
 * Connecting past the free allowance parks the account as
 * `billingState: 'pending_payment'`, `isActive: false`. Because it is inactive
 * it never reaches `ConnectedAccountsList`, so it never gets the row whose menu
 * holds Disconnect. The banner named it and offered exactly one action,
 * `resumeCheckout(pendingAccounts[0].id)` — always the FIRST account, so with
 * two pending it named both and paid for one, with nothing saying which.
 *
 * The only exits were paying, or waiting for `cron/billing-reconcile` to sweep
 * it after `PENDING_TTL_HOURS = 48`.
 */

import fs from 'fs';
import path from 'path';

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
const stripComments = (src: string) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('//'))
    .join('\n');

const TAB = stripComments(read('src/components/workspace/socials-tab.tsx'));
const DISCONNECT = stripComments(read('src/app/api/socials/[accountId]/disconnect/route.ts'));

describe('the user can give a parked account back', () => {
  it('the banner offers a release, not only a checkout', () => {
    expect(TAB).toContain('releasePending');
    expect(TAB).toContain('/disconnect');
  });

  it('acts on the account in the row, never a hardcoded first', () => {
    // THE BUG. `pendingAccounts[0]` in the handler means the button cannot
    // address the second account at all.
    expect(TAB).not.toContain('resumeCheckout(pendingAccounts[0].id)');
    expect(TAB).toContain('resumeCheckout(pending.id)');
    expect(TAB).toContain('releasePending(pending.id)');
  });

  it('disables only the row being acted on', () => {
    // A single shared flag would grey out every row on one click and read as
    // the whole banner having failed.
    expect(TAB).toContain('releasingPendingId === pending.id');
  });
});

describe('giving it back records the truth, and drops the tokens', () => {
  it('a pending account is abandoned, not released', () => {
    // Same fact as `checkout.session.expired` and the nightly sweep: the
    // checkout never completed. Reaching it by clicking is not a different
    // event and must not produce a different state.
    expect(DISCONNECT).toContain("account?.billingState === 'pending_payment'");
    expect(DISCONNECT).toContain('abandonedAccountFields()');
    // Still the ordinary path for an account that was actually paid for.
    expect(DISCONNECT).toContain('releasedAccountFields()');
  });

  it('counts an abandoned account as already-settled for churn', () => {
    // `alreadyReleased` keeps an idempotent repeat out of the churn number.
    // Without `abandoned` here, clicking twice files two disconnects.
    const line = DISCONNECT.slice(
      DISCONNECT.indexOf('const alreadyReleased'),
      DISCONNECT.indexOf(';', DISCONNECT.indexOf('const alreadyReleased')),
    );
    expect(line).toContain("'released'");
    expect(line).toContain("'abandoned'");
  });

  it.each(['abandonedAccountFields', 'releasedAccountFields'] as const)(
    '%s discards every stored credential',
    async (name) => {
      // Abandoned for the unpaid case; released because a disconnect kept
      // tokens nothing reads any more.
      const billing = await import('@/lib/socials/account-billing')
      const { FieldValue } = await import('firebase-admin/firestore')
      const fields = billing[name]() as Record<string, unknown>
      for (const key of ['accessToken', 'refreshToken', 'mainAccessToken']) {
        expect([key, fields[key]]).toEqual([key, FieldValue.delete()])
      }
    },
  )
});

describe('both locales ship the new strings', () => {
  // `createTranslator` returns '' for a missing key rather than throwing, so an
  // es-only gap renders as an invisible, unclickable button.
  const KEYS = ['remove', 'removing', 'removed', 'removeError'];
  it.each(['en', 'es'])('%s has every pendingPayment key', (locale) => {
    const messages = JSON.parse(read(`src/messages/${locale}.json`));
    const block = messages.socials.pendingPayment;
    for (const key of KEYS) {
      expect([locale, key, typeof block[key]]).toEqual([locale, key, 'string']);
      expect([locale, key, block[key].length > 0]).toEqual([locale, key, true]);
    }
  });
});
