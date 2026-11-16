/**
 * "Did you mean" for an account id an AI retyped with a letter off.
 *
 * Models copy 20-character Firestore ids by hand and slip one character
 * (`Ex4mpleAcc0untId0009` for `…untIdx0009`); the bare "not found" sent them
 * back to list_social_accounts, or into the same typo again. Naming the near
 * match ends it in one retry. Only a near match is named, never a guess at a different account.
 */
import { getAdminDb } from '@/lib/firebase-admin';

type Account = { id: string; platform?: unknown; accountName?: unknown };

/** Edit distance, stopping early once it passes `max`. */
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/** The one account whose id is within two edits of `badId`, if exactly one is. */
export function closestAccount<T extends Account>(badId: string, accounts: T[]): T | null {
  const id = (badId || '').trim();
  if (id.length < 8) return null;
  const near = accounts.filter((a) => a.id !== id && distance(id, a.id, 2) <= 2);
  return near.length === 1 ? near[0] : null;
}

/** The sentence to add to a not-found refusal, or ''. */
export function didYouMeanSentence(account: Account | null): string {
  if (!account) return '';
  const name = String(account.accountName ?? '').trim();
  const what = [String(account.platform ?? '').trim(), name && `"${name}"`].filter(Boolean).join(' ');
  return ` Did you mean '${account.id}'${what ? ` (${what})` : ''}? Ids are case-sensitive; copy them from list_social_accounts.`;
}

/** Reads the workspace's active accounts and returns the sentence, or ''. */
export async function didYouMean(workspaceId: string, badId: string | null | undefined): Promise<string> {
  if (!badId || !workspaceId) return '';
  try {
    const snap = await getAdminDb()
      .collection('social_accounts')
      .where('workspaceId', '==', workspaceId)
      .where('isActive', '==', true)
      .get();
    const accounts = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }));
    return didYouMeanSentence(closestAccount(badId, accounts));
  } catch {
    // error-reporting: log-only — a hint on a refusal; the refusal stands without it.
    return '';
  }
}
