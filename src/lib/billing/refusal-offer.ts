import { getAdminDb } from '@/lib/firebase-admin';
import { billingContext } from './billing-context';
import { resolveBillingModel } from './billing-model';
import type { PaidPlan } from './entitlements';
import { buildOfferFacts, offerLine, type OfferFacts } from './offer-facts';

/**
 * Codes whose way forward is not a new plan: X credits are bought on the plan
 * page, and the fair-use ceiling only reaches people already paying.
 */
const NO_OFFER = new Set(['x_link_credits_needed', 'x_fair_use_reached']);

/** The offer the billing owner of `workspaceId` can take now, priced for `plan`; null for payers, comps and errors. */
export async function workspaceOwnerOffer(
  workspaceId: string,
  plan: PaidPlan = 'builder',
  ref = 'mcp_limit'
): Promise<OfferFacts | null> {
  try {
    const db = getAdminDb();
    const ownerId = (await db.collection('workspaces').doc(workspaceId).get()).data()?.ownerId;
    if (typeof ownerId !== 'string' || !ownerId) return null;
    return await readUserOffer(ownerId, plan, ref);
  } catch {
    // error-reporting: log-only — the offer is an extra line on a refusal the
    // user already gets in full; without it they still have the upgrade link.
    return null;
  }
}

/** The offer `userId` can take now, priced for `plan`; null for payers, comps and errors. */
export async function userOffer(userId: string, plan: PaidPlan = 'builder', ref = 'mcp_limit'): Promise<OfferFacts | null> {
  try {
    return await readUserOffer(userId, plan, ref);
  } catch {
    // error-reporting: log-only — the offer is an extra line on a refusal the
    // user already gets in full; without it they still have the upgrade link.
    return null;
  }
}

async function readUserOffer(userId: string, plan: PaidPlan, ref: string): Promise<OfferFacts | null> {
  const snap = await getAdminDb().collection('users').doc(userId).get();
  const user = snap.data();
  if (!user) return null;
  const createdAtMs = snap.createTime ? snap.createTime.toMillis() : null;
  if (resolveBillingModel(user.billingModel, createdAtMs) !== 'plans') return null;
  const active = billingContext(user, Date.now(), createdAtMs).activeOffer;
  return active ? buildOfferFacts(active, plan, ref) : null;
}

/**
 * A plan-limit refusal with the reader's yearly offer added: one sentence at
 * the end of `userMessage` (the part a model relays) and the `offer` object.
 * Unchanged when there is no offer, no upgrade in the message (the largest
 * plan's storage answer), or the way forward is not a plan.
 */
export function addOffer<T extends { userMessage?: string; upgradeUrl?: string; error?: string }>(
  payload: T,
  offer: OfferFacts | null
): T | (T & { offer: OfferFacts }) {
  if (!offer || !payload.userMessage || !payload.upgradeUrl) return payload;
  if (payload.error && NO_OFFER.has(payload.error)) return payload;
  if (!payload.userMessage.includes(payload.upgradeUrl)) return payload;
  return { ...payload, userMessage: `${payload.userMessage} ${offerLine(offer)}`, offer };
}

/** `addOffer` for a refusal about `workspaceId`, looking the offer up. */
export async function withWorkspaceOffer<T extends { userMessage?: string; upgradeUrl?: string; error?: string }>(
  payload: T,
  workspaceId: string | null | undefined,
  plan: PaidPlan = 'builder'
): Promise<T | (T & { offer: OfferFacts })> {
  if (!workspaceId || !payload.userMessage || !payload.upgradeUrl) return payload;
  if (payload.error && NO_OFFER.has(payload.error)) return payload;
  return addOffer(payload, await workspaceOwnerOffer(workspaceId, plan));
}
