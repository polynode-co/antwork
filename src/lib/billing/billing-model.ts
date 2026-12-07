import { getAdminDb } from '@/lib/firebase-admin';
import { reportServerError } from '@/lib/server-error-reporting';
import { isBillingOff } from './billing-off';

/**
 * Which pricing world a user lives in.
 *
 *   legacy  the Free/Pro tiers. A hard cap on social accounts; crossing it is
 *           refused and the user is asked to upgrade.
 *   usage   pay per connected account. The allowance is not a wall — crossing
 *           it opens a checkout, and every account after the card is on file is
 *           silent.
 *
 * Everyone who existed before per-account pricing is `legacy` and sees no
 * change whatsoever. This is what makes the switch shippable: it is off for
 * every current user by construction, not by a feature flag someone has to
 * remember to configure.
 *
 * Absent means legacy — for a document that existed before per-account pricing.
 * Inferring `usage` there would silently move a grandfathered user onto a model
 * where connecting an account costs money.
 *
 * A document created AFTER the launch is different, and `resolveBillingModel`
 * says why.
 */
export type BillingModel = 'legacy' | 'usage' | 'plans';

/**
 * When per-account pricing launched (`2796daa1`, 2026-08-26). Every user document
 * created before this carries an explicit `billingModel` — the 2026-08-28
 * backfill stamped all of them — so absence before it is a genuine legacy
 * user and absence after it is not.
 */
export const USAGE_BILLING_LAUNCHED_AT = Date.parse('2026-08-26T00:00:00Z');

/**
 * When the Free/Pro plans launch for new sign-ups, from `PLANS_LAUNCHED_AT`
 * (an ISO date) in the environment. Unset means not launched, so `plans` is
 * reachable only through a stored `billingModel: 'plans'` (a test user, or the
 * migration script). Read per call so a test or an env change needs no reload.
 *
 * An environment variable rather than a constant so dev can launch while prd
 * has not: the code ships to both, and only the variable differs.
 */
export function plansLaunchedAt(): number | null {
  const raw = process.env.PLANS_LAUNCHED_AT;
  if (!raw) return null;
  const parsed = Date.parse(raw);
  return Number.isNaN(parsed) ? null : parsed;
}

/**
 * The model, from what is stored and when the document was born.
 *
 * `billingModel` is stamped only by the browser's create-if-absent profile write
 * in `auth-context.tsx`. But the browser is often not the first writer: an
 * MCP-first signup's agent-service merge-writes (`defaultWorkspaceId`,
 * `ensure_user_profile`) and several server routes create the document first,
 * the browser then sees `docExists` and — correctly — does not seed plan
 * fields. Those users were born after the launch with no model, read as
 * `legacy`, and hit a hard two-account wall: "Account limit reached. Upgrade
 * your plan", on a plan that no longer exists.
 *
 * `createdAtMs` is the Firestore document's own `createTime`, never a field in
 * the document: server-assigned, it cannot be forged or backdated by any
 * writer, which is what makes it safe to grant `usage` on.
 */
export function resolveBillingModel(
  stored: unknown,
  createdAtMs: number | null | undefined,
  plansLaunchedAtMs: number | null = plansLaunchedAt()
): BillingModel {
  // With billing off everyone is on plans, where the unlimited comp lives
  // (`resolvePlanEntitlements`): the legacy and per-account worlds both
  // assume Stripe.
  if (stored === 'plans' || isBillingOff()) return 'plans';
  // A document born after the plans launch is on plans whatever it stores.
  // The browser stamped `billingModel: 'usage'` on create until the plans
  // work, and a tab still running that bundle would otherwise put a new user
  // on per-account pricing for good. `createTime` cannot be forged, so this
  // also makes a client-written value worthless.
  if (
    plansLaunchedAtMs !== null &&
    typeof createdAtMs === 'number' &&
    createdAtMs >= plansLaunchedAtMs
  ) {
    return 'plans';
  }
  if (stored === 'usage') return 'usage';
  if (stored !== undefined && stored !== null) return 'legacy';
  return typeof createdAtMs === 'number' && createdAtMs >= USAGE_BILLING_LAUNCHED_AT
    ? 'usage'
    : 'legacy';
}

/**
 * When a user document was born, for `resolveBillingModel`: its server
 * `createTime`, and for a document that does not exist yet, now.
 *
 * A signed-in user with no document is an account seconds old: sign-in
 * finishes before the browser's first profile write lands. Whenever that
 * document is written its `createTime` will be no earlier than this moment, so
 * "now" is the earliest birth it can have. Passing null instead read a
 * brand-new account as `legacy`: on 2026-11-19 a sign-up arriving from a
 * "Start Pro" link was refused at checkout with `pro_not_available`, one
 * second after signing in and three before their document existed (#3097).
 */
export function userDocBirthMs(
  snapshot: { exists: boolean; createTime?: { toMillis(): number } | null },
  nowMs: number = Date.now()
): number | null {
  if (!snapshot.exists) return nowMs;
  return snapshot.createTime ? snapshot.createTime.toMillis() : null;
}

export async function getBillingModel(userId: string): Promise<BillingModel> {
  try {
    const adminDb = getAdminDb();
    const snapshot = await adminDb.collection('users').doc(userId).get();
    return resolveBillingModel(snapshot.data()?.billingModel, userDocBirthMs(snapshot));
  } catch (error) {
    // Never throw. Callers include `/api/user/subscription`, where every other
    // read already swallows its own failures and degrades — this was the one
    // call that could take the whole endpoint to a 500, and the subscription
    // context throws on any non-OK response, so the entire app shell fails to
    // load behind it.
    //
    // `legacy` is the safe answer: it means "the allowance is a wall", so a
    // read failure refuses an over-allowance connection rather than opening a
    // checkout for someone whose billing model we could not confirm.
    await reportServerError(error, 'billing.get_billing_model', { distinctId: userId });
    return 'legacy';
  }
}

/** True when the account allowance is a price boundary rather than a wall. */
export function isUsageBilled(model: BillingModel): boolean {
  return model === 'usage';
}
