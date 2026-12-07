import { getAdminDb } from '@/lib/firebase-admin';
import { parsePostingSettings } from '@/lib/posts/posting-settings';
import { pyGet, pythonIsoformat } from '@/lib/mcp/python-format';
import { getPostQuotaSnapshot, getWorkspaceQuota } from '@/lib/quota-helpers';
import { resolveBillingModel } from '@/lib/billing/billing-model';
import { publicPlanId, resolvePlanEntitlements } from '@/lib/billing/entitlements';
import { billingContext } from '@/lib/billing/billing-context';
import { isBillingOff } from '@/lib/billing/billing-off';
import { trialNotice } from '@/lib/billing/trial-notice';
import { platformHold, platformHoldPayload } from '@/lib/socials/platform-hold';
import { youtubeChannelUrl } from '@/lib/platforms/display-handle';
import { recentConnectAttempts, type ConnectAttemptSummary } from '@/lib/socials/connect-attempts';

/**
 * MCP's workspace reads: `list_workspaces` and `list_social_accounts`, behind
 * the internal `user/[userId]/workspaces` and `workspace/[id]/social-accounts`
 * routes.
 *
 * A port of the agent's `_fetch_user_workspaces` / `get_user_default_workspace_id`
 * (`app/mcp/context.py`), `_account_summary` (`server.py`),
 * `get_workspace_social_accounts` (`firestore/social_accounts.py`) and
 * `get_follower_summaries` / `summarise_followers` (`firestore/account_metrics.py`),
 * kept to their exact output (`test/fixtures/workspace-reads-contract.json`).
 *
 * The agent keeps what is MCP-layer: resolving the active workspace, signing
 * avatar URLs, minting the reauth links, and its connection stamps.
 */

type Doc = Record<string, unknown>;

/** `data.get(key, "") or ""`. */
const orEmpty = (data: Doc, key: string): unknown => pyGet(data, key, '') || '';

/** The workspaces the user is a member of, as `_fetch_user_workspaces` returns them. */
export async function memberWorkspacesForAgent(userId: string): Promise<Doc[]> {
  const snap = await getAdminDb().collection('workspaces').where('members', 'array-contains', userId).get();
  const out: Doc[] = [];
  for (const doc of snap.docs) {
    const data = (doc.data() ?? {}) as Doc;
    // Soft-deleted: isActive false AND deletedAt set.
    if (data.isActive === false && data.deletedAt !== null && data.deletedAt !== undefined) continue;
    out.push({
      id: doc.id,
      name: pyGet(data, 'name', ''),
      ownerId: pyGet(data, 'ownerId', ''),
      logoUrl: orEmpty(data, 'logoUrl'),
      website: orEmpty(data, 'website'),
    });
  }
  return out;
}

/** `list_workspaces`' `account` block: profile fields, then the plan's quota when it can be read. */
async function accountSummary(
  userId: string,
  user: Doc,
  createdAtMs: number | null,
  /** The workspace whose Settings the plan links open (Plan & billing), or null for `/billing`. */
  billingWorkspaceId: string | null
): Promise<Doc> {
  const account: Doc = {
    userId,
    email: pyGet(user, 'email', ''),
    displayName: pyGet(user, 'displayName', ''),
    plan: pyGet(user, 'plan', ''),
    subscriptionStatus: pyGet(user, 'subscriptionStatus', ''),
  };
  // Under plans the stored `plan` is the legacy field (`free` for everyone), so
  // an Agency payer read as free to their AI. The tier comes from the same
  // resolver the billing page uses, as its public id (`publicPlanId`).
  if (resolveBillingModel(user.billingModel, createdAtMs) === 'plans') {
    const entitlements = resolvePlanEntitlements(user, Date.now(), createdAtMs);
    account.plan = publicPlanId(entitlements.tier);
    // Given, not paid for: the AI must not suggest upgrading or cancelling.
    if (entitlements.comped) account.comped = true;
    if (entitlements.tier === 'trial' && entitlements.trialPlan) {
      account.trialPlan = publicPlanId(entitlements.trialPlan);
      account.trialEndsAt = new Date(entitlements.trialEndsAt as number).toISOString();
    }
    // The plan page, the founding offer, what ends when, what is scheduled.
    // None of it exists while billing is off (`billing-off.ts`).
    if (!isBillingOff()) account.billing = billingContext(user, Date.now(), createdAtMs, billingWorkspaceId);
    // The trial's end, to tell the user once (`trial-notice.ts`).
    try {
      const notice = await trialNotice(userId, user, Date.now(), createdAtMs, billingWorkspaceId);
      if (notice) account.trialNotice = notice;
    } catch (error) {
      // error-reporting: log-only — advisory, as the quota below; the emails
      // and the refusals still say it.
      console.warn('[agent-workspace-reads] trial notice failed:', error instanceof Error ? error.message : error);
    }
  }
  let quota: Awaited<ReturnType<typeof getPostQuotaSnapshot>>;
  let workspaces: Awaited<ReturnType<typeof getWorkspaceQuota>>;
  try {
    [quota, workspaces] = await Promise.all([getPostQuotaSnapshot(userId), getWorkspaceQuota(userId)]);
  } catch (error) {
    // error-reporting: log-only — advisory data, as in the agent; enforcement
    // does not depend on it, and the account block stands without it.
    console.warn('[agent-workspace-reads] quota lookup failed:', error instanceof Error ? error.message : error);
    return account;
  }
  const posts: Doc = {
    used: quota.used,
    limit: quota.limit,
    remaining: quota.remaining,
    cycleEnd: quota.cycle.end.toISOString(),
    unlimited: quota.limit === null,
  };
  if (quota.indexUnavailable) posts.usageUnavailable = true;
  account.quota = {
    posts,
    workspaces: {
      used: workspaces.used,
      limit: workspaces.limit,
      remaining: workspaces.remaining,
      unlimited: workspaces.limit === null,
    },
  };
  return account;
}

/**
 * The workspace a plan link opens Settings in: the default when the user is
 * still a member of it, else the first one they own, else the first they are
 * in. Null without any, and the link stays `/billing`, which redirects.
 */
function billingWorkspaceFor(userId: string, workspaces: Doc[], defaultWorkspaceId: string | null): string | null {
  if (defaultWorkspaceId && workspaces.some((w) => w.id === defaultWorkspaceId)) return defaultWorkspaceId;
  const owned = workspaces.find((w) => w.ownerId === userId);
  const first = owned ?? workspaces[0];
  return first ? String(first.id) : null;
}

/**
 * `list_workspaces`' reads in one call: the member workspaces, the persisted
 * default, and the account block. One read of the user document serves the
 * default and the profile (the agent read it twice).
 */
export async function listWorkspacesForAgent(userId: string): Promise<{
  workspaces: Doc[];
  defaultWorkspaceId: string | null;
  account: Doc;
}> {
  const [workspaces, userSnap] = await Promise.all([
    memberWorkspacesForAgent(userId),
    getAdminDb()
      .collection('users')
      .doc(userId)
      .get()
      .catch((error: unknown) => {
        // error-reporting: log-only — advisory profile data; the workspace list
        // is the answer and is complete without it.
        console.warn('[agent-workspace-reads] profile read failed:', error instanceof Error ? error.message : error);
        return null;
      }),
  ]);
  const user = userSnap && userSnap.exists ? ((userSnap.data() ?? {}) as Doc) : {};
  const stored = user.defaultWorkspaceId;
  const defaultWorkspaceId = typeof stored === 'string' && stored ? stored : null;
  return {
    workspaces,
    defaultWorkspaceId,
    account: await accountSummary(
      userId,
      user,
      userSnap?.createTime ? userSnap.createTime.toMillis() : null,
      billingWorkspaceFor(userId, workspaces, defaultWorkspaceId)
    ),
  };
}

/** The workspace's active accounts, as `get_workspace_social_accounts` returns them, avatars unsigned. */
export async function workspaceSocialAccountsForAgent(workspaceId: string): Promise<Doc[]> {
  const snap = await getAdminDb()
    .collection('social_accounts')
    .where('workspaceId', '==', workspaceId)
    .where('isActive', '==', true)
    .get();
  return snap.docs.map((doc) => {
    const data = (doc.data() ?? {}) as Doc;
    const posting = parsePostingSettings(data.posting);
    // A platform holding a working connection (`platform-hold.ts`): its posts
    // fail for a reason reconnecting does not fix, named once on the account.
    const hold = platformHold(data);
    const channelUrl = youtubeChannelUrl(data);
    return {
      id: doc.id,
      platform: pyGet(data, 'platform', ''),
      accountName: pyGet(data, 'accountName', ''),
      accountHandle: pyGet(data, 'accountHandle', ''),
      accountType: pyGet(data, 'accountType', 'personal'),
      profileImageUrl: pyGet(data, 'profileImageUrl', ''),
      tokenHealthStatus: pyGet(data, 'tokenHealthStatus', 'healthy'),
      expiresAt: pythonIsoformat(data.expiresAt),
      connectedAt: pythonIsoformat(data.connectedAt),
      // Which channel this is, for a Google login holding several (brand accounts).
      ...(channelUrl ? { channelUrl } : {}),
      // The owner's own posting rules, only when set (`posting-settings.ts`).
      ...(posting ? { posting } : {}),
      ...(hold ? { platformHold: platformHoldPayload(hold) } : {}),
    };
  });
}

// ---------------------------------------------------------------------------
// Followers, from `account_metric_snapshots` (written by the daily rollup).
// ---------------------------------------------------------------------------

const FOLLOWER_SNAPSHOTS = 'account_metric_snapshots';
/** The first few docs either end of the window: enough to step over a refused day. */
const EDGE_DOCS = 3;
const SUMMARY_TTL_MS = 3_600_000;
const summaryCache = new Map<string, { at: number; summary: Doc }>();

/** Tests only. */
export function resetFollowerSummaryCache(): void {
  summaryCache.clear();
}

const measured = (doc: Doc) => doc.state === 'measured' && Number.isInteger(doc.followers);

/** Python `summarise_followers`: the current count and the net change over the window, from its two edges. */
function summariseFollowers(newestFirst: Doc[], oldestFirst: Doc[]): Doc {
  const latest = newestFirst.find(measured);
  if (!latest) {
    const last = newestFirst[0];
    return {
      count: null,
      state: (last && last.state) || 'not_collected',
      ...(last && last.reason ? { reason: last.reason } : {}),
    };
  }
  const first = oldestFirst.find(measured);
  const out: Doc = { count: latest.followers, asOf: latest.date ?? null };
  if (first && first.date !== latest.date) {
    out.change = (latest.followers as number) - (first.followers as number);
    out.changeSince = first.date ?? null;
  } else {
    out.change = null;
  }
  if (latest.approximate) out.approximate = true;
  return out;
}

/**
 * Per account: followers now and the change over the trailing `days`.
 * Two small queries per account (accountId + date indexes), at most
 * `EDGE_DOCS` reads each, cached for an hour, as in the agent.
 */
export async function followerSummariesForAgent(accountIds: string[], days = 30): Promise<Record<string, Doc>> {
  if (!accountIds.length) return {};
  const start = new Date(Date.now() - (days - 1) * 86_400_000).toISOString().slice(0, 10);
  const db = getAdminDb();
  const entries = await Promise.all(
    accountIds.map(async (accountId) => {
      const key = `${accountId}:${start}`;
      const hit = summaryCache.get(key);
      if (hit && Date.now() - hit.at < SUMMARY_TTL_MS) return [accountId, hit.summary] as const;
      const base = db.collection(FOLLOWER_SNAPSHOTS).where('accountId', '==', accountId).where('date', '>=', start);
      const newest = (await base.orderBy('date', 'desc').limit(EDGE_DOCS).get()).docs.map((d) => (d.data() ?? {}) as Doc);
      const oldest = newest.some(measured)
        ? (await base.orderBy('date', 'asc').limit(EDGE_DOCS).get()).docs.map((d) => (d.data() ?? {}) as Doc)
        : [];
      const summary = summariseFollowers(newest, oldest);
      summaryCache.set(key, { at: Date.now(), summary });
      return [accountId, summary] as const;
    }),
  );
  return Object.fromEntries(entries);
}

/**
 * `list_social_accounts`' reads in one call: the active accounts, their
 * follower summaries, and how the last day's connect attempts ended
 * (`connectAttempts`, only when there were any). A failed follower read leaves
 * `followers` empty: it is enrichment, and the account list stands without it.
 */
/**
 * The workspace's accounts paused above the owner's plan limit
 * (`pausedAccountBillingFields`): connected, not publishing. The owner picks
 * which stay active on Connections (`choose-active-accounts.ts`).
 */
export async function pausedSocialAccountsForAgent(workspaceId: string): Promise<Doc[]> {
  const snap = await getAdminDb()
    .collection('social_accounts')
    .where('workspaceId', '==', workspaceId)
    .where('billingState', '==', 'paused')
    .get();
  return snap.docs.map((doc) => {
    const data = (doc.data() ?? {}) as Doc;
    return {
      id: doc.id,
      platform: pyGet(data, 'platform', ''),
      accountName: pyGet(data, 'accountName', ''),
      accountHandle: pyGet(data, 'accountHandle', ''),
    };
  });
}

export async function socialAccountsForAgent(
  workspaceId: string,
): Promise<{
  accounts: Doc[];
  followers: Record<string, Doc>;
  connectAttempts?: ConnectAttemptSummary[];
  pausedAccounts?: Doc[];
}> {
  const [accounts, connectAttempts, pausedAccounts] = await Promise.all([
    workspaceSocialAccountsForAgent(workspaceId),
    recentConnectAttempts(workspaceId),
    pausedSocialAccountsForAgent(workspaceId),
  ]);
  let followers: Record<string, Doc> = {};
  try {
    followers = await followerSummariesForAgent(accounts.map((a) => a.id as string).filter(Boolean));
  } catch (error) {
    // error-reporting: log-only — best-effort enrichment, as in the agent.
    console.warn('[agent-workspace-reads] follower summaries unavailable:', error instanceof Error ? error.message : error);
  }
  return {
    accounts,
    followers,
    ...(connectAttempts.length ? { connectAttempts } : {}),
    ...(pausedAccounts.length ? { pausedAccounts } : {}),
  };
}
