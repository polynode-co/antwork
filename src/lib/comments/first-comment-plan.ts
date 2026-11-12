import { getAdminDb } from '@/lib/firebase-admin';
import { ownerHasComments } from '@/lib/billing/analytics-access';
import { billingUrl } from '@/lib/billing/limit-reply';
import { firstCommentFor, FIRST_COMMENT_PAID_PLAN_NOTE } from '@/lib/platforms/common/first-comment';

/** What a draft or edit result carries when its first comment will not post on Free. */
export type FirstCommentPlanNotice = { firstCommentNote: string; upgradeUrl: string };

/**
 * The first comment is a paid-plan feature (like comment replies). A caller
 * who sets one on Free keeps it, and hears so: the publish skips it with
 * `paid_plan` until the workspace owner upgrades.
 *
 * One per request: the owner's plan is read once, and only when a post in
 * the request has a first comment. Fails open like `ownerHasComments`.
 */
export function firstCommentPlanCheck(workspaceId: string) {
  let locked: Promise<boolean> | null = null;
  const isLocked = async (): Promise<boolean> => {
    try {
      const ws = await getAdminDb().collection('workspaces').doc(workspaceId).get();
      return !(await ownerHasComments(ws.data()?.ownerId));
    } catch {
      // error-reporting: log-only — an unread workspace keeps the note out; the publish decides again.
      return false;
    }
  };
  return async (platformMetadata: unknown, accountId: string | null | undefined): Promise<FirstCommentPlanNotice | null> => {
    if (!firstCommentFor(platformMetadata, accountId)) return null;
    locked ??= isLocked();
    if (!(await locked)) return null;
    return {
      firstCommentNote: FIRST_COMMENT_PAID_PLAN_NOTE,
      upgradeUrl: billingUrl('first_comment', { plan: 'builder', reason: 'comments', workspaceId }),
    };
  };
}
