import { getAdminDb } from '@/lib/firebase-admin';
import { isDocumentId } from '@/lib/firestore-ids';
import { canInWorkspace, isWorkspaceMember } from '@/lib/workspace-access';
import { hasFeature } from '@/lib/billing/agency-features';
import { pausedAccountRefusal } from '@/lib/socials/paused-account-refusal';
import { tokenCanPublish } from '@/lib/socials/account-attention';
import { youtubeForceSslRequestedFor } from '@/lib/socials/youtube-scopes';
import { ssrfSafeFetch } from '@/lib/ssrf-safe-fetch';
import { getJson, getJsonWithRefresh } from '@/lib/platforms/common/followers';
import { isXTokenExpired, refreshXToken } from '@/lib/platforms/x/token';
import {
  readYouTubeChannelProfile,
  updateYouTubeChannelProfile,
  YouTubeManageError,
  YouTubeScopeMissingError,
  YOUTUBE_CHANNEL_DESCRIPTION_MAX,
  type YouTubeChannelProfile,
} from '@/lib/platforms/youtube/manage';
import type { SocialAccount } from '@/types/database';

/**
 * A connected account's public profile (name, bio, website, picture, banner):
 * read it, and change the parts the network's API lets Antwork change. MCP
 * `update_profile` calls it through the internal `account-profile` route.
 *
 * What each network allows, with the permissions Antwork's connections hold
 * (#261):
 *
 * - X: read (`GET /2/users/me`, `users.read`). No change: X offers profile
 *   writes (`account/update_profile*`) to OAuth 1.0a apps, and its OAuth 2.0
 *   scopes, the ones Antwork connects with, have none for a profile.
 * - Facebook Page: read (Page fields, `pages_read_engagement`). No change: the
 *   Page's about, description and website need `pages_manage_metadata`, which
 *   the connect does not ask for (Meta App Review first).
 * - YouTube: read (`channels.list`, `youtube.readonly`). The description and
 *   the banner change through `channels.update`, which needs
 *   `youtube.force-ssl`, asked only where `youtubeForceSslRequestedFor` says
 *   (the same gate as changes to a published video). The channel name and
 *   picture are not writable through the Data API.
 *
 * Any other network, or field, is refused with where the user changes it
 * instead: the network's own app.
 *
 * A change is the account's public face and cannot be undone from here, so it
 * takes the `edit_settings` role, and a workspace that holds every send for
 * approval (`settings.requireApproval`, Agency) refuses it: there is no
 * approval queue for a profile, so a person makes the change in the network's
 * app. A paused account (above the plan's account allowance) changes nothing.
 */

export type ProfileField = 'displayName' | 'bio' | 'website' | 'avatar' | 'banner';

export const PROFILE_FIELDS: readonly ProfileField[] = ['displayName', 'bio', 'website', 'avatar', 'banner'];

/** The networks whose profile Antwork reads. */
const READABLE = new Set(['x', 'facebook', 'youtube']);

/** What can change, per network, once its permission is held. */
const WRITABLE: Record<string, readonly ProfileField[]> = {
  youtube: ['bio', 'banner'],
};

const NETWORK_NAMES: Record<string, string> = {
  x: 'X',
  facebook: 'Facebook',
  instagram: 'Instagram',
  linkedin: 'LinkedIn',
  youtube: 'YouTube',
  tiktok: 'TikTok',
  threads: 'Threads',
  pinterest: 'Pinterest',
  bluesky: 'Bluesky',
  mastodon: 'Mastodon',
  google_business: 'Google Business Profile',
};

/** Where the user edits the profile by hand. */
const WHERE: Record<string, string> = {
  x: 'the X app or x.com (Profile, Edit profile)',
  facebook: "the Page's settings on Facebook (Edit Page info)",
  youtube: 'YouTube Studio (Customization, Profile)',
};

/** YouTube's banner: JPEG or PNG, 16:9, at least 2048 × 1152 px, at most 6 MB. */
export const YOUTUBE_BANNER_MAX_BYTES = 6 * 1024 * 1024;

export interface AccountProfile {
  displayName: string;
  handle?: string;
  bio: string;
  website?: string;
  avatarUrl?: string;
  bannerUrl?: string;
}

export type ProfileRefusalCode =
  | 'account_not_found'
  | 'role_forbidden'
  | 'account_paused'
  | 'approval_required'
  | 'profile_unsupported'
  | 'profile_field_unsupported'
  | 'invalid_profile'
  | 'reconnect_for_profile'
  | 'platform_error';

export interface ProfileRefusal {
  ok: false;
  code: ProfileRefusalCode;
  status: number;
  message: string;
  platform?: string;
  /** `profile_field_unsupported`: the fields asked that cannot change here. */
  fields?: ProfileField[];
  /** What Antwork can change on this account (may be empty). */
  editable?: ProfileField[];
  /** `account_paused`: where the owner picks the active accounts. */
  chooseActiveUrl?: string;
  /** `reconnect_for_profile`: the account to reconnect, and the permission it lacks. */
  reconnect?: { platform: string; accountId: string };
  scopes?: string[];
}

export interface ProfileRead {
  ok: true;
  accountId: string;
  platform: string;
  profile: AccountProfile;
  /** What Antwork can change on this account; anything else changes in the network's app. */
  editable: ProfileField[];
  /** Where the rest of the profile changes by hand. */
  editElsewhere: string;
}

export interface ProfileChanged extends ProfileRead {
  changed: ProfileField[];
}

export interface ProfileChange {
  displayName?: string;
  bio?: string;
  website?: string;
  avatarUrl?: string;
  bannerUrl?: string;
}

const CHANGE_KEYS: Record<keyof ProfileChange, ProfileField> = {
  displayName: 'displayName',
  bio: 'bio',
  website: 'website',
  avatarUrl: 'avatar',
  bannerUrl: 'banner',
};

type Json = Record<string, unknown>;

function refuse(code: ProfileRefusalCode, status: number, message: string, extra: Partial<ProfileRefusal> = {}): ProfileRefusal {
  return { ok: false, code, status, message, ...extra };
}

const networkName = (platform: string) => NETWORK_NAMES[platform] ?? (platform || 'this network');

function elsewhere(platform: string): string {
  return WHERE[platform] ?? `the ${networkName(platform)} app`;
}

/** What Antwork can change on this account today. */
export function editableFields(platform: string, ownerId: string | null | undefined): ProfileField[] {
  if (platform === 'youtube' && !youtubeForceSslRequestedFor(ownerId)) return [];
  return [...(WRITABLE[platform] ?? [])];
}

/** The fields a change asks for, in `PROFILE_FIELDS` order. */
export function changedFields(change: ProfileChange): ProfileField[] {
  const asked = new Set<ProfileField>();
  for (const [key, field] of Object.entries(CHANGE_KEYS) as Array<[keyof ProfileChange, ProfileField]>) {
    if (change[key] !== undefined && change[key] !== null) asked.add(field);
  }
  return PROFILE_FIELDS.filter((f) => asked.has(f));
}

/**
 * The refusal for asking a field this network (or Antwork's permission on it)
 * does not allow, or null when every field asked can change. Pure: the MCP
 * answer and the tests read it without a network call.
 */
export function unsupportedFieldsRefusal(platform: string, asked: ProfileField[], editable: ProfileField[]): ProfileRefusal | null {
  const refused = asked.filter((f) => !editable.includes(f));
  if (!refused.length) return null;
  const name = networkName(platform);
  const can = editable.length ? ` Antwork can change only ${editable.join(' and ')} here.` : ` Antwork cannot change any part of a ${name} profile.`;
  return refuse(
    'profile_field_unsupported',
    409,
    `${name} does not let Antwork change ${refused.join(', ')}.${can} The user changes it in ${elsewhere(platform)}.`,
    { platform, fields: refused, editable },
  );
}

async function loadAccount(workspaceId: string, accountId: string): Promise<{ account: SocialAccount; raw: Json } | null> {
  if (!isDocumentId(accountId)) return null;
  const snap = await getAdminDb().collection('social_accounts').doc(accountId).get();
  const raw = snap.exists ? (snap.data() ?? {}) : null;
  if (!raw || raw.workspaceId !== workspaceId || raw.isActive === false) return null;
  return { account: { id: snap.id, ...raw } as SocialAccount, raw };
}

async function workspaceFacts(workspaceId: string): Promise<{ ownerId: string | null; requireApproval: boolean }> {
  const data = (await getAdminDb().collection('workspaces').doc(workspaceId).get()).data() ?? {};
  const settings = (data.settings && typeof data.settings === 'object' ? data.settings : {}) as Json;
  return { ownerId: typeof data.ownerId === 'string' && data.ownerId ? data.ownerId : null, requireApproval: settings.requireApproval === true };
}

const notFound = (accountId: string) =>
  refuse('account_not_found', 404, `Social account '${accountId}' not found in this workspace, or it has been disconnected.`);

/** A network answer that is not a profile, as a refusal. */
class ProfileNetworkError extends Error {
  constructor(readonly status: number) {
    super(`profile read answered HTTP ${status}`);
  }
}

async function readX(account: SocialAccount): Promise<AccountProfile> {
  if (isXTokenExpired(account) && account.refreshToken) {
    try {
      await refreshXToken(account);
    } catch (error) {
      // error-reporting: log-only — the read below answers 401 on its own if the token is dead.
      console.warn('[profile] X token refresh failed:', error);
    }
  }
  const res = await getJsonWithRefresh(
    'https://api.x.com/2/users/me?user.fields=name,username,description,url,entities,profile_image_url,profile_banner_url',
    account.accessToken ?? '',
    account.refreshToken ? () => refreshXToken(account) : null,
  );
  if (!res.ok) throw new ProfileNetworkError(res.status);
  const user = (res.data as { data?: Json }).data ?? {};
  const expanded = (((user.entities as Json | undefined)?.url as Json | undefined)?.urls as Array<{ expanded_url?: string }> | undefined)?.[0]?.expanded_url;
  const website = expanded || (typeof user.url === 'string' && user.url ? user.url : undefined);
  const avatar = typeof user.profile_image_url === 'string' ? user.profile_image_url.replace('_normal.', '_400x400.') : undefined;
  return {
    displayName: String(user.name ?? ''),
    ...(user.username ? { handle: `@${String(user.username)}` } : {}),
    bio: String(user.description ?? ''),
    ...(website ? { website } : {}),
    ...(avatar ? { avatarUrl: avatar } : {}),
    ...(typeof user.profile_banner_url === 'string' ? { bannerUrl: user.profile_banner_url } : {}),
  };
}

async function readFacebook(account: SocialAccount): Promise<AccountProfile> {
  const fields = 'name,username,about,description,website,picture.type(large){url},cover{source}';
  const res = await getJson(
    `https://graph.facebook.com/v21.0/${encodeURIComponent(account.accountId ?? '')}?fields=${encodeURIComponent(fields)}`,
    { Authorization: `Bearer ${account.accessToken ?? ''}` },
  );
  if (!res.ok) throw new ProfileNetworkError(res.status);
  const page = res.data as Json;
  const picture = ((page.picture as Json | undefined)?.data as Json | undefined)?.url;
  const cover = (page.cover as Json | undefined)?.source;
  const bio = [page.about, page.description].filter((v): v is string => typeof v === 'string' && v.trim() !== '');
  return {
    displayName: String(page.name ?? ''),
    ...(typeof page.username === 'string' && page.username ? { handle: `@${page.username}` } : {}),
    bio: bio[0] ?? '',
    ...(typeof page.website === 'string' && page.website ? { website: page.website } : {}),
    ...(typeof picture === 'string' ? { avatarUrl: picture } : {}),
    ...(typeof cover === 'string' ? { bannerUrl: cover } : {}),
  };
}

function fromChannel(channel: YouTubeChannelProfile): AccountProfile {
  return {
    displayName: channel.title,
    ...(channel.handle ? { handle: channel.handle } : {}),
    bio: channel.description,
    ...(channel.avatarUrl ? { avatarUrl: channel.avatarUrl } : {}),
    ...(channel.bannerUrl ? { bannerUrl: channel.bannerUrl } : {}),
  };
}

function networkRefusal(error: unknown, account: SocialAccount, platform: string, action: 'read' | 'change'): ProfileRefusal {
  const reconnect = { platform, accountId: account.id };
  if (error instanceof YouTubeScopeMissingError) {
    return refuse(
      'reconnect_for_profile',
      409,
      'YouTube needs this channel reconnected to allow profile changes (the youtube.force-ssl permission). Reconnect it and try again.',
      { platform, reconnect, scopes: ['https://www.googleapis.com/auth/youtube.force-ssl'] },
    );
  }
  const status = error instanceof ProfileNetworkError || error instanceof YouTubeManageError ? error.status : null;
  if (status === 401) {
    return refuse('reconnect_for_profile', 409, `${networkName(platform)} refused this account's connection. Reconnect it and try again.`, { platform, reconnect });
  }
  if (status === null && !(error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError'))) throw error;
  const detail = error instanceof YouTubeManageError ? ` ${error.message}` : status ? ` (HTTP ${status})` : ' (no answer in time)';
  console.warn(`[profile] ${platform} ${action} refused${status ? ` (${status})` : ''} for account ${account.id}`);
  return refuse('platform_error', 502, `${networkName(platform)} refused the profile ${action}.${detail}`.trim(), { platform });
}

async function readNetworkProfile(account: SocialAccount, platform: string): Promise<AccountProfile> {
  if (platform === 'x') return readX(account);
  if (platform === 'facebook') return readFacebook(account);
  return fromChannel(await readYouTubeChannelProfile(account));
}

function unsupportedNetwork(platform: string): ProfileRefusal {
  const name = networkName(platform);
  return refuse(
    'profile_unsupported',
    409,
    `Antwork does not read or change ${name} profiles (bio, name, picture, banner): its API does not offer them to Antwork. The user changes it in ${elsewhere(platform)}.`,
    { platform, editable: [] },
  );
}

/** Read an account's profile. Any workspace member may. */
export async function readAccountProfile(input: {
  workspaceId: string;
  accountId: string;
  actorId: string;
}): Promise<ProfileRead | ProfileRefusal> {
  const { workspaceId, accountId, actorId } = input;
  const loaded = await loadAccount(workspaceId, accountId);
  if (!loaded || !(await isWorkspaceMember(actorId, workspaceId))) return notFound(accountId);
  const { account } = loaded;
  const platform = String(account.platform ?? '');
  if (!READABLE.has(platform)) return unsupportedNetwork(platform);
  if (!tokenCanPublish(account.tokenHealthStatus)) {
    return refuse('reconnect_for_profile', 409, `This ${networkName(platform)} account needs to be reconnected before its profile can be read.`, {
      platform,
      reconnect: { platform, accountId },
    });
  }
  const { ownerId } = await workspaceFacts(workspaceId);
  try {
    const profile = await readNetworkProfile(account, platform);
    return { ok: true, accountId, platform, profile, editable: editableFields(platform, ownerId), editElsewhere: elsewhere(platform) };
  } catch (error) {
    // error-reporting: log-only — a network's refusal is answered with a code; anything else is rethrown to the route's serverErrorResponse.
    return networkRefusal(error, account, platform, 'read');
  }
}

function isWebLink(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    // error-reporting: log-only — not a URL, refused as invalid_profile by the caller.
    return false;
  }
}

const IMAGE_TYPES: Record<string, string> = { 'image/jpeg': 'image/jpeg', 'image/jpg': 'image/jpeg', 'image/png': 'image/png' };

function sniffImage(body: Buffer): string | null {
  if (body.length >= 3 && body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff) return 'image/jpeg';
  if (body.length >= 8 && body.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  return null;
}

/** The banner image, fetched and checked before YouTube is called. */
export async function readBannerImage(
  url: string,
  fetchImage: typeof ssrfSafeFetch = ssrfSafeFetch,
): Promise<{ ok: true; body: Buffer; contentType: string } | { ok: false; reason: string }> {
  try {
    const image = await fetchImage(url, { maxBytes: YOUTUBE_BANNER_MAX_BYTES + 1, timeoutMs: 20_000 });
    if (!image.ok) return { ok: false, reason: `the image link answered HTTP ${image.status}` };
    if (image.body.length > YOUTUBE_BANNER_MAX_BYTES) return { ok: false, reason: "the image is over YouTube's 6 MB banner limit" };
    const declared = (image.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const contentType = IMAGE_TYPES[declared] ?? sniffImage(image.body);
    if (!contentType) return { ok: false, reason: 'a banner must be a JPEG or PNG image' };
    return { ok: true, body: image.body, contentType };
  } catch (error) {
    // error-reporting: log-only — an unreachable or oversized link is the caller's invalid_profile, with this reason.
    return { ok: false, reason: error instanceof Error ? error.message : 'the image could not be fetched' };
  }
}

/**
 * Change an account's profile. Refused before any network call when the
 * role, the account, the workspace's approval setting or the network does not
 * allow every field asked; nothing is half-applied by Antwork's own checks.
 */
export async function updateAccountProfile(input: {
  workspaceId: string;
  accountId: string;
  actorId: string;
  change: ProfileChange;
  fetchImage?: typeof ssrfSafeFetch;
}): Promise<ProfileChanged | ProfileRefusal> {
  const { workspaceId, accountId, actorId, change } = input;
  const asked = changedFields(change);
  if (!asked.length) {
    return refuse('invalid_profile', 400, 'Nothing to change: give displayName, bio, website, avatarUrl or bannerUrl.');
  }
  const loaded = await loadAccount(workspaceId, accountId);
  if (!loaded || !(await isWorkspaceMember(actorId, workspaceId))) return notFound(accountId);
  const { account, raw } = loaded;
  const platform = String(account.platform ?? '');
  if (!(await canInWorkspace(actorId, workspaceId, 'edit_settings'))) {
    return refuse('role_forbidden', 403, "Your role in this workspace does not allow changing an account's profile.", { platform });
  }
  const paused = pausedAccountRefusal(raw, workspaceId);
  if (paused) return refuse('account_paused', 409, paused.message, { platform, chooseActiveUrl: paused.chooseActiveUrl });
  if (!READABLE.has(platform)) return unsupportedNetwork(platform);

  const { ownerId, requireApproval } = await workspaceFacts(workspaceId);
  const editable = editableFields(platform, ownerId);
  const unsupported = unsupportedFieldsRefusal(platform, asked, editable);
  if (unsupported) return unsupported;

  if (requireApproval && (await hasFeature(ownerId ?? actorId, 'approvals'))) {
    return refuse(
      'approval_required',
      409,
      `This workspace holds everything that goes out for a person's approval, and a profile change has no approval step in Antwork. The user changes it in ${elsewhere(platform)}.`,
      { platform, editable },
    );
  }
  if (!tokenCanPublish(account.tokenHealthStatus)) {
    return refuse('reconnect_for_profile', 409, `This ${networkName(platform)} account needs to be reconnected before its profile can change.`, {
      platform,
      reconnect: { platform, accountId },
    });
  }

  // Only YouTube is writable today (`WRITABLE`): its description and banner.
  const bio = typeof change.bio === 'string' ? change.bio.trim() : undefined;
  if (change.bio !== undefined && typeof change.bio !== 'string') {
    return refuse('invalid_profile', 400, 'bio must be text.', { platform });
  }
  if (bio !== undefined) {
    if ([...bio].length > YOUTUBE_CHANNEL_DESCRIPTION_MAX) {
      return refuse('invalid_profile', 400, `The description is ${[...bio].length} characters; YouTube allows ${YOUTUBE_CHANNEL_DESCRIPTION_MAX}.`, { platform });
    }
    if (/[<>]/.test(bio)) return refuse('invalid_profile', 400, 'A YouTube channel description cannot contain < or >.', { platform });
  }
  let banner: { body: Buffer; contentType: string } | undefined;
  if (change.bannerUrl !== undefined) {
    const url = typeof change.bannerUrl === 'string' ? change.bannerUrl.trim() : '';
    if (!isWebLink(url)) return refuse('invalid_profile', 400, 'bannerUrl must be a full https link to a JPEG or PNG image.', { platform });
    const image = await readBannerImage(url, input.fetchImage);
    if (!image.ok) {
      const reason = image.reason.charAt(0).toUpperCase() + image.reason.slice(1);
      return refuse(
        'invalid_profile',
        400,
        `${reason}. A YouTube banner is a JPEG or PNG of at most 6 MB, 16:9, at least 2048 × 1152 pixels (2560 × 1440 recommended).`,
        { platform },
      );
    }
    banner = { body: image.body, contentType: image.contentType };
  }

  try {
    const channel = await updateYouTubeChannelProfile(account, { ...(bio !== undefined ? { description: bio } : {}), ...(banner ? { banner } : {}) });
    console.info(`[profile] youtube ${asked.join(',')} changed for account ${accountId}`);
    return {
      ok: true,
      accountId,
      platform,
      profile: fromChannel(channel),
      editable,
      editElsewhere: elsewhere(platform),
      changed: asked,
    };
  } catch (error) {
    // error-reporting: log-only — a network's refusal is answered with a code; anything else is rethrown to the route's serverErrorResponse.
    return networkRefusal(error, account, platform, 'change');
  }
}
