/**
 * Can this post go out as it stands, and if not, what does the model need to
 * hear? One server-side answer for every write path.
 *
 * `assessPost(post, { phase: 'draft' })` is what a fresh draft's result says
 * about itself: the character count, the media it still needs, the TikTok
 * audience still to choose, the YouTube title it will get, what its @mentions
 * will do. Nothing there refuses; it tells the model in the turn it drafts.
 *
 * `assessPost(post, { phase: 'dispatch' })` is the refusal a publish, schedule
 * or retry returns before anything is committed: over the limit, no text, the
 * required media missing or the wrong kind, a video over the platform's
 * length, no TikTok audience. Null means it can go.
 *
 * A port of the Python the MCP tools run today (`_char_limit_info`,
 * `_publish_blockers`, `_campaign_dispatch_guards` and the hint block of
 * `_draft_one_post` in agent-service `server.py`, and the `check_*` / `draft_*`
 * helpers of `platform_rules.py`). It is stricter than the web routes in
 * places — the media requirement is the composer's three-way branch, an
 * extension-less URL is classified from the library — and that strictness is
 * the point: MCP refusals must not weaken when the writes move here.
 * `test/fixtures/mcp-write-contract.json` is the Python's output over every
 * platform; `post-readiness-contract.test.ts` requires this to match it.
 *
 * PR 0 of the MCP-writes-via-Next plan: nothing calls this yet. PR 1-4 wire it
 * into the internal routes; PR 5 deletes the Python.
 */

import { threadPartsFor, threadPartsProblem, threadPartsProblemMessage } from '@/lib/platforms/common/thread-chain';
import rules from '@/lib/platforms/common/platform-rules.json';
import {
  findMediaCountProblem,
  findMediaMixProblem,
  getPlatformSpecs,
  isTextRequired,
  mediaCountMessage,
  mediaMixMessage,
  publishTypeFor,
  type MediaType,
} from '@/lib/platforms/common/media-specs';
import { findMentions, mentionLimitProblem as mentionLimit, mentionLinking } from '@/lib/platforms/common/mention-rules';
import { cashtagLimitMessage, cashtagLimitProblem } from '@/lib/platforms/common/cashtag-rules';
import {
  checkDurationSeconds,
  checkDurationTooShort,
  maxDurationSecondsFor,
  minDurationSecondsFor,
} from '@/lib/platforms/common/video-duration-check';
import {
  checkMediaFiles,
  mediaFactsNeeded,
  type MediaFacts,
  type MediaFileItem,
} from '@/lib/platforms/common/media-file-rules';
import { weightedLength } from '@/lib/platforms/common/weighted-count';
import {
  FACEBOOK_REEL_MAX_VIDEO_SECONDS,
  FACEBOOK_REEL_MIN_VIDEO_SECONDS,
  reelDurationProblem,
  reelMediaProblem,
} from '@/lib/platforms/facebook/reel-rules';
import { storyDisplayName, storyMaxVideoSeconds } from '@/lib/platforms/common/story-rules';
import { getDerivedTitleWarning, textLimitFor, type Platform } from '@/lib/platforms/common/text-validations';
import { composeUrl } from '@/lib/compose/compose-focus';
import { instagramMediaTags } from '@/lib/platforms/instagram/user-tags';
import { readHeldUsernames, untaggableTagProblem } from '@/lib/platforms/instagram/untaggable-users';
import { instagramReelCoverProblem } from '@/lib/platforms/instagram/reel-cover';
import { instagramCollaboratorsProblem } from '@/lib/platforms/instagram/collaborators';
import { blockedLinkProblem, pinLink, readBlockedLinkKeys } from '@/lib/platforms/pinterest/blocked-links';
import type { UserTag } from '@/types/database';
import { getMediaDurationsByUrl } from '@/lib/media/media-durations';
import { getAdminDb } from '@/lib/firebase-admin';
import {
  NO_SLACK_CHANNEL_MESSAGE,
  SLACK_CHANNEL_REQUIRED,
  chosenSlackChannel,
  slackDefaultChannel,
} from '@/lib/platforms/slack/channels';
import { getMediaFactsByUrl } from '@/lib/media/media-facts';
import { googleBusinessCallToAction } from '@/lib/platforms/google-business/call-to-action';
import { spokenLanguageProblem } from '@/lib/platforms/youtube/captions';
import { TIKTOK_LAST_SETTINGS_FIELD } from '@/lib/platforms/tiktok/last-settings';
import { isTikTokSendToApp, tiktokLastUsed, tiktokLastUsedSummary, tiktokMediaKind, type TikTokMediaKind } from '@/lib/platforms/tiktok/post-settings';
import { classifyMedia, detectMediaTypeFromUrl, getMediaTypesByUrl } from '@/lib/media/media-types';
import { readXTextLimit } from '@/lib/platforms/x/subscription';
import { HASHTAG_FIELD_PLATFORMS, foldHashtags } from './fold-hashtags';
import {
  MEDIA_COUNT_FIX_HINT,
  MEDIA_FIX_HINT,
  MEDIA_MIX_FIX_HINT,
  TIKTOK_PRIVACY_DRAFT_FIX_HINT,
  TIKTOK_PRIVACY_FIX_HINT,
  TIKTOK_PRIVACY_MESSAGE,
  VIDEO_TOO_LONG_FIX_HINT,
  VIDEO_TOO_SHORT_NEXT_STEP,
  MEDIA_FILE_FIX_HINT,
  characterLimitWarning,
  derivedTitleMessage,
  mediaFirstNote,
  mediaNextStepMessage,
  mediaRequirementMessage,
  plainTextMentionsMessage,
  postLinks,
  textRequiredMessage,
  tooManyMentionsMessage,
  unsupportedMediaMessage,
  untaggedLinkedInMentionsMessage,
} from './mcp-hints';

type Json = Record<string, unknown>;

/** A post in either shape: hoisted (`text`, `mediaUrls`) or as stored (`content.*`). */
export interface ReadinessPost {
  id?: string | null;
  workspaceId?: string | null;
  platform?: string | null;
  accountId?: string | null;
  text?: string | null;
  hashtags?: unknown;
  mediaUrls?: unknown;
  userTags?: unknown;
  content?: { text?: string | null; hashtags?: unknown; mediaUrls?: unknown } | null;
  platformMetadata?: unknown;
}

/** The two library reads the checks may make. Injected by tests; Firestore otherwise. */
export interface MediaLookups {
  mediaTypes(workspaceId: string, urls: string[]): Promise<Map<string, string>>;
  mediaDurations(workspaceId: string, urls: string[]): Promise<Map<string, number>>;
  /**
   * Sizes, pixel sizes and frame rates read from the files themselves
   * (`media-facts.ts`). Optional: a lookup set without it skips those checks.
   */
  mediaFacts?(urls: string[], options?: { imageSize?: boolean }): Promise<Map<string, MediaFacts>>;
  /**
   * Whether a Slack account has a channel a post without its own goes to
   * (`slack/channels.ts`). Optional: defaults to a read of the account doc.
   */
  slackHasDefaultChannel?(accountId: string): Promise<boolean>;
  /**
   * A TikTok account's last answers (`tiktokLastSettings`), so a new draft can
   * offer them before the first send. Optional: defaults to a read of the
   * account doc.
   */
  tiktokLastSettings?(accountId: string): Promise<unknown>;
  /**
   * The TikTok choices to ask for a draft (`draftTikTokChoices`), read only
   * when the caller asks for them (`withTikTokChoices`): they cost a TikTok
   * call. Optional: defaults to creator info for the account.
   */
  tiktokChoices?(accountId: string, workspaceId: string, mediaUrls: string[]): Promise<Json | null>;
  /**
   * The Instagram handles this account's last posts could not tag
   * (`untaggable-users.ts`), read only for a post that tags someone.
   * Optional: defaults to a read of the account doc.
   */
  instagramHeldTags?(accountId: string): Promise<ReadonlySet<string>>;
  /**
   * The links Pinterest blocked as spam on this account's last pins
   * (`blocked-links.ts`), each with the time its hold ends (epoch ms), read
   * only for a pin that has a link. Optional: defaults to a read of the
   * account doc.
   */
  pinterestBlockedLinks?(accountId: string): Promise<ReadonlyMap<string, number>>;
  /**
   * An X account's own text limit (25,000 with an X subscription,
   * `x/subscription.ts`), read only for an X post over 280. Optional:
   * defaults to a read of the account doc.
   */
  xTextLimit?(accountId: string): Promise<number | undefined>;
}

/** A Slack account's default channel, read from its doc. An unreadable doc is let through: the publisher decides again. */
async function readSlackHasDefaultChannel(accountId: string): Promise<boolean> {
  try {
    const snap = await getAdminDb().collection('social_accounts').doc(accountId).get();
    return !snap.exists || slackDefaultChannel(snap.data() as Record<string, string>) !== null;
  } catch (error) {
    // error-reporting: log-only — an early courtesy check; the publisher refuses the same post with its own read
    console.warn('[post-readiness] Slack account read failed:', error instanceof Error ? error.message : error);
    return true;
  }
}

/** A TikTok account's last answers, read from its doc. Unreadable: none, and the first send asks each choice. */
async function readTikTokLastSettings(accountId: string): Promise<unknown> {
  try {
    const snap = await getAdminDb().collection('social_accounts').doc(accountId).get();
    return snap.exists ? (snap.data() as Record<string, unknown>)[TIKTOK_LAST_SETTINGS_FIELD] ?? null : null;
  } catch (error) {
    // error-reporting: log-only — a convenience offer on a draft; the send asks each choice without it
    console.warn('[post-readiness] TikTok account read failed:', error instanceof Error ? error.message : error);
    return null;
  }
}

/**
 * Loaded when first used: the TikTok modules read Firestore (and the token
 * refresher) at import, which every importer of this file would pay for.
 */
async function draftTikTokChoices(accountId: string, workspaceId: string, mediaUrls: string[]): Promise<Json | null> {
  const tiktok = await import('@/lib/platforms/tiktok/dispatch-settings');
  return tiktok.draftTikTokChoices(accountId, workspaceId, mediaUrls);
}

const FIRESTORE_LOOKUPS: MediaLookups = {
  mediaTypes: getMediaTypesByUrl,
  mediaDurations: getMediaDurationsByUrl,
  mediaFacts: getMediaFactsByUrl,
  slackHasDefaultChannel: readSlackHasDefaultChannel,
  tiktokLastSettings: readTikTokLastSettings,
  tiktokChoices: draftTikTokChoices,
};

/**
 * What a TikTok draft tells the AI to do with the settings, so the user is
 * asked while they review the caption instead of at the first send
 * (otherwise every first send is a `tiktok_choices_needed` round trip).
 * The choice stays the user's, per post: the offer is a question, and only
 * their yes for this post becomes `useLast` (TikTok's sharing guidelines: no
 * default privacy, consent before each upload).
 */
export function tiktokDraftNextStep(
  lastUsedSummary: string | null,
  settingsUrl?: string | null,
  hasChoices = false,
  mediaKind: TikTokMediaKind = 'video'
): string {
  const link = settingsUrl ? ` They can also choose them at ${settingsUrl}.` : '';
  const options = hasChoices
    ? 'each choice in `tiktokChoices` (no defaults) with its declaration'
    : 'the choices the first send returns';
  if (lastUsedSummary) {
    return (
      'When you show this draft and offer to publish or schedule it, ask in the same message whether to post it ' +
      `with their usual TikTok settings (${lastUsedSummary}). If they say yes to sending it with those, pass ` +
      '`tiktok_settings: {"useLast": true, "userConsented": true}` in that publish_post or schedule_post call. ' +
      `Never assume the yes; if they want changes, ask ${options}.` + link
    );
  }
  if (hasChoices) {
    return (
      'When you show this draft and offer to publish or schedule it, ask the user each choice in `tiktokChoices` ' +
      '(who can see it, each interaction, the commercial disclosure; no defaults) and show the declaration with its ' +
      'links. Send their answers as `tiktok_settings` with `userConsented: true` in that publish_post or ' +
      'schedule_post call. Never choose for them.' + link
    );
  }
  return (
    'When you offer to publish or schedule it, tell the user TikTok needs their own choices for this post ' +
    `(who can see it, comments, ${mediaKind === 'photo' ? '' : 'duet, stitch, '}commercial disclosure): the first publish_post or schedule_post ` +
    'answers `tiktok_choices_needed` with the exact options to ask. Never choose for them.' + link
  );
}

/**
 * A TikTok post's `settingsRequired`: the notice, the account's last answers
 * as an offer, and with `withChoices` the choices themselves (`tiktokChoices`,
 * one TikTok call, cached per account). Null when the post is not TikTok or
 * already has its audience. A Google Business Profile button with no link
 * gets the plain notice. For a fresh draft (`assessPost`) and `get_post`.
 */
export async function tiktokSettingsRequired(
  post: ReadinessPost,
  {
    workspaceId,
    baseUrl,
    lookups = FIRESTORE_LOOKUPS,
    withChoices = false,
  }: { workspaceId: string | null; baseUrl?: string; lookups?: MediaLookups; withChoices?: boolean }
): Promise<Json | null> {
  const platform = post.platform || '';
  const links = postLinks(workspaceId, post.id, baseUrl);
  const notice = draftSettingsNotice(
    platform,
    { accountId: post.accountId, platformMetadata: post.platformMetadata },
    links.settingsUrl
  );
  if (!notice || platform.toLowerCase() !== 'tiktok' || !post.accountId) return notice;
  const read = lookups.tiktokLastSettings ?? readTikTokLastSettings;
  // Checked against no creator info here: the send re-checks them against TikTok's current options.
  const urls = postMediaUrls(post);
  const unclassifiable = urls.filter((u) => detectMediaTypeFromUrl(u) === null);
  const knownTypes = unclassifiable.length ? await lookups.mediaTypes(workspaceId || '', unclassifiable) : null;
  const mediaKind = tiktokMediaKind(urls.map((u) => classifyMedia(u, knownTypes)));
  const last = tiktokLastUsed(await read(post.accountId), null, { mediaKind });
  const summary = last ? tiktokLastUsedSummary(last, { mediaKind }) : null;
  if (summary) notice.lastUsed = { summary };
  const choices =
    withChoices && workspaceId
      ? await (lookups.tiktokChoices ?? draftTikTokChoices)(post.accountId, workspaceId, urls)
      : null;
  if (choices) notice.tiktokChoices = choices;
  notice.nextStep = tiktokDraftNextStep(summary, links.settingsUrl, Boolean(choices), mediaKind);
  return notice;
}

/**
 * A Slack post needs a channel: its own, or the account's default (the last
 * one used). Refused with `slack_channel_required` and the settings link that
 * picks one, the way a Pinterest pin with no board is.
 */
async function slackChannelProblem(post: ReadinessPost, lookups: MediaLookups, settingsUrl?: string | null): Promise<Json | null> {
  if ((post.platform || '').toLowerCase() !== 'slack' || !post.accountId) return null;
  if (chosenSlackChannel(post.platformMetadata, post.accountId)) return null;
  const hasDefault = await (lookups.slackHasDefaultChannel ?? readSlackHasDefaultChannel)(post.accountId);
  if (hasDefault) return null;
  const problem: Json = { error: SLACK_CHANNEL_REQUIRED, message: NO_SLACK_CHANNEL_MESSAGE, platform: 'slack', postId: post.id ?? null };
  if (settingsUrl) problem.settingsUrl = settingsUrl;
  return problem;
}

/**
 * An Instagram post tagging a handle Instagram refused to tag on this
 * account's last post (`instagram_tag_unavailable`). The account is read only
 * when the post tags someone.
 */
async function instagramTagBlocker(post: ReadinessPost, lookups: MediaLookups, editUrl?: string | null): Promise<Json | null> {
  if ((post.platform || '').toLowerCase() !== 'instagram' || !post.accountId) return null;
  const tags = Array.isArray(post.userTags) ? post.userTags : (post.content as { userTags?: unknown } | null | undefined)?.userTags;
  if (!Array.isArray(tags) || !instagramMediaTags(tags as UserTag[]).length) return null;
  const held = await (lookups.instagramHeldTags ?? readHeldUsernames)(post.accountId);
  const problem = untaggableTagProblem(tags, held, post.id) as Json | null;
  if (problem && editUrl) problem.editUrl = editUrl;
  return problem;
}

/**
 * A pin whose link Pinterest already blocked as spam on this account
 * (`pinterest_link_blocked`). The account is read only when the pin has a link.
 */
async function pinterestLinkBlocker(post: ReadinessPost, lookups: MediaLookups, settingsUrl?: string | null): Promise<Json | null> {
  if ((post.platform || '').toLowerCase() !== 'pinterest' || !post.accountId) return null;
  const link = pinLink(post.platformMetadata, post.accountId);
  if (!link) return null;
  const held = await (lookups.pinterestBlockedLinks ?? readBlockedLinkKeys)(post.accountId);
  const problem = blockedLinkProblem(link, held, post.id) as Json | null;
  if (problem && settingsUrl) problem.settingsUrl = settingsUrl;
  return problem;
}

/** An Instagram Reel whose cover is a video or a document (`reel-cover.ts`), with the settings link that fixes it. */
function reelCoverBlocker(post: ReadinessPost, settingsUrl?: string | null): Json | null {
  const problem = instagramReelCoverProblem(post);
  if (problem && settingsUrl) problem.settingsUrl = settingsUrl;
  return problem;
}

/** Instagram collaborators Meta would refuse: over 3, not a username, or on a story (`collaborators.ts`). */
function collaboratorsBlocker(post: ReadinessPost, settingsUrl?: string | null): Json | null {
  const problem = instagramCollaboratorsProblem(post);
  if (problem && settingsUrl) problem.settingsUrl = settingsUrl;
  return problem;
}

/**
 * The library reads for one request, memoised by URL: checking N posts that
 * share their files (a campaign, a fan-out) reads each file's record once,
 * and only the URLs not already asked about go to Firestore.
 */
export function createCachedLookups(base: MediaLookups = FIRESTORE_LOOKUPS): MediaLookups {
  const cached = (read: (workspaceId: string, urls: string[]) => Promise<Map<string, string | number>>) => {
    const seen = new Map<string, Map<string, string | number>>();
    return async (workspaceId: string, urls: string[]) => {
      let known = seen.get(workspaceId);
      if (!known) seen.set(workspaceId, (known = new Map()));
      const asked = known;
      const missing = Array.from(new Set(urls)).filter((u) => !asked.has(u));
      if (missing.length) {
        const found = await read(workspaceId, missing);
        // A URL the library does not hold is remembered as absent, so it is not asked again.
        for (const u of missing) asked.set(u, found.has(u) ? (found.get(u) as string | number) : NaN);
      }
      const out = new Map<string, string | number>();
      for (const u of urls) {
        const v = asked.get(u);
        if (v !== undefined && !(typeof v === 'number' && Number.isNaN(v))) out.set(u, v);
      }
      return out;
    };
  };
  const readFacts = base.mediaFacts;
  const factsSeen = new Map<string, { facts: MediaFacts | null; imageSize: boolean }>();
  return {
    mediaTypes: cached(base.mediaTypes) as MediaLookups['mediaTypes'],
    mediaDurations: cached(base.mediaDurations) as MediaLookups['mediaDurations'],
    ...(readFacts
      ? {
          mediaFacts: async (urls: string[], options: { imageSize?: boolean } = {}) => {
            const imageSize = options.imageSize === true;
            const missing = Array.from(new Set(urls)).filter((u) => {
              const seen = factsSeen.get(u);
              return !seen || (imageSize && !seen.imageSize);
            });
            if (missing.length) {
              const found = await readFacts(missing, { imageSize });
              for (const u of missing) factsSeen.set(u, { facts: found.get(u) ?? null, imageSize });
            }
            const out = new Map<string, MediaFacts>();
            for (const u of urls) {
              const facts = factsSeen.get(u)?.facts;
              if (facts) out.set(u, facts);
            }
            return out;
          },
        }
      : {}),
  };
}

// ---------------------------------------------------------------------------
// Platform rules, in the shape the guards need
// ---------------------------------------------------------------------------

type Requirement = 'video' | 'media';

interface MediaRule {
  displayName: string;
  requires: Requirement | null;
  supports: string[];
  maxVideoSeconds: number | null;
  minVideoSeconds: number | null;
}

/**
 * The composer's three-way branch: an image requirement means any image or
 * video satisfies it (Instagram, Pinterest, TikTok); a video requirement alone
 * means only a video does (YouTube).
 */
function mediaRule(platform: string | null | undefined): MediaRule | null {
  const specs = getPlatformSpecs(platform || '');
  if (!specs) return null;
  const types = specs.mediaTypes;
  const requires: Requirement | null = types.image?.required ? 'media' : types.video?.required ? 'video' : null;
  return {
    displayName: specs.displayName,
    requires,
    supports: Object.keys(types),
    maxVideoSeconds: maxDurationSecondsFor((platform || '').toLowerCase()),
    minVideoSeconds: minDurationSecondsFor((platform || '').toLowerCase()),
  };
}

function displayName(platform: string | null | undefined, fallback?: string): string {
  return mediaRule(platform)?.displayName ?? (platform || fallback || '');
}

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Python's `str.strip()`. Not `trim()`: the two whitespace sets differ (Python
 * strips U+001C-U+001F and U+0085, JavaScript strips U+FEFF), and an empty-text
 * refusal must agree with the one the MCP tools give today.
 */
const PY_SPACE = '\\t\\n\\v\\f\\r \\x1c-\\x1f\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000';
const PY_STRIP = new RegExp(`^[${PY_SPACE}]+|[${PY_SPACE}]+$`, 'g');
export const pyStrip = (text: string) => text.replace(PY_STRIP, '');

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------

export interface CharLimitInfo {
  characterCount: number;
  characterLimit?: number;
  charactersRemaining?: number;
  overLimit?: true;
  characterLimitWarning?: string;
}

/**
 * Weighted count against the platform's limit; just the count for an unknown
 * platform. `hasMedia` applies a caption limit where one exists (Telegram's
 * 1024 against its 4096 for text alone).
 */
export function charLimitInfo(
  platform: string,
  text: string | null | undefined,
  hasMedia = false,
  accountLimit?: number
): CharLimitInfo {
  const limit = accountLimit && accountLimit > 0 ? accountLimit : (textLimitFor(platform as Platform, hasMedia) as number | undefined);
  // Weighted for X (links 23, emoji and CJK 2), graphemes for Bluesky, code points elsewhere.
  const count = weightedLength((platform || '').toLowerCase(), text);
  if (!limit) return { characterCount: count };
  const info: CharLimitInfo = { characterCount: count, characterLimit: limit, charactersRemaining: limit - count };
  if (count > limit) {
    info.overLimit = true;
    const caption = !accountLimit && hasMedia && limit !== textLimitFor(platform as Platform, false);
    info.characterLimitWarning = characterLimitWarning(platform, count, limit, caption);
  }
  return info;
}

/**
 * `charLimitInfo` held to the account's own limit where it has one. Only an X
 * post over 280 reads the account (its X subscription allows 25,000), so every
 * other post costs no read.
 */
export async function accountCharLimitInfo(
  post: Pick<ReadinessPost, 'platform' | 'accountId'>,
  text: string | null | undefined,
  hasMedia: boolean,
  lookups: MediaLookups = FIRESTORE_LOOKUPS
): Promise<CharLimitInfo> {
  const platform = post.platform || '';
  const chars = charLimitInfo(platform, text, hasMedia);
  if (!chars.overLimit || platform.toLowerCase() !== 'x' || !post.accountId) return chars;
  const limit = await (lookups.xTextLimit ?? readXTextLimit)(post.accountId);
  return limit ? charLimitInfo(platform, text, hasMedia, limit) : chars;
}

/** More @mentions than the platform takes (Instagram: 20). Null when within it. */
export function mentionLimitProblem(platform: string, text: string | null | undefined): Json | null {
  const problem = mentionLimit((platform || '').toLowerCase(), text);
  if (!problem) return null;
  return {
    error: 'too_many_mentions',
    message: tooManyMentionsMessage(displayName(platform, 'The platform'), problem.limit, problem.count),
    platform,
  };
}

/** More `$SYMBOL`s than the platform allows (X: one). */
export function cashtagProblem(platform: string, text: string | null | undefined): Json | null {
  const problem = cashtagLimitProblem(platform, text);
  if (!problem) return null;
  return {
    error: 'too_many_cashtags',
    message: `${cashtagLimitMessage(problem)} Edit the text with update_post.`,
    platform,
    limit: problem.limit,
    count: problem.count,
  };
}

/**
 * No copy on a platform that needs it, too many @mentions or cashtags. Null means OK.
 *
 * `publishType` is the post's own setting: a story (Instagram, Facebook) shows
 * no text, so an empty one passes (`isTextRequired`).
 */
export function checkTextForPublish(
  platform: string,
  text: string | null | undefined,
  options?: { publishType?: unknown; hasMedia?: boolean }
): Json | null {
  if (pyStrip(text || '')) return mentionLimitProblem(platform, text) ?? cashtagProblem(platform, text);
  if (!isTextRequired(platform || '', options)) return null;
  const name = displayName(platform, 'The platform');
  // Media alone would publish here: say so, instead of asking for copy only.
  const mediaWouldDo = (rules.captionOptionalWithMedia as string[]).includes((platform || '').toLowerCase());
  return {
    error: 'text_required',
    message: mediaWouldDo
      ? `This post has no text and no media. ${name} needs one of them: write the copy with update_post, or attach media.`
      : textRequiredMessage(name),
    platform,
  };
}

/** What a draft's @mentions will do on its platform, when it is not obvious. */
export function draftMentionNotice(
  platform: string,
  text: string | null | undefined,
  userTags?: unknown
): Json | null {
  const found = findMentions(text);
  if (found.length === 0) return null;
  const over = mentionLimitProblem(platform, text);
  if (over) return { message: over.message, blocksPublish: true };
  const linking = mentionLinking((platform || '').toLowerCase());
  if (linking === 'none') {
    return { message: plainTextMentionsMessage(displayName(platform, 'The platform')) };
  }
  if (linking === 'tagged') {
    const aliases: string[] = [];
    for (const tag of Array.isArray(userTags) ? userTags : []) {
      if (!isObject(tag)) continue;
      for (const alias of [tag.username, tag.handle]) {
        if (alias) aliases.push(String(alias));
      }
    }
    // A mention is tagged when the text there reads `@<a whole alias>`, the
    // way the publisher links it (`resolveLinkedInMentions`): `@Acme Corp`
    // for "Acme Corp", but not `@alice` for "AliceSmith".
    const source = text || '';
    const untagged = findMentionSpans(source)
      .filter(({ index }) => !aliases.some((alias) => wholeAliasAt(source, index, alias)))
      .map(({ mention }) => mention);
    if (untagged.length) return { message: untaggedLinkedInMentionsMessage(untagged) };
  }
  return null;
}

/** Each `@handle` and where it starts, as `findMentions` finds them. */
function findMentionSpans(text: string): Array<{ mention: string; index: number }> {
  return Array.from(text.matchAll(/(?<![\p{L}\p{N}_.])@[\p{L}\p{N}_][\p{L}\p{N}_.]*/gu), (m) => ({
    mention: m[0],
    index: m.index ?? 0,
  }));
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Does `@alias`, whole, start at `index` (case-insensitive, not cut short)? */
function wholeAliasAt(text: string, index: number, alias: string): boolean {
  const name = alias.trim();
  if (!name) return false;
  return new RegExp(`^@${escapeRegExp(name)}(?![\\p{L}\\p{N}_-])`, 'iu').test(text.slice(index));
}

/** YouTube's title cut from the body, unless the post carries its own. */
export function derivedTitleNotice(
  platform: string,
  text: string | null | undefined,
  hasExplicitTitle = false
): Json | null {
  if (hasExplicitTitle) return null;
  // The composer's rule (`getDerivedTitleWarning`: UTF-16 units, `trim()`),
  // so the composer and the MCP tools flag the same titles.
  const warning = getDerivedTitleWarning((platform || '').toLowerCase() as Platform, text);
  if (!warning) return null;
  return {
    titleLimit: warning.limit,
    derivedTitle: warning.title,
    message: derivedTitleMessage(displayName(platform), warning.limit, warning.title),
  };
}

/** Does the post carry a non-blank `platformMetadata[accountId].title`? */
export function hasExplicitYoutubeTitle(post: ReadinessPost): boolean {
  const accountId = post.accountId;
  const metadata = post.platformMetadata;
  if (!accountId || !isObject(metadata)) return false;
  const entry = metadata[accountId];
  if (!isObject(entry)) return false;
  const title = entry.title;
  return typeof title === 'string' && Boolean(pyStrip(title));
}

/** The text a stored post publishes with: leftover `hashtags` folded in, except on YouTube. */
export function dispatchText(post: ReadinessPost): string {
  const text = post.text || post.content?.text || '';
  if (HASHTAG_FIELD_PLATFORMS.has(post.platform || '')) return text;
  return foldHashtags(text, post.hashtags ?? post.content?.hashtags);
}

// ---------------------------------------------------------------------------
// Media
// ---------------------------------------------------------------------------


/**
 * The post's media against its platform. Null means OK. In order: required
 * media missing, a kind the platform cannot take, a combination it cannot
 * take (Facebook photos with a video, a LinkedIn PDF with photos), more
 * files than a `maxTotalItemsEnforced` platform takes, a video longer or
 * shorter than it takes. Sizes and dimensions are not checked here.
 */
export function checkMediaForPublish(
  platform: string,
  mediaUrls: unknown,
  knownTypes?: ReadonlyMap<string, string> | null,
  durations?: ReadonlyMap<string, number> | null
): Json | null {
  const rule = mediaRule(platform);
  if (!rule) return null;

  const urls = (Array.isArray(mediaUrls) ? mediaUrls : []).filter(
    (u): u is string => typeof u === 'string' && u.length > 0
  );
  const types = urls.map((u) => classifyMedia(u, knownTypes));

  if (rule.requires) {
    const hasVideo = types.includes('video');
    // A GIF satisfies an image requirement, as the composer's hasImageMedia does.
    const hasImage = types.includes('image') || types.includes('gif');
    const satisfied = rule.requires === 'video' ? hasVideo : hasVideo || hasImage;
    if (!satisfied) {
      return {
        error: 'media_required',
        message: mediaRequirementMessage(rule.displayName, rule.requires),
        platform,
        requiredMedia: rule.requires,
        attachedMedia: urls.length,
        howToFix: MEDIA_FIX_HINT,
      };
    }
  }

  const unsupported = Array.from(
    new Set(types.filter((t): t is MediaType => Boolean(t) && !rule.supports.includes(t as string)))
  ).sort();
  if (unsupported.length) {
    return {
      error: 'unsupported_media',
      message: unsupportedMediaMessage(rule.displayName, unsupported),
      platform,
      unsupportedTypes: unsupported,
      supportedMedia: [...rule.supports].sort(),
    };
  }

  const mix = findMediaMixProblem(platform, types);
  if (mix) {
    return {
      error: 'unsupported_media',
      message: mediaMixMessage(platform, mix),
      platform,
      mediaMix: mix.kind,
      videoCount: mix.videoCount,
      photoCount: mix.photoCount,
      howToFix: MEDIA_MIX_FIX_HINT,
    };
  }

  // More files than the platform's publisher sends (Telegram albums of 10):
  // refused here, not after dispatch (#3539).
  const tooMany = findMediaCountProblem(platform, urls.length);
  if (tooMany) {
    return {
      error: 'unsupported_media',
      message: mediaCountMessage(platform, tooMany),
      platform,
      mediaCount: tooMany.count,
      maxMediaItems: tooMany.max,
      howToFix: MEDIA_COUNT_FIX_HINT,
    };
  }

  for (let i = 0; i < urls.length; i += 1) {
    if (types[i] !== 'video') continue;
    const seconds = durations?.get(urls[i]);
    // The composer's sentence, rounded as it rounds (650.5s reads "10:51").
    const tooLong = checkDurationSeconds(platform, seconds);
    if (tooLong) {
      return {
        error: 'video_too_long',
        message: tooLong,
        platform,
        mediaUrl: urls[i],
        durationSeconds: seconds,
        maxDurationSeconds: rule.maxVideoSeconds,
        howToFix: VIDEO_TOO_LONG_FIX_HINT,
      };
    }
    // Instagram refuses a video under 3 seconds in a Reel, a carousel and a
    // story, at its end, after the container is made.
    const tooShort = checkDurationTooShort(platform, seconds);
    if (tooShort) {
      return {
        error: 'video_too_short',
        message: tooShort,
        platform,
        mediaUrl: urls[i],
        durationSeconds: seconds,
        minDurationSeconds: rule.minVideoSeconds,
        howToFix: VIDEO_TOO_SHORT_NEXT_STEP,
        nextStep: VIDEO_TOO_SHORT_NEXT_STEP,
      };
    }
  }

  return null;
}

/**
 * A file the platform refuses for what it is rather than what kind it is: a
 * size over the cap, an Instagram feed image's aspect ratio, a TikTok video's
 * frame rate or resolution (`media-file-rules.ts`). Null means OK, or not known.
 */
export function checkMediaFilesForPublish(
  platform: string,
  items: MediaFileItem[],
  facts: ReadonlyMap<string, MediaFacts>,
  instagramStory: boolean
): Json | null {
  const problem = checkMediaFiles(platform, items, facts, { instagramStory });
  if (!problem) return null;
  return {
    error: problem.error,
    message: problem.message,
    platform,
    mediaUrl: problem.mediaUrl,
    ...(problem.problem ? { problem: problem.problem } : {}),
    ...problem.figures,
    howToFix: MEDIA_FILE_FIX_HINT,
    ...(problem.error === 'image_aspect_ratio'
      ? {
          allowedRatio: '4:5 to 1.91:1',
          nextStep:
            'Antwork has no crop tool. Use a different image inside 4:5 to 1.91:1, or ask the user for a cropped ' +
            'version (1080 x 1350 fits). The same file returns this same answer.',
        }
      : {}),
  };
}

/**
 * Video lengths for the length rules (a platform's cap, a Facebook Reel's 90
 * seconds, a story's 60): the library's recorded `durationSeconds`, and for a
 * video it has none for, the length read from the stored file's `moov`
 * (`media-facts.ts`). A 121-second Facebook Reel with no recorded length was
 * scheduled and refused only at publish (#3545). A file that cannot be
 * measured stays unknown, which never blocks.
 */
export async function videoDurations(
  workspaceId: string,
  videoUrls: string[],
  lookups: MediaLookups = FIRESTORE_LOOKUPS
): Promise<Map<string, number>> {
  if (!videoUrls.length) return new Map();
  const durations = new Map(await lookups.mediaDurations(workspaceId, videoUrls));
  const unmeasured = Array.from(new Set(videoUrls.filter((u) => !durations.has(u))));
  if (!unmeasured.length || !lookups.mediaFacts) return durations;
  try {
    const facts = await lookups.mediaFacts(unmeasured);
    for (const url of unmeasured) {
      const seconds = facts.get(url)?.durationSeconds;
      if (typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0) durations.set(url, seconds);
    }
  } catch (error) {
    // error-reporting: log-only — an unread file is an unknown length, which never blocks; the publisher reads it.
    console.warn('[post-readiness] video length read failed:', error instanceof Error ? error.message : error);
  }
  return durations;
}

/** Whether this post goes to Facebook as a Reel (`publishType: 'reel'`, #3217). */
function isFacebookReel(post: Pick<ReadinessPost, 'platform' | 'platformMetadata' | 'accountId'>): boolean {
  return (post.platform || '').toLowerCase() === 'facebook' && publishTypeFor(post.platformMetadata, post.accountId) === 'reel';
}

/**
 * A Facebook Reel is one video of 3 to 90 seconds (`reel-rules.ts`). Null
 * means OK, or not a reel. `durations` is `videoDurations`: the library's
 * recorded lengths, else the stored file's; an unknown length is left to the
 * publisher.
 */
export function facebookReelProblem(
  post: Pick<ReadinessPost, 'platform' | 'platformMetadata' | 'accountId'>,
  urls: string[],
  knownTypes?: ReadonlyMap<string, string> | null,
  durations?: ReadonlyMap<string, number> | null
): Json | null {
  if (!isFacebookReel(post)) return null;
  const types = urls.map((u) => classifyMedia(u, knownTypes));
  const mediaProblem = reelMediaProblem(types);
  if (mediaProblem) {
    return {
      error: urls.length === 0 ? 'media_required' : 'unsupported_media',
      message: mediaProblem,
      platform: post.platform,
      requiredMedia: 'video',
      attachedMedia: urls.length,
      howToFix: urls.length === 0 ? MEDIA_FIX_HINT : MEDIA_MIX_FIX_HINT,
    };
  }
  const seconds = durations?.get(urls[0]);
  const durationProblem = reelDurationProblem(seconds);
  if (durationProblem) {
    const tooLong = (seconds ?? 0) > FACEBOOK_REEL_MAX_VIDEO_SECONDS;
    return {
      error: tooLong ? 'video_too_long' : 'video_too_short',
      message: durationProblem,
      platform: post.platform,
      mediaUrl: urls[0],
      durationSeconds: seconds,
      ...(tooLong ? { maxDurationSeconds: FACEBOOK_REEL_MAX_VIDEO_SECONDS } : { minDurationSeconds: FACEBOOK_REEL_MIN_VIDEO_SECONDS }),
      howToFix: tooLong ? VIDEO_TOO_LONG_FIX_HINT : VIDEO_TOO_SHORT_NEXT_STEP,
    };
  }
  return null;
}

/** Whether this post goes out as a story with a video cap of its own (Instagram, Facebook: 60 seconds). */
function isCappedStory(post: Pick<ReadinessPost, 'platform' | 'platformMetadata' | 'accountId'>): boolean {
  return storyMaxVideoSeconds(post.platform) !== null && publishTypeFor(post.platformMetadata, post.accountId) === 'story';
}

/**
 * A story video over the story's cap (`story-rules.ts`), shorter than the
 * platform's own: an Instagram Story over 60 seconds passed every check and
 * failed in Instagram's processing (#3341). Null means OK, not a story, or
 * the length is unknown, which never blocks.
 */
export function storyVideoProblem(
  post: Pick<ReadinessPost, 'platform' | 'platformMetadata' | 'accountId'>,
  urls: string[],
  knownTypes?: ReadonlyMap<string, string> | null,
  durations?: ReadonlyMap<string, number> | null
): Json | null {
  if (!isCappedStory(post)) return null;
  const max = storyMaxVideoSeconds(post.platform) as number;
  for (const url of urls) {
    if (classifyMedia(url, knownTypes) !== 'video') continue;
    const seconds = durations?.get(url);
    const tooLong = checkDurationSeconds(post.platform || '', seconds, {
      overrideMaxSeconds: max,
      displayName: storyDisplayName(post.platform),
    });
    if (tooLong) {
      return {
        error: 'video_too_long',
        message: tooLong,
        platform: post.platform,
        mediaUrl: url,
        durationSeconds: seconds,
        maxDurationSeconds: max,
        howToFix: VIDEO_TOO_LONG_FIX_HINT,
      };
    }
  }
  return null;
}

/** Whether this post goes to Instagram as a story, which takes any aspect ratio. */
function isInstagramStory(post: ReadinessPost): boolean {
  return publishTypeFor(post.platformMetadata, post.accountId) === 'story';
}

/**
 * Draft-time form of `checkMediaForPublish`: the draft is saved, this rides
 * along. `knownTypes` is the library's record for URLs with no usable
 * extension, as dispatch reads it, so a draft is not told it lacks a video
 * that dispatch would accept.
 */
export function draftMediaNotice(
  platform: string,
  mediaUrls: unknown,
  knownTypes?: ReadonlyMap<string, string> | null
): Json | null {
  const problem = checkMediaForPublish(platform, mediaUrls, knownTypes);
  if (!problem) return null;
  return {
    mediaRequirement: problem.requiredMedia || problem.error,
    message: problem.message,
    howToFix: problem.howToFix ?? MEDIA_FIX_HINT,
    blocksPublish: true,
  };
}

/** The one line for the user when a platform cannot publish without media. */
export function mediaNextStep(platform: string, mediaUrl: string | null | undefined): string | null {
  const rule = mediaRule(platform);
  if (!rule || !rule.requires) return null;
  return mediaNextStepMessage(rule.displayName, rule.requires, mediaUrl);
}

interface MediaTypeLimits {
  maxSize: string;
  maxSizeBytes: number;
  formats: string[];
  maxDurationSeconds?: number;
}

/** `media` on a `get_post_context` account whose network cannot publish without media; null otherwise. */
export function mediaFirstContext(platform: string): { requires: 'video' | 'image or video'; whenNoFileYet: string } | null {
  const rule = mediaRule(platform);
  if (!rule || !rule.requires) return null;
  return {
    requires: rule.requires === 'video' ? 'video' : 'image or video',
    whenNoFileYet: mediaFirstNote(rule.displayName, rule.requires),
  };
}

/** The platform's media table (formats, sizes, counts), safe to put on a tool result. */
export function mediaRulesFor(platform: string): Json | null {
  const key = (platform || '').toLowerCase();
  const rule = mediaRule(key);
  const raw = (rules.platforms as unknown as Record<string, { maxTotalItems: number; mediaTypes: Record<string, Json> }>)[key];
  if (!rule || !raw) return null;
  const limits: Record<string, MediaTypeLimits> = {};
  for (const [type, spec] of Object.entries(raw.mediaTypes)) {
    const entry: MediaTypeLimits = {
      maxSize: spec.maxSizeHuman as string,
      maxSizeBytes: spec.maxSizeBytes as number,
      formats: spec.extensions as string[],
    };
    if (spec.maxDurationSeconds) entry.maxDurationSeconds = spec.maxDurationSeconds as number;
    limits[type] = entry;
  }
  return {
    platform,
    displayName: rule.displayName,
    mediaRequired: rule.requires !== null,
    requiredMedia: rule.requires,
    supportedMedia: [...rule.supports].sort(),
    maxMediaItems: raw.maxTotalItems,
    limits,
  };
}

// ---------------------------------------------------------------------------
// Platform settings
// ---------------------------------------------------------------------------

/** How to fix a Google Business Profile button that cannot go out. */
export const GOOGLE_BUSINESS_CTA_FIX_HINT =
  'Set platform_options.callToActionUrl to the https page the button opens, or remove the button (callToAction: null).';

/** How to fix a YouTube spoken language that is not a language code. */
export const YOUTUBE_LANGUAGE_FIX_HINT =
  'Set platform_options.defaultAudioLanguage to a language code such as "en", "es" or "pt-BR", or clear it (null) and YouTube guesses.';

/**
 * Settings a post cannot publish without, or set so it cannot publish.
 * TikTok: `privacyLevel` must be chosen by the account owner, per post, from
 * the options TikTok offers that creator, so no value can be assumed for them.
 * Google Business Profile: a button other than Call needs its link
 * (`google-business/call-to-action.ts`), which Google would refuse at publish.
 * YouTube: a spoken language (`defaultAudioLanguage`) that is not a language
 * code, which YouTube refuses with a 400.
 */
export function checkPlatformSettingsForPublish(
  platform: string,
  post: ReadinessPost,
  settingsUrl?: string | null
): Json | null {
  const name = (platform || '').toLowerCase();
  if (name === 'x') {
    // A thread chain that cannot go out whole: refused before its first post.
    const parts = threadPartsFor(post.platformMetadata, post.accountId);
    const chain = threadPartsProblem('x', parts, dispatchText(post));
    if (!chain) return null;
    const problem: Json = {
      error: 'invalid_thread',
      message: threadPartsProblemMessage('x', chain),
      platform,
      postId: post.id ?? null,
    };
    if (settingsUrl) problem.settingsUrl = settingsUrl;
    return problem;
  }
  if (name !== 'tiktok' && name !== 'google_business' && name !== 'youtube') return null;
  const metadata = post.platformMetadata || {};
  const accountId = post.accountId || '';
  const settings = isObject(metadata) ? (metadata[accountId] || {}) : {};
  if (name === 'youtube') {
    // A spoken language that is not a code YouTube takes: YouTube refuses the
    // upload with a 400, after the slot (#3614). The composer's field took any
    // text until then, so a stored post can still carry one.
    const message = isObject(settings) ? spokenLanguageProblem(settings.defaultAudioLanguage) : null;
    if (!message) return null;
    const problem: Json = {
      error: 'invalid_option',
      setting: 'defaultAudioLanguage',
      message,
      platform,
      postId: post.id ?? null,
      howToFix: YOUTUBE_LANGUAGE_FIX_HINT,
    };
    if (settingsUrl) problem.settingsUrl = settingsUrl;
    return problem;
  }
  if (name === 'google_business') {
    const verdict = googleBusinessCallToAction(settings);
    if (!verdict.problem) return null;
    const problem: Json = {
      error: verdict.problem.code,
      message: verdict.problem.message,
      platform,
      postId: post.id ?? null,
      howToFix: GOOGLE_BUSINESS_CTA_FIX_HINT,
    };
    if (settingsUrl) problem.settingsUrl = settingsUrl;
    return problem;
  }
  // Sent to the TikTok app: the creator chooses the audience there.
  if (isObject(settings) && (settings.privacyLevel || isTikTokSendToApp(settings))) return null;
  const problem: Json = {
    error: 'tiktok_privacy_required',
    message: TIKTOK_PRIVACY_MESSAGE,
    platform,
    postId: post.id ?? null,
    howToFix: TIKTOK_PRIVACY_FIX_HINT,
  };
  if (settingsUrl) problem.settingsUrl = settingsUrl;
  return problem;
}

/** Draft-time form of `checkPlatformSettingsForPublish`: a notice, nothing refused yet. */
export function draftSettingsNotice(
  platform: string,
  post: ReadinessPost,
  settingsUrl?: string | null
): Json | null {
  const problem = checkPlatformSettingsForPublish(platform, post, settingsUrl);
  if (!problem) return null;
  const name = (platform || '').toLowerCase();
  const tiktok = name === 'tiktok';
  const notice: Json = {
    setting: tiktok ? 'privacyLevel' : name === 'youtube' ? 'defaultAudioLanguage' : 'callToActionUrl',
    message: problem.message,
    howToFix: tiktok ? TIKTOK_PRIVACY_DRAFT_FIX_HINT : name === 'youtube' ? YOUTUBE_LANGUAGE_FIX_HINT : GOOGLE_BUSINESS_CTA_FIX_HINT,
    blocksPublish: true,
  };
  if (settingsUrl) notice.settingsUrl = settingsUrl;
  return notice;
}

// ---------------------------------------------------------------------------
// The whole post
// ---------------------------------------------------------------------------

function postMediaUrls(post: ReadinessPost): string[] {
  const urls = Array.isArray(post.mediaUrls) ? post.mediaUrls : post.content?.mediaUrls || [];
  return (Array.isArray(urls) ? urls : []).filter((u): u is string => typeof u === 'string' && u.length > 0);
}

/**
 * The file checks alone (`checkMediaFilesForPublish`) on `urls` as this post
 * would carry them: sizes, an Instagram feed image's aspect ratio, a TikTok
 * video's picture. Reads the files, and only where the platform has a rule.
 * For callers that already ran the cheap media rule, like `attachMedia`.
 */
export async function mediaFileBlocker(
  post: ReadinessPost,
  urls: string[],
  knownTypes: ReadonlyMap<string, string>,
  lookups: MediaLookups = FIRESTORE_LOOKUPS
): Promise<Json | null> {
  const platform = post.platform || '';
  if (!urls.length || !lookups.mediaFacts) return null;
  const items: MediaFileItem[] = urls.map((url) => ({ url, type: classifyMedia(url, knownTypes) }));
  const story = platform === 'instagram' && isInstagramStory(post);
  const needed = mediaFactsNeeded(platform, items, { instagramStory: story });
  if (!needed.any) return null;
  const facts = await lookups.mediaFacts(urls, { imageSize: needed.imageSize });
  return checkMediaFilesForPublish(platform, items, facts, story);
}

/**
 * The first platform rule the post breaks, as a ready-to-return refusal with
 * the composer link that fixes it. Null means it can be dispatched.
 *
 * Two library reads, each only when it can change the answer: the recorded
 * type for URLs whose extension says nothing, and video lengths when the
 * platform has a cap and the post has a video (recorded, else read from the
 * stored file: `videoDurations`).
 */
export async function publishBlockers(
  post: ReadinessPost,
  lookups: MediaLookups = FIRESTORE_LOOKUPS,
  baseUrl?: string
): Promise<Json | null> {
  const platform = post.platform || '';
  const workspaceId = post.workspaceId || '';
  // The text as it publishes: leftover hashtags folded in, so a post that is
  // only hashtags is not refused as empty.
  const textProblem = checkTextForPublish(platform, dispatchText(post), {
    publishType: publishTypeFor(post.platformMetadata, post.accountId),
    hasMedia: postMediaUrls(post).length > 0,
  });
  if (textProblem) {
    const editUrl = composeUrl(post.workspaceId, post.id, null, baseUrl);
    if (editUrl) textProblem.editUrl = editUrl;
    return textProblem;
  }

  const urls = postMediaUrls(post);
  let knownTypes = new Map<string, string>();
  const unclassifiable = urls.filter((u) => detectMediaTypeFromUrl(u) === null);
  if (unclassifiable.length) knownTypes = await lookups.mediaTypes(workspaceId, unclassifiable);

  let durations = new Map<string, number>();
  const durationRule = mediaRule(platform);
  if (urls.length && (durationRule?.maxVideoSeconds || durationRule?.minVideoSeconds || isFacebookReel(post) || isCappedStory(post))) {
    const videoUrls = urls.filter((u) => classifyMedia(u, knownTypes) === 'video');
    if (videoUrls.length) durations = await videoDurations(workspaceId, videoUrls, lookups);
  }

  // A Facebook Reel's own rule first (one video, 3 to 90 seconds), then a
  // story's 60 seconds, then the platform's.
  let mediaProblem =
    facebookReelProblem(post, urls, knownTypes, durations) ??
    storyVideoProblem(post, urls, knownTypes, durations) ??
    checkMediaForPublish(platform, urls, knownTypes, durations);
  // The file checks read the files themselves, so they run only once
  // everything cheaper has passed, and only where the platform has a rule.
  if (!mediaProblem) mediaProblem = await mediaFileBlocker(post, urls, knownTypes, lookups);
  if (mediaProblem) {
    // The composer with the panel that fixes it open; a too-long video is
    // fixed by replacing the file, so it gets the plain edit link.
    const replaceFile = ['video_too_long', 'video_too_short', 'video_unsupported', 'media_too_large', 'image_aspect_ratio'];
    const focus = !replaceFile.includes(String(mediaProblem.error)) ? 'media' : null;
    const link = composeUrl(post.workspaceId, post.id, focus, baseUrl);
    if (link) mediaProblem[focus ? 'mediaUrl' : 'editUrl'] = link;
    return mediaProblem;
  }

  const tagProblem = await instagramTagBlocker(post, lookups, composeUrl(post.workspaceId, post.id, null, baseUrl));
  if (tagProblem) return tagProblem;

  const settingsUrl = composeUrl(post.workspaceId, post.id, 'settings', baseUrl);
  const coverProblem = reelCoverBlocker(post, settingsUrl) ?? collaboratorsBlocker(post, settingsUrl);
  if (coverProblem) return coverProblem;
  const linkProblem = await pinterestLinkBlocker(post, lookups, settingsUrl);
  if (linkProblem) return linkProblem;
  return checkPlatformSettingsForPublish(platform, post, settingsUrl) ?? (await slackChannelProblem(post, lookups, settingsUrl));
}

/**
 * An account with an X subscription posts up to 25,000
 * (`x/subscription.ts`); this is what an account held to 280 hears.
 */
export const X_PREMIUM_NOTE =
  'Antwork publishes up to 25,000 characters from an X account with an X subscription (Premium, Premium+ or Basic), ' +
  'and 280 from any other. This account is held to 280: if it has just subscribed, the longer limit applies after ' +
  'its next daily read, or right away once it is reconnected. Otherwise trim this post, or split it into a thread ' +
  '(platform_options threadParts, the replies after it).';

export interface DraftAssessment {
  chars: CharLimitInfo;
  mediaRequired: Json | null;
  settingsRequired: Json | null;
  platformMediaRules: Json | null;
  derivedTitle: Json | null;
  mentions: Json | null;
  /**
   * A file the platform will refuse for what it is (`mediaFileBlocker`): an
   * Instagram feed image outside 4:5 to 1.91:1, a file over a size cap, a
   * TikTok video's picture. The send refuses with this same answer, so the
   * draft hears it now, naming its `platform`, instead of at schedule time.
   * Absent when there is none.
   */
  publishBlocker?: Json;
  /**
   * Something here blocks a publish. The caller ORs in what it knows and this
   * does not (a Pinterest board question, an account to reconnect) before
   * deciding whether the draft gets the "ready to send" next step.
   */
  blocked: boolean;
}

export interface DispatchAssessment {
  refusal: Json | null;
}

interface AssessOptions {
  /** Defaults to the post's own `workspaceId`. */
  workspaceId?: string | null;
  baseUrl?: string;
  lookups?: MediaLookups;
  /**
   * Draft phase: the post carries a title of its own, which silences the
   * derived-title notice. Defaults to a truthy `platformMetadata[accountId].title`.
   */
  hasExplicitTitle?: boolean;
  /**
   * A TikTok draft's `settingsRequired` carries `tiktokChoices` (a TikTok
   * call): MCP's create_post, so the AI asks before the send.
   */
  withTikTokChoices?: boolean;
}

export function assessPost(post: ReadinessPost, options: AssessOptions & { phase: 'draft' }): Promise<DraftAssessment>;
export function assessPost(post: ReadinessPost, options: AssessOptions & { phase: 'dispatch' }): Promise<DispatchAssessment>;
export async function assessPost(
  post: ReadinessPost,
  options: AssessOptions & { phase: 'draft' | 'dispatch' }
): Promise<DraftAssessment | DispatchAssessment> {
  const workspaceId = options.workspaceId ?? post.workspaceId ?? null;
  const platform = post.platform || '';

  if (options.phase === 'dispatch') {
    // Character limit first (cheapest, most likely), then the platform rules.
    // Account health stays with the caller: it is a read that mints links.
    const chars = await accountCharLimitInfo(post, dispatchText(post), postMediaUrls(post).length > 0, options.lookups);
    if (chars.overLimit) {
      const message = (platform || '').toLowerCase() === 'x' ? `${chars.characterLimitWarning} ${X_PREMIUM_NOTE}` : chars.characterLimitWarning;
      return { refusal: { error: 'over_character_limit', message, ...chars } };
    }
    return { refusal: await publishBlockers({ ...post, workspaceId }, options.lookups, options.baseUrl) };
  }

  const text = post.text ?? post.content?.text ?? null;
  const mediaUrls = postMediaUrls(post);
  const links = postLinks(workspaceId, post.id, options.baseUrl);

  // The library's recorded type for URLs whose extension says nothing, the
  // read dispatch makes too.
  const unclassifiable = mediaUrls.filter((u) => detectMediaTypeFromUrl(u) === null);
  const knownTypes = unclassifiable.length
    ? await (options.lookups ?? FIRESTORE_LOOKUPS).mediaTypes(workspaceId || '', unclassifiable)
    : null;
  const reelProblem = facebookReelProblem(post, mediaUrls, knownTypes);
  const mediaRequired = reelProblem
    ? {
        mediaRequirement: reelProblem.requiredMedia || reelProblem.error,
        message: reelProblem.message,
        howToFix: reelProblem.howToFix ?? MEDIA_FIX_HINT,
        blocksPublish: true,
      }
    : draftMediaNotice(platform, mediaUrls, knownTypes);
  if (mediaRequired) {
    mediaRequired.mediaUrl = links.mediaUrl ?? null;
    mediaRequired.nextStep = reelProblem
      ? mediaNextStepMessage('a Facebook Reel', 'video', links.mediaUrl)
      : mediaNextStep(platform, links.mediaUrl);
  }
  const settingsRequired = await tiktokSettingsRequired(post, {
    workspaceId,
    baseUrl: options.baseUrl,
    lookups: options.lookups,
    withChoices: options.withTikTokChoices,
  });
  const metadata = isObject(post.platformMetadata) ? post.platformMetadata : {};
  const entry = post.accountId && isObject(metadata[post.accountId]) ? (metadata[post.accountId] as Json) : {};
  const hasExplicitTitle = options.hasExplicitTitle ?? Boolean(entry.title);
  const mediaTable = mediaRulesFor(platform);
  const mentions = draftMentionNotice(platform, text, post.userTags);
  // The files themselves, only once the kind of media is right and only where
  // the platform has a rule (an image's ratio on an Instagram feed post), so
  // an `image_aspect_ratio` refusal reaches the draft instead of waiting for
  // publish_post / schedule_post.
  // A story video over the story's 60 seconds (#3341), from the recorded
  // length: the send refuses it with this same answer.
  const storyVideos =
    !mediaRequired && isCappedStory(post) ? mediaUrls.filter((u) => classifyMedia(u, knownTypes) === 'video') : [];
  const storyBlocker = storyVideos.length
    ? storyVideoProblem(
        post,
        storyVideos,
        knownTypes,
        await videoDurations(workspaceId || '', storyVideos, options.lookups ?? FIRESTORE_LOOKUPS)
      )
    : null;
  if (storyBlocker && links.editUrl) storyBlocker.editUrl = links.editUrl;
  const fileBlocker =
    storyBlocker ??
    (!mediaRequired && mediaUrls.length
      ? await mediaFileBlocker(
          { platform, accountId: post.accountId ?? null, platformMetadata: post.platformMetadata },
          mediaUrls,
          knownTypes ?? new Map(),
          options.lookups ?? FIRESTORE_LOOKUPS
        )
      : null);
  // A tag Instagram already refused on this account: the send refuses it too.
  // And a pin link Pinterest already blocked on this account.
  const publishBlocker =
    fileBlocker ??
    reelCoverBlocker({ ...post, workspaceId }, composeUrl(workspaceId, post.id ?? null, 'settings', options.baseUrl)) ??
    collaboratorsBlocker({ ...post, workspaceId }, composeUrl(workspaceId, post.id ?? null, 'settings', options.baseUrl)) ??
    (await instagramTagBlocker({ ...post, workspaceId }, options.lookups ?? FIRESTORE_LOOKUPS, links.editUrl ?? null)) ??
    (await pinterestLinkBlocker(
      { ...post, workspaceId },
      options.lookups ?? FIRESTORE_LOOKUPS,
      composeUrl(workspaceId, post.id ?? null, 'settings', options.baseUrl)
    ));

  return {
    chars: await accountCharLimitInfo(post, text, mediaUrls.length > 0, options.lookups),
    mediaRequired,
    settingsRequired,
    // Only where it decides something now: media is required, or attached.
    platformMediaRules: mediaTable && (mediaRequired || mediaUrls.length) ? mediaTable : null,
    derivedTitle: derivedTitleNotice(platform, text, hasExplicitTitle),
    mentions,
    ...(publishBlocker ? { publishBlocker } : {}),
    blocked: Boolean(mediaRequired || settingsRequired || mentions?.blocksPublish || publishBlocker),
  };
}
