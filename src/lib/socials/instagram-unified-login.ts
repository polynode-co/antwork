import { ACCESS_LISTS } from '@/lib/access-lists';
import {
  FACEBOOK_GRAPH_HOST,
  INSTAGRAM_UNIFIED_GRAPH_VERSION,
} from '@/lib/platforms/instagram/graph-host';

/**
 * Instagram through Meta's "Instagram API with Unified Login": the Facebook
 * Login for Business dialog with a configuration, on the Meta app
 * (`FACEBOOK_CLIENT_ID`), not the Instagram app.
 * https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/migration-guide/
 *
 * The dialog hands back a code; the code is exchanged at graph.facebook.com
 * with the Meta app id and secret for a Business Integration System User
 * token, which the configuration below sets to never expire. `/me` on that
 * token is the system user, so the Instagram accounts the person shared come
 * from `/me/assigned_instagram_accounts`, and every later call names the IG
 * user id on graph.facebook.com (`platforms/instagram/graph-host.ts`).
 *
 * The configuration (Meta dashboard, the Antwork Meta app) carries the
 * permissions: instagram_basic, instagram_content_publish,
 * instagram_manage_comments, instagram_manage_insights and
 * instagram_manage_messages (Meta requires it; Antwork reads no messages).
 * Not secret, the same for every environment, so a constant like the
 * Facebook scopes rather than an env var.
 */
export const INSTAGRAM_UNIFIED_CONFIG_ID = '3458484477663011';

export const INSTAGRAM_UNIFIED_CALLBACK_PATH = '/api/socials/instagram/unified/callback';

/**
 * Always sent to Unified Login, whatever the split says. Who else goes there
 * is `instagram-login-variant.ts`: the `instagram-unified-login` PostHog flag
 * for new connections, the account's own flow for reconnects.
 *
 * Its own list, not `scope-review.ts`: the accounts there keep the Instagram
 * connect they have.
 */
// From env (access-lists.ts): Iker's accounts in dev and prd, plus any customer
// who can only connect through Unified Login.
export const INSTAGRAM_UNIFIED_TESTER_IDS: ReadonlySet<string> = new Set(ACCESS_LISTS.instagramUnifiedTesterUids);

/** On the tester list. Client links are excluded by the caller (`instagramLoginVariant`). */
export function isInstagramUnifiedTester(userId: string | null | undefined): boolean {
  return !!userId && INSTAGRAM_UNIFIED_TESTER_IDS.has(userId);
}

/** The Facebook Login for Business dialog for the Unified Login config. */
export function instagramUnifiedAuthUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
  /** `auth_type`, only for "Use a different account" (see switch-account.ts). */
  authType?: string | null;
}): string {
  const params = new URLSearchParams({
    client_id: input.clientId,
    config_id: INSTAGRAM_UNIFIED_CONFIG_ID,
    redirect_uri: input.redirectUri,
    // Exactly Meta's Unified Login format: `override_default_response_type`
    // (kept from the Facebook connect) made Meta hand back a plain user token
    // (public_profile, 60-day expiry) whose /me/assigned_instagram_accounts is
    // always empty (dev test, 2026-11-06).
    response_type: 'code',
    state: input.state,
  });
  if (input.authType) params.set('auth_type', input.authType);
  return `https://www.facebook.com/dialog/oauth?${params}`;
}

const graph = (path: string) => `${FACEBOOK_GRAPH_HOST}/${INSTAGRAM_UNIFIED_GRAPH_VERSION}${path}`;

/** A Graph answer that failed, kept whole for the caller to classify. */
export class UnifiedGraphError extends Error {
  constructor(readonly stage: string, readonly status: number, readonly body: string) {
    super(`Instagram Unified Login ${stage} failed (${status}): ${body.slice(0, 300)}`);
    this.name = 'UnifiedGraphError';
  }
}

/**
 * The IG user ids the person shared with the app, every page of them. Meta's
 * guide documents only `id` on each entry.
 */
/**
 * `listAssignedInstagramAccounts`, asked again a few times: on dev the list
 * was empty right after Meta's "Connecting your account" step.
 */
export async function listAssignedInstagramAccountsWithRetry(
  token: string,
  attempts = 3,
  delayMs = 1500,
): Promise<string[]> {
  for (let i = 0; i < attempts; i++) {
    const ids = await listAssignedInstagramAccounts(token);
    if (ids.length || i === attempts - 1) return ids;
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  return [];
}

export async function listAssignedInstagramAccounts(token: string): Promise<string[]> {
  const ids: string[] = [];
  let url: string | null = `${graph('/me/assigned_instagram_accounts')}?fields=id,username&limit=100&access_token=${encodeURIComponent(token)}`;
  // A person shares a handful at most; the cap only bounds a paging loop.
  for (let page = 0; url && page < 10; page++) {
    const res: Response = await fetch(url);
    if (!res.ok) throw new UnifiedGraphError('assigned_instagram_accounts', res.status, await res.text());
    const raw = await res.text();
    const body = JSON.parse(raw) as { data?: Array<{ id?: unknown }>; paging?: { next?: string } };
    if (page === 0 && !(body.data ?? []).length) {
      // Diagnostic while Unified Login is in its split: Meta's answer, never the token.
      console.warn(`[instagram unified] assigned_instagram_accounts body: ${raw.slice(0, 500)}`);
    }
    for (const entry of body.data ?? []) {
      const id = typeof entry.id === 'string' || typeof entry.id === 'number' ? String(entry.id) : '';
      if (id && !ids.includes(id)) ids.push(id);
    }
    url = body.paging?.next ?? null;
  }
  return ids;
}

export interface UnifiedInstagramProfile {
  id: string;
  username: string;
  name: string | null;
  profilePictureUrl: string | null;
  followersCount: number | null;
}

/** One shared account's profile, read on graph.facebook.com by its IG user id. */
export async function fetchUnifiedInstagramProfile(token: string, igUserId: string): Promise<UnifiedInstagramProfile> {
  const fields = 'id,username,name,profile_picture_url,followers_count';
  const res = await fetch(
    `${graph(`/${encodeURIComponent(igUserId)}`)}?fields=${fields}&access_token=${encodeURIComponent(token)}`,
  );
  if (!res.ok) throw new UnifiedGraphError('profile', res.status, await res.text());
  const body = (await res.json()) as {
    id?: string;
    username?: string;
    name?: string;
    profile_picture_url?: string;
    followers_count?: number;
  };
  if (!body.username) throw new UnifiedGraphError('profile', 200, 'no username on the IG user');
  return {
    id: String(body.id ?? igUserId),
    username: body.username,
    name: body.name || null,
    profilePictureUrl: body.profile_picture_url || null,
    followersCount: typeof body.followers_count === 'number' ? body.followers_count : null,
  };
}

export interface UnifiedTokenGrant {
  scopes: string[] | null;
  /**
   * The IG user ids the token was granted on, from `granular_scopes`
   * (`instagram_basic` target ids). The fallback when
   * `/me/assigned_instagram_accounts` is still empty right after the dialog.
   */
  instagramIds: string[];
  /** Null when the token never expires (`expires_at: 0`), or unknown. */
  expiresAt: Date | null;
}

/**
 * What the token carries, from `debug_token` with the app token. Best effort:
 * an unreadable answer is "unknown", never a failed connect.
 */
export async function readUnifiedTokenGrant(token: string, appId: string, appSecret: string): Promise<UnifiedTokenGrant> {
  try {
    const res = await fetch(
      `${graph('/debug_token')}?input_token=${encodeURIComponent(token)}&access_token=${encodeURIComponent(`${appId}|${appSecret}`)}`,
    );
    if (!res.ok) return { scopes: null, expiresAt: null, instagramIds: [] };
    const body = (await res.json()) as {
      data?: { scopes?: unknown; expires_at?: unknown; granular_scopes?: unknown };
    };
    const scopes = Array.isArray(body.data?.scopes) ? body.data.scopes.map(String) : null;
    // Diagnostic while Unified Login is in its split: the grant's shape, no token in it.
    console.warn(`[instagram unified] debug_token granular_scopes: ${JSON.stringify(body.data?.granular_scopes ?? null).slice(0, 800)}`);
    const at = Number(body.data?.expires_at);
    return {
      scopes,
      expiresAt: Number.isFinite(at) && at > 0 ? new Date(at * 1000) : null,
      instagramIds: instagramIdsFromGranularScopes(body.data?.granular_scopes),
    };
  } catch (error) {
    // error-reporting: log-only — enriches the stored account; the connect works without it
    console.warn('[instagram unified] debug_token failed:', error instanceof Error ? error.message : error);
    return { scopes: null, expiresAt: null, instagramIds: [] };
  }
}

/** `instagram_basic`'s target ids in a `debug_token` `granular_scopes` list. */
export function instagramIdsFromGranularScopes(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const ids: string[] = [];
  for (const entry of raw as Array<{ scope?: unknown; target_ids?: unknown }>) {
    // Any instagram_* scope: which one Meta attaches the target ids to is not documented.
    if (typeof entry?.scope !== 'string' || !entry.scope.startsWith('instagram_') || !Array.isArray(entry.target_ids)) continue;
    for (const id of entry.target_ids) {
      const value = String(id);
      if (value && !ids.includes(value)) ids.push(value);
    }
  }
  return ids;
}

/**
 * A year from now, the tracking value Facebook pages use for tokens that do
 * not expire: `expiresAt` stays populated for the code that requires it,
 * while the health probe (`connection-health-service.ts`) decides.
 */
export const UNIFIED_TOKEN_TRACKING_MS = 365 * 24 * 60 * 60 * 1000;

/** The fields every Unified Login connect writes on the account, new or updated. */
export function unifiedAccountFields(input: {
  workspaceId: string;
  profile: UnifiedInstagramProfile;
  token: string;
  grant: UnifiedTokenGrant;
  now?: Date;
}): Record<string, unknown> {
  const now = input.now ?? new Date();
  const { profile } = input;
  return {
    workspaceId: input.workspaceId,
    accountId: profile.id,
    accountName: profile.username,
    accountHandle: `@${profile.username}`,
    isActive: true,
    accessToken: input.token,
    mainAccessToken: input.token,
    expiresAt: input.grant.expiresAt ?? new Date(now.getTime() + UNIFIED_TOKEN_TRACKING_MS),
    tokenHealthStatus: 'healthy',
    unrecoverableSweeps: 0,
    loginType: 'unified_login',
    facebookPageId: '',
    facebookPageName: '',
    // Meta answers no id for the person here (`/me` is the system user). Null,
    // so an account moved from Instagram Login drops the id that app gave it:
    // removing that app says nothing about this connection.
    appScopedUserId: null,
    ...(input.grant.scopes ? { grantedPermissions: input.grant.scopes } : {}),
  };
}

export interface ExistingInstagramDoc {
  id: string;
  accountId?: string;
  accountHandle?: string;
  accountName?: string;
  isActive?: boolean;
  loginType?: string;
}

const bare = (handle: string | undefined) => (handle ?? '').replace(/^@/, '').trim().toLowerCase();

/**
 * Which existing `social_accounts` doc a shared IG account lands on, so its
 * posts, schedules and metrics carry over (posts reference the doc id):
 *
 * 1. the same IG user id (Instagram Login's `user_id` is the IG professional
 *    account id, the same id graph.facebook.com serves);
 * 2. failing that, an Instagram Login doc with the same username, in case
 *    Meta answers a different id for the same account;
 * 3. failing that, the reconnect target when it is this account (same id or
 *    username, whatever its login type), at most once per callback (the
 *    caller tracks `taken`).
 *
 * Never the reconnect target for another account. It used to take whichever
 * account came back first, so a reconnect where Meta shared someone else
 * turned the account being reconnected into that one (#3520).
 *
 * `taken` holds doc ids already written in this callback, so two shared
 * accounts never land on one doc.
 */
export function pickUnifiedTargetDoc(
  docs: readonly ExistingInstagramDoc[],
  profile: Pick<UnifiedInstagramProfile, 'id' | 'username'>,
  options: {
    /** The doc a reconnect is for, with what it stores (`resolveReauthTargetDoc`). */
    reauthTarget?: Pick<ExistingInstagramDoc, 'id' | 'accountId' | 'accountHandle' | 'accountName'> | null;
    taken: ReadonlySet<string>;
  },
): { docId: string | null; match: 'account_id' | 'username' | 'reauth' | null } {
  const free = docs.filter((d) => !options.taken.has(d.id));
  const byId = free.find((d) => d.accountId === profile.id);
  if (byId) return { docId: byId.id, match: 'account_id' };
  const username = bare(profile.username);
  const byName = free.find(
    (d) => d.loginType !== 'unified_login' && username && (bare(d.accountHandle) === username || bare(d.accountName) === username),
  );
  if (byName) return { docId: byName.id, match: 'username' };
  const target = options.reauthTarget;
  if (target && !options.taken.has(target.id) && isSameInstagramAccount(target, profile)) {
    return { docId: target.id, match: 'reauth' };
  }
  return { docId: null, match: null };
}

/**
 * Whether a doc is this IG account: same IG user id, or the same username.
 * Both Instagram callbacks ask it of the reconnect target (#3520).
 */
export function isSameInstagramAccount(
  doc: Pick<ExistingInstagramDoc, 'accountId' | 'accountHandle' | 'accountName'>,
  profile: Pick<UnifiedInstagramProfile, 'id' | 'username'>,
): boolean {
  if (doc.accountId === profile.id) return true;
  const username = bare(profile.username);
  return !!username && (bare(doc.accountHandle) === username || bare(doc.accountName) === username);
}

/**
 * Which shared accounts a Unified Login connect writes (#2960).
 *
 * Meta's `assigned_instagram_accounts` is cumulative: an account shared with
 * Antwork in an earlier session stays assigned ("Previously shared" in the
 * picker) and comes back on every later connect, whatever the person ticked.
 * Writing them all put accounts nobody chose into the workspace.
 *
 * - connected in this workspace: kept (a reconnect refreshes its token);
 * - connected nowhere for this owner: kept (the new pick);
 * - connected only in the owner's other workspaces: dropped, unless nothing
 *   else is left. Then the person is adding an account they already use
 *   elsewhere to this workspace, and the picker cannot tell us which one, so
 *   all of them are kept as before.
 *
 * `elsewhere` holds the owner's active Instagram docs in other workspaces.
 */
export function selectUnifiedProfilesToConnect<P extends Pick<UnifiedInstagramProfile, 'id' | 'username'>>(
  profiles: readonly P[],
  docs: { here: readonly ExistingInstagramDoc[]; elsewhere: readonly ExistingInstagramDoc[] },
): { connect: P[]; skipped: P[] } {
  const isHere = (p: P) => docs.here.some((d) => isSameInstagramAccount(d, p));
  const isElsewhere = (p: P) => docs.elsewhere.some((d) => d.isActive !== false && isSameInstagramAccount(d, p));
  const leftovers = profiles.filter((p) => !isHere(p) && isElsewhere(p));
  if (leftovers.length === profiles.length) return { connect: [...profiles], skipped: [] };
  return {
    connect: profiles.filter((p) => !leftovers.includes(p)),
    skipped: leftovers,
  };
}
