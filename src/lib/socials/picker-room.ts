import { getAdminDb } from '@/lib/firebase-admin';
import { accountRoomBeforeRefusal } from '@/lib/quota-helpers';
import { isBillableAccount } from '@/lib/socials/account-billing';

/**
 * The room an account picker has, on a plan with a hard account limit.
 *
 * `slotsLeft`: how many more accounts the plan takes before the select route
 * refuses (`accountRoomBeforeRefusal`, the rule `checkSocialAccountLimit`
 * enforces). `paidAccountIds`: the session's accounts that are already paid for
 * here, so ticking one again is a reconnect and takes no slot, which is how the
 * select routes count it too.
 *
 * Every picker platform's accounts route returns this, so the picker ticks only
 * what fits, says how much room is left, and never sends a selection that
 * cannot fit (#3452). Before, only Facebook's did, and only when its callback
 * had already refused a batch: a LinkedIn profile plus its pages opened with
 * every row ticked and met a 403 on "Connect selected".
 *
 * Empty (no limit to state) on per-account billing, Agency's billed extras, an
 * unlimited plan, and when the count cannot be read: the select route still
 * enforces the limit, so failing open here only costs the early warning.
 */
export async function pickerRoom(session: {
  userId: string;
  workspaceId: string;
  platform: string;
  accounts?: ReadonlyArray<{ id: string | number }>;
}): Promise<{ slotsLeft?: number; paidAccountIds?: string[] }> {
  try {
    const slotsLeft = await accountRoomBeforeRefusal(session.userId);
    if (slotsLeft === null) return {};

    const existing = await getAdminDb()
      .collection('social_accounts')
      .where('workspaceId', '==', session.workspaceId)
      .where('ownerId', '==', session.userId)
      .where('platform', '==', session.platform)
      .get();
    const normalize = session.platform === 'linkedin' ? stripLinkedInUrn : String;
    const paid = new Set(
      existing.docs.filter((doc) => isBillableAccount(doc.data())).map((doc) => normalize(doc.data().accountId))
    );
    const paidAccountIds = (session.accounts ?? [])
      .map((account) => String(account.id))
      .filter((id) => paid.has(normalize(id)));

    return { slotsLeft, paidAccountIds };
  } catch (error) {
    // error-reporting: log-only — an advisory read; the select route enforces
    // the limit again with the selection in hand.
    console.warn(`[picker-room] ${session.platform} room lookup failed, picker shows no limit`, error);
    return {};
  }
}

/** Older LinkedIn accounts were stored by URN, newer ones by bare id; the select route compares both bare. */
function stripLinkedInUrn(id: unknown): string {
  return String(id ?? '').replace(/^urn:li:(?:person|organization|organizationBrand):/, '');
}
