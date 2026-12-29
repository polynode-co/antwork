import { findMetaUserAccounts } from '@/lib/meta/find-meta-user-accounts';
import type { MetaNotice } from '@/lib/meta/signed-request';
import { reportUnmatchedDeauthorize } from '@/lib/meta/unmatched-notice';
import { releaseConnection } from '@/lib/socials/release-connection';

/**
 * Disconnect every connection behind the user a Meta notice names, the way the
 * user's own disconnect does (`socials/[accountId]/disconnect`).
 *
 * For when someone removes Antwork from their Facebook, Instagram or Threads
 * account without asking for deletion: the tokens are dead, so they are
 * dropped and the account stops being a publish target, but the document, its
 * posts and its history stay, and a reconnect picks them up. Scheduled posts
 * go back to draft so they do not fail one by one at their slots.
 *
 * One connection failing does not stop the others; the first error is thrown
 * once all were tried. A notice that matches nothing tells the maintainer.
 * Returns how many connections this call released.
 */
export async function releaseMetaUserConnections(notice: MetaNotice): Promise<number> {
  const { accounts, newer } = await findMetaUserAccounts(notice);
  if (accounts.length === 0 && newer === 0) await reportUnmatchedDeauthorize(notice);

  let released = 0;
  const errors: unknown[] = [];
  for (const doc of accounts) {
    try {
      if (await releaseConnection(doc, 'meta_deauthorize')) released += 1;
    } catch (error) {
      // error-reporting: log-only — kept and rethrown below, where the route reports it.
      errors.push(error);
    }
  }
  if (errors.length > 0) throw errors[0];
  return released;
}
