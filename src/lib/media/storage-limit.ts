import { AggregateField } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { reportServerError } from '@/lib/server-error-reporting';
import { workspaceBillingOwner } from '@/lib/workspace-access';
import { resolveBillingModel } from '@/lib/billing/billing-model';
import {
  PAID_PLAN_NAMES,
  isPaidPlan,
  resolvePlanEntitlements,
  type PaidPlan,
  type PlanTier,
} from '@/lib/billing/entitlements';
import { billingHref, recommendedPlan } from '@/lib/billing/billing-link';
import { limitReply } from '@/lib/billing/limit-reply';
import { MEDIA_COLLECTION } from './library';
import { formatStorageGb, gbToBytes } from './storage-format';

/**
 * The media storage limit: `mediaStorageGb` per plan (`plans.json`), counted
 * per BILLING OWNER, the workspace owner who pays, summed over every active
 * workspace they own. During a trial the trial plan's limit applies.
 *
 * Why it exists: storage is the one cost that grows with time rather than
 * with use. GCS in europe-west1 is about $0.02 per GB-month stored and $0.12
 * per GB served. Free 1 GB and Pro 10 GB are sized for a social media library,
 * and close the door on a library used as free video hosting.
 *
 * MEASURED, NOT COUNTED. Usage is one `sum('size')` aggregation over the
 * owner's `media` docs (`workspaceId in [...]`, 30 ids per query), billed at
 * one read per 1,000 index entries, so a check costs about as much as reading
 * one document. A running counter on the user doc would be cheaper still, but
 * it is a second copy of the library's size that every writer and deleter
 * (web, MCP, API, the agent's upload endpoint) would have to keep in step,
 * and it would drift. The sum cannot drift: deleting a library doc frees its
 * bytes the moment it is gone, on any surface.
 *
 * A doc without a numeric `size` counts as 0: `sum()` skips it. Every upload
 * path records `size` (the web register, `ingestUrl`, the agent's
 * `PUT /uploads` and `add_media(file=…)`), so only files from before sizes
 * were recorded everywhere go uncounted, and nothing is backfilled.
 *
 * Only an upload is refused, and only before the file is stored. Nothing
 * stored is ever deleted, and publishing what is already in the library keeps
 * working over the limit.
 *
 * Only the `plans` billing model has a limit; `legacy` and `usage` users and
 * comps have none, as with every other plan limit. Fails open: a read failure
 * letting one upload through is cheaper than refusing a payer's.
 */

export const STORAGE_LIMIT_CODE = 'storage_limit_reached' as const;

/** Firestore's cap on the values of one `in` filter. */
const IN_LIMIT = 30;

/** Bytes recorded on the library docs of these workspaces. */
export async function mediaBytesInWorkspaces(workspaceIds: string[]): Promise<number> {
  const ids = Array.from(new Set(workspaceIds.filter(Boolean)));
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += IN_LIMIT) chunks.push(ids.slice(i, i + IN_LIMIT));
  const sums = await Promise.all(
    chunks.map(async (chunk) => {
      const snap = await getAdminDb()
        .collection(MEDIA_COLLECTION)
        .where('workspaceId', 'in', chunk)
        .aggregate({ bytes: AggregateField.sum('size') })
        .get();
      const bytes = snap.data().bytes;
      return typeof bytes === 'number' && Number.isFinite(bytes) ? bytes : 0;
    })
  );
  return sums.reduce((a, b) => a + b, 0);
}

/** The active workspaces `ownerId` owns. */
export async function ownedWorkspaceIds(ownerId: string): Promise<string[]> {
  const snap = await getAdminDb()
    .collection('workspaces')
    .where('ownerId', '==', ownerId)
    .where('isActive', '==', true)
    .select()
    .get();
  return snap.docs.map((d) => d.id);
}

/** An owner's storage: what is used, what the plan allows (`null` = no limit). */
export interface MediaStorage {
  usedBytes: number;
  limitBytes: number | null;
  limitGb: number | null;
  /** The plan tier, or `null` off the plans model. */
  tier: PlanTier | null;
  trialPlan: PaidPlan | null;
}

interface OwnerLimit {
  limitGb: number | null;
  tier: PlanTier | null;
  trialPlan: PaidPlan | null;
}

async function ownerLimit(ownerId: string): Promise<OwnerLimit> {
  const snap = await getAdminDb().collection('users').doc(ownerId).get();
  const data = snap.data();
  const createdAtMs = snap.createTime ? snap.createTime.toMillis() : null;
  if (resolveBillingModel(data?.billingModel, createdAtMs) !== 'plans') {
    return { limitGb: null, tier: null, trialPlan: null };
  }
  const entitlements = resolvePlanEntitlements(data, Date.now(), createdAtMs);
  return { limitGb: entitlements.mediaStorageGb, tier: entitlements.tier, trialPlan: entitlements.trialPlan };
}

/**
 * The storage of the owner who pays for `workspaceId`. `measure: false` skips
 * the sum when there is no limit to check it against (the upload checks);
 * the media page and `/billing` always measure.
 */
export async function workspaceOwnerStorage(
  workspaceId: string,
  actorId: string,
  options: { measure?: boolean } = {}
): Promise<MediaStorage & { ownerId: string }> {
  const ownerId = await workspaceBillingOwner(workspaceId, actorId);
  const limit = await ownerLimit(ownerId);
  const measure = options.measure ?? true;
  const usedBytes =
    measure || limit.limitGb !== null
      ? await mediaBytesInWorkspaces([workspaceId, ...(await ownedWorkspaceIds(ownerId))])
      : 0;
  return {
    ownerId,
    usedBytes,
    limitBytes: limit.limitGb === null ? null : gbToBytes(limit.limitGb),
    ...limit,
  };
}

/** The plan name a refusal says: the paid plan, the trial's plan, or Free. */
function planName(tier: PlanTier | null, trialPlan: PaidPlan | null): string {
  if (tier === 'trial') return PAID_PLAN_NAMES[trialPlan ?? 'builder'];
  return isPaidPlan(tier) ? PAID_PLAN_NAMES[tier] : 'Free';
}

/** Why an upload was refused, in every shape a surface answers with. */
export interface StorageRefusal {
  code: typeof STORAGE_LIMIT_CODE;
  /** For a person or a log: what happened and what to do. */
  message: string;
  /** For an AI to relay as written (`limitReply('storage')`). */
  userMessage: string;
  /** The absolute plan page link an AI hands over. */
  upgradeUrl: string;
  /** The in-app plan page link, with the next plan up and the reason. */
  upgradeHref: string;
  nextPlan: PaidPlan;
  /** On Agency (paid or trial): no plan holds more, so there is no upgrade to offer. */
  topPlan: boolean;
  usedBytes: number;
  limitBytes: number;
  incomingBytes: number;
}

export type StorageCheck = { ok: true } | { ok: false; refusal: StorageRefusal };

/**
 * Whether `incomingBytes` more fit in the storage of the owner who pays for
 * `workspaceId`. An unknown size (0) is refused only when the library is
 * already full. Call it before anything is stored.
 */
export async function checkMediaStorage(input: {
  workspaceId: string;
  actorId: string;
  incomingBytes: number;
  /**
   * `workspaceOwnerStorage(workspaceId, actorId, { measure: false })` started
   * earlier, so its reads overlap other work (a link's download); its failure
   * is reported here, as one from this call would be.
   */
  storage?: Promise<MediaStorage>;
}): Promise<StorageCheck> {
  const incomingBytes = Number.isFinite(input.incomingBytes) && input.incomingBytes > 0 ? input.incomingBytes : 0;
  let storage: MediaStorage;
  try {
    storage = await (input.storage ?? workspaceOwnerStorage(input.workspaceId, input.actorId, { measure: false }));
  } catch (error) {
    await reportServerError(error, 'media.storage_limit_check', {
      distinctId: input.actorId,
      workspaceId: input.workspaceId,
    });
    return { ok: true };
  }
  const { usedBytes, limitBytes, limitGb, tier, trialPlan } = storage;
  if (limitBytes === null || limitGb === null) return { ok: true };
  const over = incomingBytes > 0 ? usedBytes + incomingBytes > limitBytes : usedBytes >= limitBytes;
  if (!over) return { ok: true };

  const plan = planName(tier, trialPlan);
  const nextPlan = recommendedPlan('storage_limit', 0, tier, trialPlan);
  const topPlan = (tier === 'trial' ? trialPlan : tier) === 'agency';
  const reply = limitReply('storage', { limit: limitGb, plan, topPlan, nextPlan, workspaceId: input.workspaceId });
  return {
    ok: false,
    refusal: {
      code: STORAGE_LIMIT_CODE,
      message:
        (incomingBytes > 0
          ? `This file would take media storage past the ${limitGb} GB included in the ${plan} plan ` +
            `(${formatStorageGb(usedBytes)} GB used across all the owner's workspaces). `
          : `The ${limitGb} GB of media storage included in the ${plan} plan is full ` +
            `(${formatStorageGb(usedBytes)} GB used across all the owner's workspaces). `) +
        (topPlan
          ? `Nothing stored is affected. ${plan} is the largest plan: delete files that are no longer needed from the media library to make room.`
          : 'Nothing stored is affected. Delete files that are no longer needed from the media library, or upgrade for more.'),
      userMessage: reply.userMessage,
      upgradeUrl: reply.upgradeUrl,
      upgradeHref: billingHref({ plan: nextPlan, reason: 'storage_limit', workspaceId: input.workspaceId }),
      nextPlan,
      topPlan,
      usedBytes,
      limitBytes,
      incomingBytes,
    },
  };
}

/**
 * The refusal as an internal route answers the agent: the machine code in
 * `error` (so `nextjs_client` raises `InternalRefusal`), the sentence to relay
 * and the link, as `limitReply` shapes every plan limit for a model.
 */
export function storageRefusalForAgent(refusal: StorageRefusal) {
  return {
    error: refusal.code,
    message: `${limitReply('storage', { topPlan: refusal.topPlan }).instruction} ${refusal.message}`,
    userMessage: refusal.userMessage,
    upgradeUrl: refusal.upgradeUrl,
    usedBytes: refusal.usedBytes,
    limitBytes: refusal.limitBytes,
  };
}

/**
 * The refusal as the web app's routes answer the browser: prose in `error`,
 * the code in `code` (what `apiResponseError` reads), and where to upgrade.
 */
export function storageRefusalForWeb(refusal: StorageRefusal) {
  return {
    error: refusal.message,
    code: refusal.code,
    upgradeHref: refusal.upgradeHref,
    nextPlan: refusal.nextPlan,
    ...(refusal.topPlan ? { topPlan: true } : {}),
    usedBytes: refusal.usedBytes,
    limitBytes: refusal.limitBytes,
  };
}
