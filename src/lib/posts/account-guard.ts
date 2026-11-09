import { getAdminDb } from '@/lib/firebase-admin';
import { mintConnectToken } from '@/lib/mcp-connect-token';
import { pyGet } from '@/lib/mcp/python-format';
import { tokenCanPublish } from '@/lib/socials/account-attention';
import { reportServerError } from '@/lib/server-error-reporting';

/**
 * Can a post's account publish? The check the agent's dispatch routes
 * (`publish-post`, `schedule-post`, `retry-post`, and `update-post` when it
 * schedules) run first, and the one the `drafts` route reports beside a new
 * draft as a soft warning.
 *
 * A port of the agent's `_check_account_health` / `_account_health_refusal`
 * (`agent-service/app/mcp/server.py`, deleted 2026-10-24), kept to their exact
 * output (`test/fixtures/account-guard-contract.json`): the agent passes the
 * refusal to the model unchanged. Not part of `dispatchRefusal`: its answer
 * carries links signed for the person acting (`reauthUrl`). The REST API's
 * send runs `accountIssues` too, in its own words (`accountRefusal` in
 * `src/lib/api-v1/commit-refusals.ts`).
 */

type Json = Record<string, unknown>;

export type AccountIssue = Json & {
  issue: 'needs_reconnect' | 'pending_payment' | 'account_not_connected';
  message: string;
};

export const PENDING_PAYMENT_MESSAGE =
  "Connected beyond the plan's free account allowance and waiting on payment. " +
  'It cannot publish until checkout is finished. Share the resumeCheckoutUrl ' +
  'with the user.';

function appBase(): string {
  return (process.env.APP_URL || 'https://antwork.io').replace(/\/+$/, '');
}

/** The workspace's Connections page, where an account waiting on payment is finished. */
export function resumeCheckoutUrl(workspaceId: string): string {
  return `${appBase()}/workspace/${workspaceId}/connections`;
}

/**
 * One account's reconnect link, through the `/connect/<platform>` handoff page
 * with `reauthenticate=true&accountId=…`, so the fresh token lands on that
 * exact document. `extra` adds connect parameters (Instagram's
 * `loginVia=unified`). Null when no token can be signed.
 */
export function reauthUrl(
  workspaceId: string,
  userId: string,
  platform: string,
  accountId: string,
  token: string | null,
  extra: Record<string, string> = {},
): string | null {
  if (!token || !platform || !accountId) return null;
  const query = new URLSearchParams({
    workspaceId,
    userId,
    mcpToken: token,
    reauthenticate: 'true',
    accountId,
    ...extra,
  }).toString();
  return `${appBase()}/connect/${platform}?${query}`;
}

/** A post's bound account id, or null. */
export function postAccountId(post: Json): string | null {
  return typeof post.accountId === 'string' && post.accountId ? post.accountId : null;
}

/**
 * `[]` when the account is connected to the workspace and its token can
 * publish; otherwise one issue, `needs_reconnect` (with `reauthUrl`),
 * `pending_payment` (with `resumeCheckoutUrl`) or `account_not_connected`.
 */
export async function accountIssues(
  workspaceId: string,
  accountId: string | null | undefined,
  actorId: string
): Promise<AccountIssue[]> {
  if (!accountId) {
    return [
      {
        issue: 'account_not_connected',
        message:
          'Post has no target account. Bind it to a connected account ' +
          'via update_post(account_id=…) before publishing.',
      },
    ];
  }

  const snap = await getAdminDb().collection('social_accounts').doc(accountId).get();
  const account = snap.exists ? ((snap.data() ?? {}) as Json) : null;
  if (account && account.workspaceId === workspaceId && account.billingState === 'pending_payment') {
    // Parked past the allowance, not broken: reconnecting would not help,
    // finishing the checkout does.
    return [
      {
        accountId,
        platform: pyGet(account, 'platform', ''),
        accountName: pyGet(account, 'accountName', ''),
        accountHandle: pyGet(account, 'accountHandle', ''),
        issue: 'pending_payment',
        billingState: 'pending_payment',
        resumeCheckoutUrl: resumeCheckoutUrl(workspaceId),
        message: PENDING_PAYMENT_MESSAGE,
      },
    ];
  }
  if (!account || account.workspaceId !== workspaceId || !account.isActive) {
    return [
      {
        accountId,
        issue: 'account_not_connected',
        message:
          `Social account '${accountId}' is not connected to this ` +
          'workspace. Pick a different account or use get_connection_urls.',
      },
    ];
  }

  const health = (account.tokenHealthStatus as string | undefined) || 'healthy';
  if (tokenCanPublish(health)) return [];

  let token: string | null = null;
  try {
    token = mintConnectToken(actorId, workspaceId);
  } catch (error) {
    // Reported, not swallowed: only an unset MCP_CONNECT_SECRET throws, our
    // deployment and not the user's input, and the refusal below would then
    // tell the user to reconnect with no link to do it with.
    await reportServerError(error, 'posts.account_guard.mint', { workspaceId });
  }

  const platform = String(pyGet(account, 'platform', '') ?? '');
  const name = (account.accountName as string) || (account.accountHandle as string) || accountId;
  return [
    {
      accountId,
      platform: pyGet(account, 'platform', ''),
      accountName: pyGet(account, 'accountName', ''),
      accountHandle: pyGet(account, 'accountHandle', ''),
      issue: 'needs_reconnect',
      tokenHealthStatus: health,
      reauthUrl: reauthUrl(workspaceId, actorId, platform, accountId, token),
      message: `The ${platform} account "${name}" needs to be reconnected before posting. Share the reauthUrl with the user.`,
    },
  ];
}

/**
 * The refusal for sending (`verb`: publish, schedule, retry) a post on this
 * account, or null when it can go. `account_pending_payment` for an account
 * waiting on payment (a reconnect would not help), else `account_needs_reconnect`.
 */
export async function accountDispatchRefusal(
  workspaceId: string,
  accountId: string | null | undefined,
  actorId: string,
  verb: string
): Promise<Json | null> {
  return refusalFromIssues(await accountIssues(workspaceId, accountId, actorId), verb);
}

/** `accountIssues`' answer as the dispatch refusal, or null when there is none. */
export function refusalFromIssues(issues: AccountIssue[], verb: string): Json | null {
  const pending = issues.filter((i) => i.issue === 'pending_payment');
  if (pending.length) {
    return {
      error: 'account_pending_payment',
      message:
        `Cannot ${verb}: the target account was connected beyond the free ` +
        'account allowance and is waiting on payment. Tell the user and ' +
        'share the resumeCheckoutUrl so they can finish checkout, then try ' +
        'again.',
      resumeCheckoutUrl: pending[0].resumeCheckoutUrl ?? null,
      issues,
    };
  }
  if (issues.length) {
    return {
      error: 'account_needs_reconnect',
      message:
        `Cannot ${verb}: the target account is missing or needs to be ` +
        'reconnected. The reauthUrl in `issues` fixes it.',
      ...reconnectNextStep(issues),
      issues,
    };
  }
  return null;
}

/**
 * What the AI does next on `account_needs_reconnect`, so it stops retrying the
 * send (2026-11-09: one AI sent the same scheduled carousel 8 times). With a
 * reauthUrl the user reconnects; without one the account is not connected here.
 */
function reconnectNextStep(issues: AccountIssue[]): Json {
  const url = issues.find((i) => typeof i.reauthUrl === 'string')?.reauthUrl;
  if (typeof url === 'string') {
    return {
      reauthUrl: url,
      nextStep:
        'Give the user the reauthUrl to reconnect the account, then stop. Trying again before they ' +
        'reconnect returns this same answer.',
    };
  }
  return {
    nextStep:
      'This account is not connected in this workspace. Check list_social_accounts, or give the user a ' +
      'connect link from get_connection_urls. Trying again returns this same answer.',
  };
}

/** The issues a new draft is still saved with, named beside it. */
export function draftWarnings(issues: AccountIssue[]): AccountIssue[] {
  return issues.filter((i) => i.issue === 'needs_reconnect' || i.issue === 'pending_payment');
}

/**
 * The `drafts` route's soft warning: per account, the issues a new draft's
 * result names (`accountHealthWarnings`) without refusing it. A missing
 * account cannot reach here: the draft is refused before it is written.
 */
export async function draftAccountWarnings(
  workspaceId: string,
  accountIds: string[],
  actorId: string
): Promise<Record<string, AccountIssue[]>> {
  const unique = [...new Set(accountIds)];
  const entries = await Promise.all(
    unique.map(async (id) => {
      return [id, draftWarnings(await accountIssues(workspaceId, id, actorId))] as const;
    })
  );
  return Object.fromEntries(entries);
}
