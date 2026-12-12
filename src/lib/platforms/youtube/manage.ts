import type { SocialAccount } from '@/types/database';
import { truncateChars } from '../common/truncate';
import { isInsufficientScope } from './analytics';
import { isYouTubeTokenExpired, refreshYouTubeToken } from './token';
import type { YouTubeCaptionInput } from './captions';

/**
 * Changes to a video already on the channel (#2766): its title,
 * description, tags and spoken language (#2947), its caption tracks, and the
 * playlist it sits in.
 *
 *   title/description, tags, defaultAudioLanguage
 *                      videos.list?part=snippet, then videos.update?part=snippet
 *                      (the whole snippet goes back: categoryId is required,
 *                      tags and the language would otherwise be wiped)
 *   captions           POST upload/youtube/v3/captions?part=snippet&uploadType=multipart
 *   playlist           playlists.list?mine=true (or ?id=), playlists.insert when
 *                      a named one is missing, then playlistItems.insert
 *
 *   thumbnail          POST upload/youtube/v3/thumbnails/set (youtube.upload only)
 *
 * Every one of them but the thumbnail needs `youtube.force-ssl` (or `youtube`), a SENSITIVE
 * scope asked only where `youtube-scopes.ts` says so (`YOUTUBE_REPLIES_LIVE`). A token without it
 * answers 403 `insufficientPermissions`, thrown as `YouTubeScopeMissingError`
 * so callers answer "reconnect YouTube", never a raw 403.
 *
 * Out of reach of the Data API, so never offered: end screens, the Shorts
 * related video, playlist order beyond appending, channel homepage sections.
 *
 * At the end, the channel's own profile (MCP `update_profile`): read it, and
 * change its description and banner (the channel name and picture are not
 * writable through the Data API).
 */

const API = 'https://www.googleapis.com/youtube/v3';
const UPLOAD_API = 'https://www.googleapis.com/upload/youtube/v3';

export const YOUTUBE_TITLE_MAX = 100;
export const YOUTUBE_DESCRIPTION_MAX = 5000;
export const PLAYLIST_NAME_MAX = 150;

/** The token lacks `youtube.force-ssl`: the channel has to reconnect and grant it. */
export class YouTubeScopeMissingError extends Error {
  constructor(detail: string) {
    super(`YouTube needs the channel reconnected to allow this change (youtube.force-ssl). ${detail}`.trim());
    this.name = 'YouTubeScopeMissingError';
  }
}

/** YouTube refused the change; `message` carries its words. */
export class YouTubeManageError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'YouTubeManageError';
  }
}

type FetchImpl = typeof fetch;

/** One Data API call with the channel's token: a 401 refreshes once; a missing scope throws `YouTubeScopeMissingError`. */
async function ytCall<T>(account: SocialAccount, url: string, init: RequestInit = {}, fetchImpl: FetchImpl = fetch): Promise<T> {
  let token = account.accessToken;
  if (isYouTubeTokenExpired(account) && account.refreshToken) {
    try {
      token = await refreshYouTubeToken(account);
    } catch (error) {
      // error-reporting: log-only — the 401 below retries the refresh and a dead token is a reconnect
      console.warn('[youtube manage] token refresh failed before the call:', error);
    }
  }
  const send = (t: string | undefined) =>
    fetchImpl(url, {
      ...init,
      headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${t ?? ''}` },
      signal: AbortSignal.timeout(30_000),
    });

  let res = await send(token);
  if (res.status === 401 && account.refreshToken) {
    let fresh: string;
    try {
      fresh = await refreshYouTubeToken(account);
    } catch (error) {
      // error-reporting: log-only — a refresh Google refuses is a reconnect, answered as one
      throw new YouTubeManageError(
        `The YouTube connection has expired; reconnect the channel. ${error instanceof Error ? error.message : ''}`.trim(),
        401,
      );
    }
    res = await send(fresh);
  }
  if (res.ok) {
    const text = await res.text();
    return (text ? JSON.parse(text) : {}) as T;
  }
  const detail = await res
    .text()
    // error-reporting: log-only — an unreadable error body still answers with the status below.
    .catch(() => '');
  if (res.status === 403) {
    let body: unknown = null;
    try {
      body = JSON.parse(detail);
    } catch {
      // error-reporting: log-only — a body that is not JSON is read by its status below
    }
    if (isInsufficientScope(body)) throw new YouTubeScopeMissingError('');
  }
  throw new YouTubeManageError(`YouTube API error (${res.status}): ${googleMessage(detail)}`, res.status);
}

/** Google's own sentence from an error body, else the body's start. */
function googleMessage(detail: string): string {
  try {
    const message = (JSON.parse(detail) as { error?: { message?: unknown } })?.error?.message;
    if (typeof message === 'string' && message) return message.slice(0, 300);
  } catch {
    // error-reporting: log-only — not JSON, the raw text is the message
  }
  return detail.slice(0, 300);
}

interface VideoSnippet {
  title?: string;
  description?: string;
  categoryId?: string;
  tags?: string[];
  defaultLanguage?: string;
  defaultAudioLanguage?: string;
}

/** What `updateYouTubeVideoSnippet` can change; an absent key keeps YouTube's current value. */
export interface YouTubeSnippetChange {
  title?: string;
  description?: string;
  /** Replaces the video's tags; an empty list clears them. */
  tags?: string[];
  /** The spoken language, a BCP-47 code. */
  defaultAudioLanguage?: string;
}

/**
 * Change a live video's title, description, tags or spoken language. The
 * current snippet is read first and sent back whole, since videos.update
 * replaces every snippet field.
 */
export async function updateYouTubeVideoSnippet(
  account: SocialAccount,
  videoId: string,
  change: YouTubeSnippetChange,
  fetchImpl: FetchImpl = fetch,
): Promise<{ title: string; description: string; tags: string[]; defaultAudioLanguage?: string }> {
  const listed = await ytCall<{ items?: Array<{ id: string; snippet?: VideoSnippet }> }>(
    account,
    `${API}/videos?part=snippet&id=${encodeURIComponent(videoId)}`,
    {},
    fetchImpl,
  );
  const current = listed.items?.[0]?.snippet;
  if (!current) throw new YouTubeManageError('YouTube has no video with this id on the channel; it may have been deleted.', 404);

  const title = truncateChars((change.title ?? current.title ?? '').trim(), YOUTUBE_TITLE_MAX);
  const description = truncateChars(change.description ?? current.description ?? '', YOUTUBE_DESCRIPTION_MAX);
  if (!title) throw new YouTubeManageError('A YouTube video needs a title.', 400);
  const tags = change.tags ?? current.tags ?? [];
  const defaultAudioLanguage = change.defaultAudioLanguage ?? current.defaultAudioLanguage;
  const snippet: VideoSnippet = {
    title,
    description,
    categoryId: current.categoryId || '22',
    tags,
    ...(current.defaultLanguage ? { defaultLanguage: current.defaultLanguage } : {}),
    ...(defaultAudioLanguage ? { defaultAudioLanguage } : {}),
  };
  await ytCall(
    account,
    `${API}/videos?part=snippet`,
    { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: videoId, snippet }) },
    fetchImpl,
  );
  return { title, description, tags, ...(defaultAudioLanguage ? { defaultAudioLanguage } : {}) };
}

/**
 * Replace a video's custom thumbnail (`thumbnails.set`), with an image already
 * checked by `readThumbnailImage`. Unlike everything else here it needs only
 * `youtube.upload`, which every connection holds, so it is not behind the
 * `youtube.force-ssl` gate (#3568). Shorts take it too, once processed
 * (Data API revision history, 2026-11-03). Throws `YouTubeManageError`; a 403
 * is a channel without a verified phone number, a 429 too many recent changes.
 */
export async function setYouTubeVideoThumbnail(
  account: SocialAccount,
  videoId: string,
  image: { body: Buffer; contentType: string },
  fetchImpl: FetchImpl = fetch,
): Promise<void> {
  await ytCall(
    account,
    `${UPLOAD_API}/thumbnails/set?videoId=${encodeURIComponent(videoId)}&uploadType=media`,
    { method: 'POST', headers: { 'Content-Type': image.contentType }, body: new Uint8Array(image.body) },
    fetchImpl,
  );
}

/** Upload one caption track to a video. Returns YouTube's caption id. */
export async function uploadYouTubeCaption(
  account: SocialAccount,
  videoId: string,
  caption: YouTubeCaptionInput,
  fetchImpl: FetchImpl = fetch,
): Promise<{ id: string; language: string; name: string }> {
  const boundary = `antwork-${Math.random().toString(36).slice(2)}`;
  const metadata = { snippet: { videoId, language: caption.language, name: caption.name ?? '', isDraft: false } };
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n${caption.srt}\r\n` +
    `--${boundary}--`;
  const created = await ytCall<{ id?: string }>(
    account,
    `${UPLOAD_API}/captions?part=snippet&uploadType=multipart`,
    { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body },
    fetchImpl,
  );
  return { id: created.id ?? '', language: caption.language, name: caption.name ?? '' };
}

/** A YouTube playlist id: `PL…`, `OL…`, `UU…`, `FL…`, `LL…` plus its base64url body. */
const PLAYLIST_ID = /^(PL|OL|UU|FL|LL|RD)[A-Za-z0-9_-]{10,}$/;

interface PlaylistsPage {
  nextPageToken?: string;
  items?: Array<{ id: string; snippet?: { title?: string } }>;
}

/**
 * Put a video in a playlist, named by id or by title. A title is matched
 * case-insensitively among the channel's own playlists and created when
 * missing, with the video's own privacy (public when unknown).
 */
export async function addYouTubeVideoToPlaylist(
  account: SocialAccount,
  videoId: string,
  playlist: string,
  opts: { privacyStatus?: string; fetchImpl?: FetchImpl } = {},
): Promise<{ playlistId: string; title: string; created: boolean }> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const wanted = playlist.trim();
  if (!wanted) throw new YouTubeManageError('The playlist is empty.', 400);

  let playlistId: string | null = null;
  let title = wanted;
  let created = false;

  if (PLAYLIST_ID.test(wanted)) {
    const byId = await ytCall<PlaylistsPage>(account, `${API}/playlists?part=snippet&id=${encodeURIComponent(wanted)}`, {}, fetchImpl);
    const hit = byId.items?.[0];
    if (hit) {
      playlistId = hit.id;
      title = hit.snippet?.title ?? wanted;
    }
  }
  if (!playlistId) {
    const key = wanted.toLowerCase();
    let pageToken: string | undefined;
    for (let page = 0; page < 10 && !playlistId; page++) {
      const url = `${API}/playlists?part=snippet&mine=true&maxResults=50${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
      const data = await ytCall<PlaylistsPage>(account, url, {}, fetchImpl);
      const hit = (data.items ?? []).find((p) => (p.snippet?.title ?? '').trim().toLowerCase() === key);
      if (hit) {
        playlistId = hit.id;
        title = hit.snippet?.title ?? wanted;
      }
      pageToken = data.nextPageToken;
      if (!pageToken) break;
    }
  }
  if (!playlistId) {
    const privacyStatus = ['public', 'unlisted', 'private'].includes(opts.privacyStatus ?? '') ? opts.privacyStatus : 'public';
    const made = await ytCall<{ id?: string }>(
      account,
      `${API}/playlists?part=snippet,status`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ snippet: { title: truncateChars(wanted, PLAYLIST_NAME_MAX) }, status: { privacyStatus } }),
      },
      fetchImpl,
    );
    if (!made.id) throw new YouTubeManageError('YouTube created the playlist without an id.', 502);
    playlistId = made.id;
    created = true;
  }

  await ytCall(
    account,
    `${API}/playlistItems?part=snippet`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ snippet: { playlistId, resourceId: { kind: 'youtube#video', videoId } } }),
    },
    fetchImpl,
  );
  return { playlistId, title, created };
}

/** YouTube's limit for a channel description (`brandingSettings.channel.description`). */
export const YOUTUBE_CHANNEL_DESCRIPTION_MAX = 1000;

interface ChannelBranding {
  channel?: Record<string, unknown> & { title?: string; description?: string };
  image?: Record<string, unknown> & { bannerExternalUrl?: string };
}

interface ChannelItem {
  id: string;
  snippet?: { title?: string; customUrl?: string; description?: string; thumbnails?: Record<string, { url?: string }> };
  brandingSettings?: ChannelBranding;
}

/** The channel's own id when we stored one (`UC…`), so a token with several brand channels reads the connected one. */
function channelSelector(account: SocialAccount): string {
  return account.accountId?.startsWith('UC') ? `id=${encodeURIComponent(account.accountId)}` : 'mine=true';
}

async function readChannel(account: SocialAccount, fetchImpl: FetchImpl): Promise<ChannelItem> {
  const listed = await ytCall<{ items?: ChannelItem[] }>(
    account,
    `${API}/channels?part=snippet,brandingSettings&${channelSelector(account)}`,
    {},
    fetchImpl,
  );
  const channel = listed.items?.[0];
  if (!channel) throw new YouTubeManageError('YouTube has no channel for this connection; it may have been deleted.', 404);
  return channel;
}

export interface YouTubeChannelProfile {
  channelId: string;
  title: string;
  handle?: string;
  description: string;
  avatarUrl?: string;
  bannerUrl?: string;
}

function channelProfile(channel: ChannelItem): YouTubeChannelProfile {
  const thumbs = channel.snippet?.thumbnails ?? {};
  const avatarUrl = thumbs.high?.url ?? thumbs.medium?.url ?? thumbs.default?.url;
  const bannerUrl = channel.brandingSettings?.image?.bannerExternalUrl;
  return {
    channelId: channel.id,
    title: channel.snippet?.title ?? channel.brandingSettings?.channel?.title ?? '',
    ...(channel.snippet?.customUrl ? { handle: channel.snippet.customUrl } : {}),
    description: channel.brandingSettings?.channel?.description ?? channel.snippet?.description ?? '',
    ...(avatarUrl ? { avatarUrl } : {}),
    ...(bannerUrl ? { bannerUrl } : {}),
  };
}

/**
 * The channel's public profile: `channels.list?part=snippet,brandingSettings`
 * (`youtube.readonly`, which every connection holds).
 */
export async function readYouTubeChannelProfile(account: SocialAccount, fetchImpl: FetchImpl = fetch): Promise<YouTubeChannelProfile> {
  return channelProfile(await readChannel(account, fetchImpl));
}

/** What `updateYouTubeChannelProfile` changes; an absent key keeps the channel's value. */
export interface YouTubeChannelChange {
  description?: string;
  /** A JPEG or PNG already checked by the caller (16:9, at least 2048 × 1152 px, at most 6 MB). */
  banner?: { body: Buffer; contentType: string };
}

/**
 * Change the channel's description and banner, the two parts of a channel's
 * profile the Data API lets an app write. The name and the profile picture
 * are not writable through it.
 *
 *   banner       POST upload/youtube/v3/channelBanners/insert → its url
 *   both         channels.list?part=brandingSettings, then
 *                channels.update?part=brandingSettings with the whole part
 *                (an absent property is cleared), the description and
 *                `image.bannerExternalUrl` changed
 *
 * `channels.update` needs `youtube.force-ssl` (`YouTubeScopeMissingError`
 * without it); the banner upload alone takes `youtube.upload`.
 */
export async function updateYouTubeChannelProfile(
  account: SocialAccount,
  change: YouTubeChannelChange,
  fetchImpl: FetchImpl = fetch,
): Promise<YouTubeChannelProfile> {
  const channel = await readChannel(account, fetchImpl);
  let bannerExternalUrl: string | undefined;
  if (change.banner) {
    const uploaded = await ytCall<{ url?: string }>(
      account,
      `${UPLOAD_API}/channelBanners/insert?uploadType=media`,
      { method: 'POST', headers: { 'Content-Type': change.banner.contentType }, body: new Uint8Array(change.banner.body) },
      fetchImpl,
    );
    if (!uploaded.url) throw new YouTubeManageError('YouTube took the banner but returned no address for it.', 502);
    bannerExternalUrl = uploaded.url;
  }
  const current = channel.brandingSettings ?? {};
  const brandingSettings: ChannelBranding = {
    channel: {
      ...(current.channel ?? {}),
      ...(change.description !== undefined ? { description: change.description } : {}),
    },
    ...(current.image || bannerExternalUrl
      ? { image: { ...(current.image ?? {}), ...(bannerExternalUrl ? { bannerExternalUrl } : {}) } }
      : {}),
  };
  const updated = await ytCall<ChannelItem>(
    account,
    `${API}/channels?part=brandingSettings`,
    { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: channel.id, brandingSettings }) },
    fetchImpl,
  );
  return channelProfile({ ...channel, brandingSettings: updated.brandingSettings ?? brandingSettings });
}
