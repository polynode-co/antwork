import {
  isFacebookCheckpoint,
  isFacebookIdentityCheck,
  isInstagramAccountRestricted,
  isInstagramActionBlocked,
  isInstagramCheckpoint,
  isPinterestAppAccessRefused,
  isXAccountRestricted,
} from '@/lib/platforms/common/error-parser';

/**
 * A platform holding a connected account, with its token still good.
 *
 * - `instagram_checkpoint`: Instagram wants the owner to clear a notice on
 *   instagram.com before apps can post. The account stays publishable (the
 *   moment they clear it, the next post goes out; `token-refresh-service`).
 * - `threads_checkpoint`: the same Meta checkpoint on a Threads account
 *   (#3148), stored in the same `instagramCheckpointAt` mark; the owner clears
 *   it in the Threads app.
 * - `facebook_checkpoint`: the same Meta checkpoint on the Facebook login
 *   behind a Page ("log in to www.facebook.com and follow the instructions",
 *   `isFacebookCheckpoint`, #3619), the same mark again; the owner clears it on
 *   facebook.com. Also Facebook asking the Page's admin to confirm their
 *   identity (`isFacebookIdentityCheck`): every post on the Page fails until
 *   they do, and a reconnect does nothing.
 * - `instagram_action_blocked`: Instagram blocked the account's actions
 *   ("to protect our community"). Posting again while blocked can extend it,
 *   so the account's posts are held for a day without calling Instagram.
 * - `instagram_account_restricted`: Instagram restricted the account itself
 *   (400, subcode 2207050, "User access is restricted",
 *   `isInstagramAccountRestricted`). Like a checkpoint, the owner clears it in
 *   Instagram and the next post goes out; nothing is held. 2026-11-27..29 one workspace
 * failed scheduled posts this way, each alone (#3609).
 *
 * - `x_account_restricted`: X locked or limited the account ("You are not
 *   permitted to perform this action"). Like a checkpoint, the owner clears
 *   it in X and the next post goes out; 2026-11-07 one account failed scheduled posts all day
 * with nothing saying the account was why.
 * - `pinterest_app_access`: Pinterest refuses Antwork's app access to the
 *   account ("Your application does not have access to read pinner data",
 *   `isPinterestAppAccessRefused`). Not the token, and not the owner's to
 *   clear: a reconnect gets the same 403 (#3229). Marked at connect, by one
 *   boards lookup in the Pinterest callback, and by a publish that meets it,
 *   so the account reads as refused before its first draft fails (#3434).
 *   Wording only: nothing is held or deactivated, and a reconnect whose
 *   lookup answers clears it.
 *
 * This used to be visible only one failed post at a time: a workspace could lose scheduled
 * posts to a checkpoint over days, and nothing anywhere said the account was the problem. Now the account says
 * so: the Connections banner, MCP `list_social_accounts` (`platformHold`) and
 * each refused post.
 *
 * Stored as timestamps on the account (`instagramCheckpointAt`,
 * `instagramActionBlockedAt`), set by a publish that met it and cleared by
 * the next publish that succeeds.
 */
export type PlatformHoldKind =
  | 'instagram_checkpoint'
  | 'threads_checkpoint'
  | 'facebook_checkpoint'
  | 'instagram_action_blocked'
  | 'instagram_account_restricted'
  | 'x_account_restricted'
  | 'pinterest_app_access';

export interface PlatformHold {
  kind: PlatformHoldKind;
  since: Date;
  /** Action blocks only: until when posts are held without calling Instagram. */
  until?: Date;
}

/** How long an action block holds the account's posts. Instagram's usually last hours to a day. */
export const ACTION_BLOCK_HOLD_MS = 24 * 60 * 60 * 1000;

/** A checkpoint mark older than this is stale: nothing has tried the account since. */
const CHECKPOINT_SHOWN_MS = 14 * 24 * 60 * 60 * 1000;

export const PLATFORM_HOLD_FIELDS = {
  instagram_checkpoint: 'instagramCheckpointAt',
  // The same Meta checkpoint on a Threads account (#3148): the same mark, so
  // every reader and the clear on the next success already cover it.
  threads_checkpoint: 'instagramCheckpointAt',
  // And on a Facebook Page (#3619), for the same reason.
  facebook_checkpoint: 'instagramCheckpointAt',
  instagram_action_blocked: 'instagramActionBlockedAt',
  instagram_account_restricted: 'instagramRestrictedAt',
  x_account_restricted: 'xRestrictedAt',
  pinterest_app_access: 'pinterestAppAccessRefusedAt',
} as const satisfies Record<PlatformHoldKind, string>;

function toDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'object' && 'toDate' in value && typeof (value as { toDate: unknown }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate();
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/** The hold on this account now, or null. An action block outranks a checkpoint. */
export function platformHold(
  account:
    | {
        platform?: string;
        instagramCheckpointAt?: unknown;
        instagramActionBlockedAt?: unknown;
        instagramRestrictedAt?: unknown;
        xRestrictedAt?: unknown;
        pinterestAppAccessRefusedAt?: unknown;
      }
    | null
    | undefined,
  now = Date.now(),
): PlatformHold | null {
  if (!account) return null;
  const blocked = toDate(account.instagramActionBlockedAt);
  if (blocked && now - blocked.getTime() < ACTION_BLOCK_HOLD_MS) {
    return { kind: 'instagram_action_blocked', since: blocked, until: new Date(blocked.getTime() + ACTION_BLOCK_HOLD_MS) };
  }
  const checkpoint = toDate(account.instagramCheckpointAt);
  if (checkpoint && now - checkpoint.getTime() < CHECKPOINT_SHOWN_MS) {
    const kind =
      account.platform === 'threads' ? 'threads_checkpoint'
      : account.platform === 'facebook' ? 'facebook_checkpoint'
      : 'instagram_checkpoint';
    return { kind, since: checkpoint };
  }
  const igRestricted = toDate(account.instagramRestrictedAt);
  if (igRestricted && now - igRestricted.getTime() < CHECKPOINT_SHOWN_MS) {
    return { kind: 'instagram_account_restricted', since: igRestricted };
  }
  const restricted = toDate(account.xRestrictedAt);
  if (restricted && now - restricted.getTime() < CHECKPOINT_SHOWN_MS) {
    return { kind: 'x_account_restricted', since: restricted };
  }
  const appAccess = toDate(account.pinterestAppAccessRefusedAt);
  if (appAccess && now - appAccess.getTime() < CHECKPOINT_SHOWN_MS) {
    return { kind: 'pinterest_app_access', since: appAccess };
  }
  return null;
}

/** Which hold a publish error is, if any. */
export function platformHoldKindFor(platform: string, message: string): PlatformHoldKind | null {
  if ((platform === 'x' || platform === 'twitter') && isXAccountRestricted(message)) return 'x_account_restricted';
  if (platform === 'pinterest') return isPinterestAppAccessRefused(message) ? 'pinterest_app_access' : null;
  if (platform === 'threads') return isInstagramCheckpoint(message) ? 'threads_checkpoint' : null;
  if (platform === 'facebook') return isFacebookCheckpoint(message) || isFacebookIdentityCheck(message) ? 'facebook_checkpoint' : null;
  if (platform !== 'instagram') return null;
  if (isInstagramActionBlocked(message)) return 'instagram_action_blocked';
  if (isInstagramCheckpoint(message)) return 'instagram_checkpoint';
  if (isInstagramAccountRestricted(message)) return 'instagram_account_restricted';
  return null;
}

/** What the owner does about it, in one sentence (posts and MCP; the web banner has its own copy). */
export function platformHoldAdvice(hold: PlatformHold): string {
  if (hold.kind === 'pinterest_app_access') {
    // The words of `pinterestBoardsLookupFailure` (#3230), said on the account.
    return (
      "Pinterest refuses Antwork's app access to this account, so publishing to it fails. " +
      'This is on Antwork’s side, not the token: reconnecting will not help, so do not ask the user to. ' +
      'Until it is resolved, the user can post the Pin directly on Pinterest.'
    );
  }
  if (hold.kind === 'x_account_restricted') {
    return (
      'X is restricting this account (locked, unverified or with features limited), so X refuses its posts. ' +
      'Open x.com or the X app as this account and clear the notice there; until then every post on this account fails. ' +
      'The connection is fine: reconnecting will not help.'
    );
  }
  if (hold.kind === 'instagram_account_restricted') {
    // The words each refused post gives (`parsePlatformError`, #3521), said on the account.
    return (
      'Instagram has restricted this account, so it refuses its posts. ' +
      'Nothing is wrong with the posts, and the connection is fine, so reconnecting will not help. ' +
      'Open the Instagram app as this account and clear the notice or restriction it shows; until then every post on this account fails.'
    );
  }
  if (hold.kind === 'instagram_action_blocked') {
    return (
      'Instagram is limiting what this account can do (the action is blocked to protect its community). ' +
      `Antwork holds this account's posts until ${hold.until!.toISOString().slice(0, 16).replace('T', ' ')} UTC, ` +
      'because posting while blocked can extend it. The connection is fine: reconnecting will not help. ' +
      'Open Instagram to check for a notice, then publish or reschedule the held posts.'
    );
  }
  if (hold.kind === 'facebook_checkpoint') {
    return (
      'Facebook is asking the owner to confirm something on the Facebook account behind this Page before apps can post. ' +
      'Open facebook.com or the Facebook app as that account and follow the notice there; until then every post on this Page fails. ' +
      'Nothing is wrong with the posts, and the connection is fine: reconnecting will not help.'
    );
  }
  if (hold.kind === 'threads_checkpoint') {
    return (
      'Threads is asking the owner to complete a checkpoint on this account before apps can post. ' +
      'Open the Threads app or threads.net and follow the notice there; until then every post on this account fails. ' +
      'The connection is fine: reconnecting will not help.'
    );
  }
  return (
    'Instagram is asking the owner to confirm something on this account before apps can post. ' +
    'Open instagram.com or the Instagram app and follow the notice there; until then every post on this account fails. ' +
    'The connection is fine: reconnecting will not help.'
  );
}

/** The `platformHold` an account answers on MCP and the API. */
export function platformHoldPayload(hold: PlatformHold): Record<string, unknown> {
  return {
    kind: hold.kind,
    since: hold.since.toISOString(),
    ...(hold.until ? { until: hold.until.toISOString() } : {}),
    advice: platformHoldAdvice(hold),
  };
}
