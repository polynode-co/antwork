import { getAdminDb } from '@/lib/firebase-admin';
import { EVENTS } from '@/lib/events';
import { captureServer } from '@/lib/server-analytics';
import { composeUrl } from '@/lib/compose/compose-focus';
import { getMediaDurationsByUrl } from '@/lib/media/media-durations';
import { classifyMedia, detectMediaTypeFromUrl, getMediaTypesByUrl } from '@/lib/media/media-types';
import { loadTikTokCreatorInfo } from './creator-info-server';
import { TikTokCreatorInfoError, type TikTokCreatorInfo, type TikTokCreatorInfoFailure } from './creator-info';
import { TIKTOK_LAST_SETTINGS_FIELD, rememberTikTokSettings } from './last-settings';
import {
  isTikTokSendToApp,
  parseTikTokSendToApp,
  parseTikTokSettings,
  tiktokChoices,
  tiktokConfigToInput,
  tiktokLastUsed,
  tiktokMediaKind,
  type TikTokMediaKind,
} from './post-settings';

/**
 * A TikTok post sent from a chat (MCP `publish_post` / `schedule_post`) or the
 * API (`/publish`, `/schedule`, the campaign twins, `posts[].options`): the
 * user's choices for this one post, checked against creator info fetched now.
 *
 * - No choices given and none stored: refused with `tiktok_choices_needed`,
 *   which carries everything the caller must ask (`tiktokChoices`).
 * - Choices given: parsed by `post-settings.ts`; anything missing, invalid, not
 *   offered or without `userConsented: true` is refused with the same code,
 *   its `problems` and the choices again. Valid ones replace whatever the post
 *   held for TikTok and are written to this post only.
 * - `{useLast: true, userConsented: true}`: the account's last answers
 *   (`tiktokLastSettings`), offered in the refusal as `lastUsed`, applied once
 *   the user said yes to them for this post. One tap, never silent: without
 *   both keys nothing stored is used. Nothing usable stored: the refusal.
 * - Valid answers are remembered on the account for the next post's offer.
 * - None given, but the owner already chose them in the composer: the post
 *   goes as before; the publisher re-checks them against creator info.
 * - `{sendToApp: true}`: the post goes to the creator's TikTok app to finish
 *   there (`TIKTOK_SEND_TO_APP`); no other choice is asked or taken, and no
 *   creator info is read.
 * - TikTok will not let the creator post now: `tiktok_creator_unavailable`,
 *   whose `nextStep` says which kind (`creatorUnavailableNextStep`).
 */

type Json = Record<string, unknown>;

export type TikTokSettingsCaller = 'mcp' | 'api';

export interface TikTokDispatchInput {
  postId: string | null;
  post: Json;
  workspaceId: string;
  /** The caller's answers for this post; undefined when none were sent. */
  settings: unknown;
  caller: TikTokSettingsCaller;
  /** The account doc, when the caller already read it. */
  account?: Json;
  /** The send this is for, which words `tiktok_creator_unavailable`'s advice. */
  action?: 'publish' | 'schedule';
}

export type TikTokDispatchOutcome =
  | { ok: true; post: Json; platformMetadata: Json | null }
  | { ok: false; refusal: Json };

const isObject = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Whether the post already holds its owner's choice for its TikTok account: a
 * privacy level, or sending it to the TikTok app to finish there.
 */
export function storedTikTokChoice(post: Json): boolean {
  const accountId = typeof post.accountId === 'string' ? post.accountId : '';
  const metadata = isObject(post.platformMetadata) ? post.platformMetadata : {};
  const entry = isObject(metadata[accountId]) ? (metadata[accountId] as Json) : {};
  return isTikTokSendToApp(entry) || (typeof entry.privacyLevel === 'string' && !!entry.privacyLevel);
}

function postContent(post: Json): { text: string; mediaUrls: string[] } {
  const content = isObject(post.content) ? post.content : {};
  const text = typeof post.text === 'string' ? post.text : typeof content.text === 'string' ? content.text : '';
  const raw = Array.isArray(post.mediaUrls) ? post.mediaUrls : Array.isArray(content.mediaUrls) ? content.mediaUrls : [];
  return { text, mediaUrls: raw.filter((u): u is string => typeof u === 'string' && !!u) };
}

/** The longest recorded length of the post's videos, when the library knows it. */
export async function longestVideo(workspaceId: string, mediaUrls: string[]): Promise<number | null> {
  const videos = mediaUrls.filter((u) => detectMediaTypeFromUrl(u) !== 'image');
  if (!videos.length) return null;
  const durations = await getMediaDurationsByUrl(workspaceId, videos);
  const values = [...durations.values()].filter((v) => Number.isFinite(v) && v > 0);
  return values.length ? Math.max(...values) : null;
}

/**
 * What the post is to TikTok, a video or photos, which decides the choices it
 * is asked (`interactionsFor`). A file whose URL shows no extension is looked
 * up in the library.
 */
async function postMediaKind(workspaceId: string, mediaUrls: string[]): Promise<TikTokMediaKind> {
  const unknown = mediaUrls.filter((u) => detectMediaTypeFromUrl(u) === null);
  const known = unknown.length ? await getMediaTypesByUrl(workspaceId, unknown) : null;
  return tiktokMediaKind(mediaUrls.map((u) => classifyMedia(u, known)));
}

/**
 * The choices a TikTok draft's `settingsRequired` carries (`tiktokChoices`),
 * the ones a send without settings would refuse with, so the AI asks while
 * the user reviews the draft instead of learning them from a failing send
 * (`tiktok_choices_needed`). Without
 * `preview` (the draft is beside it) or `nextStep` (the notice's own says what
 * to do). Null when TikTok or the account does not answer: the send asks then.
 */
export async function draftTikTokChoices(accountId: string, workspaceId: string, mediaUrls: string[]): Promise<Json | null> {
  try {
    const snap = await getAdminDb().collection('social_accounts').doc(accountId).get();
    if (!snap.exists) return null;
    const accountData = (snap.data() ?? {}) as Json;
    const creator = await loadTikTokCreatorInfo(accountId, accountData);
    const mediaKind = await postMediaKind(workspaceId, mediaUrls);
    const videoDurationSec = mediaKind === 'photo' ? null : await longestVideo(workspaceId, mediaUrls);
    const lastUsed = tiktokLastUsed(accountData[TIKTOK_LAST_SETTINGS_FIELD], creator, { mediaKind });
    const choices = tiktokChoices(creator, { mediaKind, videoDurationSec, preview: { text: '', mediaUrls: [] }, caller: 'mcp', lastUsed });
    delete choices.preview;
    delete choices.nextStep;
    return choices;
  } catch (error) {
    // error-reporting: log-only — an offer on a saved draft; TikTok's own
    // answer (rate limit, dead token) or a failed fetch. The send asks again.
    console.warn('[tiktok] creator_info for a draft failed:', error instanceof Error ? error.message : error);
    return null;
  }
}

/**
 * What to do about a `tiktok_creator_unavailable`. It is TikTok's state, not
 * the user's settings: one account scheduled a burst of posts within minutes and TikTok's
 * rate limit answered the last of them (2026-11-08), while the
 * advice told a schedule_post caller to "schedule the post for later". The
 * advice now says which state it is and never to change or re-ask the
 * settings, which were not the problem.
 */
export function creatorUnavailableNextStep(
  kind: TikTokCreatorInfoFailure,
  action: 'publish' | 'schedule' | undefined,
  param: string,
): string {
  const mcp = param === 'tiktok_settings';
  const keep = `This is not about the TikTok settings: do not change them or ask the user again; send the same \`${param}\` when you retry.`;
  if (kind === 'reconnect') {
    return `The TikTok account needs reconnecting${mcp ? ' (get_connection_urls gives the link)' : ''}. Retrying, or other settings, will not help until it is.`;
  }
  if (kind === 'rate_limited') {
    return `TikTok is limiting how often this creator's posting options can be read (many posts in a row). ${keep} ` +
      'Wait a few minutes, then make the same call once' +
      (mcp ? '; send several posts in one call (post_ids or schedules) instead of one call each.' : '.');
  }
  const when = kind === 'daily_cap' ? 'tomorrow' : 'later (in an hour or more)';
  const instead =
    action === 'publish'
      ? `Schedule the post for ${when} instead of publishing now, or tell the user.`
      : action === 'schedule'
        ? `Try this schedule again ${when}, or tell the user.`
        : `Try again ${when}, or tell the user.`;
  return `This is TikTok's own answer for this creator right now (${
    kind === 'daily_cap' ? 'its daily posting cap' : kind === 'blocked' ? 'TikTok is holding the account back from posting' : 'TikTok did not answer'
  }); the same call returns it again now. ${keep} ${instead}`;
}

/** The answer, before anything about the post is committed. */
export async function resolveTikTokDispatch(input: TikTokDispatchInput): Promise<TikTokDispatchOutcome> {
  const { postId, post, workspaceId, settings, caller } = input;
  const platform = String(post.platform ?? '').toLowerCase();
  const param = caller === 'mcp' ? 'tiktok_settings' : 'tiktokSettings';

  if (platform !== 'tiktok') {
    if (settings === undefined || settings === null) return { ok: true, post, platformMetadata: null };
    return {
      ok: false,
      refusal: { error: 'invalid_option', message: `\`${param}\` applies only to a TikTok post; this post is for ${platform || 'no platform'}.`, postId },
    };
  }
  const hasSettings = settings !== undefined && settings !== null;
  if (!hasSettings && storedTikTokChoice(post)) return { ok: true, post, platformMetadata: null };

  const accountId = typeof post.accountId === 'string' ? post.accountId : '';
  // No account: the other guards answer (an unbound post, a dead account).
  if (!accountId) return { ok: true, post, platformMetadata: null };
  const settingsUrl = composeUrl(workspaceId, postId, 'settings');
  const base: Json = { platform: 'tiktok', postId };
  if (settingsUrl) base.settingsUrl = settingsUrl;

  let accountData = input.account;
  if (!accountData) {
    const accountDoc = await getAdminDb().collection('social_accounts').doc(accountId).get();
    accountData = accountDoc.exists ? (accountDoc.data() as Json) : undefined;
  }
  if (!accountData) {
    // Nothing to check settings against. Without settings the other guards
    // answer (account health); with them, they cannot be accepted unchecked.
    if (!hasSettings) return { ok: true, post, platformMetadata: null };
    return {
      ok: false,
      refusal: { error: 'tiktok_creator_unavailable', message: 'This TikTok account is not connected. Reconnect it; nothing was posted.', ...base },
    };
  }

  // Finish it in the TikTok app: no Direct Post choice to check, so no
  // creator info to fetch. Written to this post only, never remembered as the
  // account's usual settings (those are the Direct Post answers it offers).
  const toApp = parseTikTokSendToApp(settings);
  if (toApp) {
    if (!toApp.ok) {
      return {
        ok: false,
        refusal: {
          error: 'tiktok_choices_needed',
          message:
            'These TikTok settings cannot be used for this post: ' +
            toApp.problems.map((p) => `${p.field}: ${p.message}`).join('; ') +
            ' Nothing was posted.',
          ...base,
          problems: toApp.problems,
        },
      };
    }
    const metadata = isObject(post.platformMetadata) ? { ...post.platformMetadata } : {};
    metadata[accountId] = toApp.config;
    const actor = typeof post.createdBy === 'string' ? post.createdBy : typeof post.ownerId === 'string' ? post.ownerId : null;
    void captureServer(actor, EVENTS.TIKTOK_SETTINGS_CONFIRMED, { via: 'send_to_app', caller, post_id: postId, workspace_id: workspaceId });
    return { ok: true, post: { ...post, platformMetadata: metadata }, platformMetadata: metadata };
  }

  let creator: TikTokCreatorInfo;
  try {
    creator = await loadTikTokCreatorInfo(accountId, accountData);
  } catch (error) {
    // error-reporting: log-only — TikTok's own answer (rate limit, the day's
    // cap, a dead token) or a failed third-party fetch: the refusal says it.
    const known = error instanceof TikTokCreatorInfoError;
    const message = known ? error.message : 'TikTok did not answer with this creator\'s posting options. Try again later.';
    const kind: TikTokCreatorInfoFailure = known ? error.kind : 'unavailable';
    console.warn('[tiktok] creator_info before dispatch failed:', message);
    return {
      ok: false,
      refusal: {
        error: 'tiktok_creator_unavailable',
        message: `${message} Nothing was posted.`,
        nextStep: creatorUnavailableNextStep(kind, input.action, param),
        ...base,
      },
    };
  }

  const { text, mediaUrls } = postContent(post);
  const mediaKind = await postMediaKind(workspaceId, mediaUrls);
  const videoDurationSec = mediaKind === 'photo' ? null : await longestVideo(workspaceId, mediaUrls);
  const lastUsed = tiktokLastUsed(accountData[TIKTOK_LAST_SETTINGS_FIELD], creator, { mediaKind });
  const choices = tiktokChoices(creator, { mediaKind, videoDurationSec, preview: { text, mediaUrls }, caller, lastUsed });
  const nickname = creator.nickname ? ` as ${creator.nickname}` : '';
  const askAgain = `Calling again without \`${param}\` returns this same answer; stop and ask the user.`;
  // One call per video would ask the user once per video (#3047).
  const batch =
    caller === 'mcp' ? ' Several TikTok posts for this account? Send them in one call (post_ids or schedules): the user answers once for all.' : '';
  // An unattended run (an automation, a scheduled job) has no one to ask: a
  // Make.com scenario retried the refusal instead of handing the post to its
  // owner.
  const unattended = settingsUrl
    ? ` With no person in this conversation to answer (an automation), stop retrying: the owner chooses them at ${settingsUrl} and the post waits as it is.`
    : ' With no person in this conversation to answer (an automation), stop retrying: the owner chooses them in Antwork and the post waits as it is.';

  if (!hasSettings) {
    return {
      ok: false,
      refusal: {
        error: 'tiktok_choices_needed',
        message: lastUsed
          ? `TikTok needs the account owner's yes for this post (posting${nickname}). Ask ONE question: post with their usual ` +
            `TikTok settings (${(choices.lastUsed as { summary: string }).summary})? On yes, call again with ` +
            `\`${param}: {"useLast": true, "userConsented": true}\`; on no, ask each choice in \`tiktokChoices\`. ${askAgain}${batch}${unattended}`
          : `TikTok needs the account owner's own choices for this post (posting${nickname}). ` +
            `Ask the user each one in \`tiktokChoices\` and call again with \`${param}\`. Never choose for them. ${askAgain}${batch}${unattended}`,
        ...base,
        tiktokChoices: choices,
      },
    };
  }

  let answers: unknown = settings;
  const reused = isObject(settings) && settings.useLast === true;
  if (reused) {
    const extra = Object.keys(settings).filter((k) => k !== 'useLast' && k !== 'userConsented');
    if (settings.userConsented !== true || extra.length || !lastUsed) {
      const why = extra.length
        ? `\`useLast\` goes alone with \`userConsented: true\`; to change a choice, send every choice instead (${extra.join(', ')}).`
        : settings.userConsented !== true
          ? 'Send `userConsented: true` with `useLast` only once the user said yes to their usual settings for this post.'
          : 'This account has no last settings that still apply. Ask the user each choice.';
      return {
        ok: false,
        refusal: {
          error: 'tiktok_choices_needed',
          message: `${why} Nothing was posted.`,
          ...base,
          problems: [{ field: 'useLast', code: settings.userConsented !== true ? 'consent_required' : 'invalid_shape', message: why }],
          tiktokChoices: choices,
        },
      };
    }
    answers = { ...tiktokConfigToInput(lastUsed, { mediaKind }), userConsented: true };
  }

  const parsed = parseTikTokSettings(answers, creator, { mediaKind, videoDurationSec });
  if (!parsed.ok) {
    return {
      ok: false,
      refusal: {
        error: 'tiktok_choices_needed',
        message:
          `These TikTok settings cannot be used for this post${nickname}: ` +
          parsed.problems.map((p) => `${p.field}: ${p.message}`).join('; ') +
          ` Ask the user again; nothing was posted.`,
        ...base,
        problems: parsed.problems,
        tiktokChoices: choices,
      },
    };
  }

  // This post's TikTok entry, and the account's offer for the next post.
  const metadata = isObject(post.platformMetadata) ? { ...post.platformMetadata } : {};
  metadata[accountId] = parsed.config;
  await rememberTikTokSettings(accountId, parsed.config, mediaKind);
  const actor = typeof post.createdBy === 'string' ? post.createdBy : typeof post.ownerId === 'string' ? post.ownerId : null;
  void captureServer(actor, EVENTS.TIKTOK_SETTINGS_CONFIRMED, {
    via: reused ? 'reuse' : 'answered',
    caller,
    post_id: postId,
    workspace_id: workspaceId,
  });
  return { ok: true, post: { ...post, platformMetadata: metadata }, platformMetadata: metadata };
}

/**
 * A TikTok entry of `POST /api/v1/posts`' `posts[]` form that goes out now or
 * at `scheduledFor`: its `options` are this post's settings, in the send
 * endpoints' shape. Null for a draft, or an entry not for TikTok: settings are
 * given when a post is sent, so a draft's are refused by `prepareDraft`
 * (`tiktok_settings_need_the_creator`), as MCP's `create_post` refuses them.
 */
export async function resolveTikTokEntry(
  spec: { accountId: string; text?: string | null; mediaUrls?: string[]; platformOptions?: unknown },
  account: Json | undefined,
  workspaceId: string,
  isDraft: boolean,
): Promise<{ ok: true; config: Json | null } | { ok: false; refusal: Json } | null> {
  if (!account || String(account.platform ?? '').toLowerCase() !== 'tiktok') return null;
  // An account that is not this workspace's is `prepareDraft`'s to refuse.
  if (account.workspaceId !== workspaceId || !account.isActive) return null;
  if (isDraft) return null;
  const options = spec.platformOptions;
  const given = isObject(options) && Object.keys(options).length > 0;
  const outcome = await resolveTikTokDispatch({
    postId: null,
    post: { platform: 'tiktok', accountId: spec.accountId, content: { text: spec.text ?? '', mediaUrls: spec.mediaUrls ?? [] } },
    workspaceId,
    settings: given ? options : undefined,
    caller: 'api',
    account,
  });
  if (!outcome.ok) return outcome;
  const metadata = outcome.platformMetadata as Record<string, Json> | null;
  return { ok: true, config: metadata?.[spec.accountId] ?? null };
}
