import { Timestamp, type Transaction } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { EVENTS } from '@/lib/events';
import { captureServer } from '@/lib/server-analytics';
import { reportServerError } from '@/lib/server-error-reporting';
import { resolveBillingModel, userDocBirthMs } from './billing-model';
import { PLANS, hasPaidPro, lifetimeCodesOf, lifetimePlanOf, publicPlanId, trialEnd, type LifetimePlan } from './entitlements';
import { enforcePlanAccountLimit } from './pro-subscription';
import { APPSUMO_CODES, MAX_CODES_PER_REQUEST, appsumoCodeId, generateAppsumoCode, normalizeAppsumoCode } from './appsumo-codes';

/**
 * AppSumo codes in Firestore (#2878): making them, redeeming one on
 * /appsumo, and taking refunded ones back.
 *
 * `appsumo_codes/<sha256>` holds each code's state, never the code:
 * `status` (`unused`, `redeemed`, `refunded`), `batch`, and who redeemed it
 * and when. The account that redeems a code keeps its id in
 * `users/<uid>.appsumoCodes`; how many it holds is its lifetime plan
 * (`lifetimePlanOf`: one Pro, two Business, three Scale, four Agency). Both change in one
 * transaction, so a code is never on two accounts, and one account never
 * holds more than `PLANS.lifetime.maxCodes`.
 */

type Json = Record<string, unknown>;

export type CodeStatus = 'unused' | 'redeemed' | 'refunded';

/**
 * Why a code was not redeemed, each with its own message on /appsumo:
 *   - `invalid`: not a code, or not one Antwork made;
 *   - `used`: redeemed by another account;
 *   - `already_yours`: already on this account;
 *   - `refunded`: AppSumo refunded it;
 *   - `limit_reached`: this account already holds the most codes that stack;
 *   - `has_subscription`: a subscription is still billing this account.
 */
export type RedeemRefusal = 'invalid' | 'used' | 'already_yours' | 'refunded' | 'limit_reached' | 'has_subscription';

export class AppsumoRedeemError extends Error {
  constructor(readonly reason: RedeemRefusal) {
    super(`AppSumo code not redeemed: ${reason}`);
    this.name = 'AppsumoRedeemError';
  }
}

function batchLabel(raw: unknown, nowMs: number): string {
  const label = typeof raw === 'string' ? raw.trim().replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 40) : '';
  return label || `batch-${new Date(nowMs).toISOString().slice(0, 10)}`;
}

/**
 * Make `count` new codes (1 to 10,000) and store their hashes as unused.
 * Returns the codes, the only time they exist outside the file AppSumo gets.
 * `create`, never `set`: a code that already exists fails the batch rather
 * than resetting a redeemed one.
 */
export async function createAppsumoCodes(count: number, batch: unknown, nowMs: number = Date.now()): Promise<string[]> {
  if (!Number.isInteger(count) || count < 1 || count > MAX_CODES_PER_REQUEST) {
    throw new RangeError(`count must be 1 to ${MAX_CODES_PER_REQUEST}`);
  }
  const label = batchLabel(batch, nowMs);
  const codes = new Set<string>();
  while (codes.size < count) codes.add(generateAppsumoCode());
  const list = [...codes];
  const db = getAdminDb();
  const createdAt = Timestamp.fromMillis(nowMs);
  for (let i = 0; i < list.length; i += 400) {
    const writes = db.batch();
    for (const code of list.slice(i, i + 400)) {
      writes.create(db.collection(APPSUMO_CODES).doc(appsumoCodeId(code)!), { status: 'unused', batch: label, createdAt });
    }
    await writes.commit();
  }
  return list;
}

function heldCodes(user: Json | undefined): string[] {
  const codes = user?.appsumoCodes;
  return Array.isArray(codes) ? codes.filter((c): c is string => typeof c === 'string' && c !== '') : [];
}

/**
 * Redeem one code for `userId`, raising their lifetime plan by one tier.
 *
 * It replaces the signup trial: the trial ends now (`proTrialEndsAt`), so a
 * refund later drops the account to Free, not back into what was left of
 * it. An account still on per-account pricing moves onto the plans, unless
 * an account subscription is billing it; a paid plan that is not already
 * ending is refused too, so nobody pays twice for the same plan.
 *
 * Then the plan's account limit is applied, which restores accounts paused
 * above an earlier limit, and the person gets `plan_source = appsumo`.
 */
export async function redeemAppsumoCode(
  userId: string,
  rawCode: unknown,
  nowMs: number = Date.now()
): Promise<{ plan: LifetimePlan; codes: number }> {
  const id = appsumoCodeId(rawCode);
  if (!id) throw new AppsumoRedeemError('invalid');
  const db = getAdminDb();
  const codeRef = db.collection(APPSUMO_CODES).doc(id);
  const userRef = db.collection('users').doc(userId);

  const result = await db.runTransaction(async (tx: Transaction) => {
    const [codeSnap, userSnap] = await Promise.all([tx.get(codeRef), tx.get(userRef)]);
    const code = codeSnap.data();
    if (!codeSnap.exists || !code) throw new AppsumoRedeemError('invalid');
    if (code.status === 'refunded') throw new AppsumoRedeemError('refunded');
    if (code.status === 'redeemed') {
      throw new AppsumoRedeemError(code.redeemedBy === userId ? 'already_yours' : 'used');
    }

    const user = userSnap.data();
    const birthMs = userDocBirthMs(userSnap, nowMs);
    const onPlans = resolveBillingModel(user?.billingModel, birthMs) === 'plans';
    if (!onPlans && typeof user?.accountSubscriptionId === 'string' && user.accountSubscriptionId) {
      throw new AppsumoRedeemError('has_subscription');
    }
    if (hasPaidPro(user) && user?.proCancelAtPeriodEnd !== true) throw new AppsumoRedeemError('has_subscription');

    const held = heldCodes(user);
    if (held.includes(id)) throw new AppsumoRedeemError('already_yours');
    if (lifetimeCodesOf(user) >= PLANS.lifetime.maxCodes) throw new AppsumoRedeemError('limit_reached');

    const now = Timestamp.fromMillis(nowMs);
    const patch: Json = { appsumoCodes: [...held, id] };
    if (!user?.lifetimeSince) patch.lifetimeSince = now;
    if (!onPlans) patch.billingModel = 'plans';
    const end = trialEnd(user, onPlans ? birthMs : null);
    if (end === null || end > nowMs) patch.proTrialEndsAt = now;

    tx.update(codeRef, { status: 'redeemed', redeemedBy: userId, redeemedAt: now });
    if (userSnap.exists) tx.update(userRef, patch);
    else tx.set(userRef, patch, { merge: true });

    const after = { ...user, ...patch };
    return { plan: lifetimePlanOf(after) as LifetimePlan, codes: lifetimeCodesOf(after) };
  });

  await settleAccounts(userId, 'appsumo.redeem_enforce_limit');
  const plan = publicPlanId(result.plan);
  await captureServer(
    userId,
    EVENTS.LIFETIME_CODE_REDEEMED,
    { plan, codes: result.codes },
    { set: { plan_source: 'appsumo', lifetime_plan: plan, lifetime_codes: result.codes } }
  );
  return result;
}

/** Pause or restore accounts for the plan just changed. The plan change stands if this fails. */
async function settleAccounts(userId: string, scope: string): Promise<void> {
  try {
    await enforcePlanAccountLimit(userId);
  } catch (error) {
    await reportServerError(error, scope, { distinctId: userId });
  }
}

/**
 * What a refund did to one code:
 *   - `refunded`: it was redeemed, and the account dropped one tier (`plan`
 *     is the plan after it: `free` from the last code);
 *   - `voided`: nobody had redeemed it, and now nobody can;
 *   - `already_refunded`: an earlier run took it back;
 *   - `unknown`: Antwork never made it;
 *   - `invalid`: not a code.
 */
export type RefundOutcome = 'refunded' | 'voided' | 'already_refunded' | 'unknown' | 'invalid';

export interface RefundResult {
  code: string;
  outcome: RefundOutcome;
  userId?: string;
  plan?: string;
}

/**
 * Take back the codes AppSumo refunded (its list of deleted codes), one
 * transaction each, so a run stopped halfway can simply be run again. A
 * redeemed code leaves its account, which drops one tier, or to Free from
 * the last code. Nothing else on the account changes: workspaces, posts and
 * media stay, and accounts above the new limit are paused, not removed.
 */
export async function refundAppsumoCodes(rawCodes: unknown[], nowMs: number = Date.now()): Promise<RefundResult[]> {
  const results: RefundResult[] = [];
  for (const raw of rawCodes) results.push(await refundOne(raw, nowMs));
  return results;
}

async function refundOne(raw: unknown, nowMs: number): Promise<RefundResult> {
  const code = normalizeAppsumoCode(raw);
  const id = appsumoCodeId(code);
  if (!code || !id) return { code: typeof raw === 'string' ? raw.slice(0, 64) : '', outcome: 'invalid' };
  const db = getAdminDb();
  const codeRef = db.collection(APPSUMO_CODES).doc(id);
  const now = Timestamp.fromMillis(nowMs);

  const result = await db.runTransaction(async (tx: Transaction): Promise<RefundResult & { codes?: number; userExists?: boolean }> => {
    const codeSnap = await tx.get(codeRef);
    const doc = codeSnap.data();
    if (!codeSnap.exists || !doc) return { code, outcome: 'unknown' };
    if (doc.status === 'refunded') return { code, outcome: 'already_refunded' };
    if (doc.status !== 'redeemed' || typeof doc.redeemedBy !== 'string') {
      tx.update(codeRef, { status: 'refunded', refundedAt: now });
      return { code, outcome: 'voided' };
    }
    const userId = doc.redeemedBy;
    const userRef = db.collection('users').doc(userId);
    const userSnap = await tx.get(userRef);
    const user = userSnap.data();
    const held = heldCodes(user).filter((c) => c !== id);
    tx.update(codeRef, { status: 'refunded', refundedAt: now });
    if (userSnap.exists) tx.update(userRef, { appsumoCodes: held });
    const plan = lifetimePlanOf({ appsumoCodes: held });
    return {
      code,
      outcome: 'refunded',
      userId,
      plan: plan ? publicPlanId(plan) : 'free',
      codes: lifetimeCodesOf({ appsumoCodes: held }),
      userExists: userSnap.exists,
    };
  });

  const { codes, userExists, ...answer } = result;
  if (answer.outcome === 'refunded' && answer.userId && userExists) {
    await settleAccounts(answer.userId, 'appsumo.refund_enforce_limit');
    await captureServer(
      answer.userId,
      EVENTS.LIFETIME_CODE_REFUNDED,
      { plan: answer.plan, codes },
      codes
        ? { set: { lifetime_plan: answer.plan, lifetime_codes: codes } }
        : { unset: ['plan_source', 'lifetime_plan', 'lifetime_codes'] }
    );
  }
  return answer;
}
