import { getAdminDb } from '@/lib/firebase-admin';
import { loadTikTokCreatorInfo } from '@/lib/platforms/tiktok/creator-info-server';
import type { TikTokCreatorInfo, TikTokPostConfig } from '@/lib/platforms/tiktok/creator-info';
import { longestVideo } from '@/lib/platforms/tiktok/dispatch-settings';
import { tiktokConfigProblems } from '@/lib/platforms/tiktok/post-settings';
import { dailyCapOutlook, type DailyCapOutlook } from './daily-cap';
import { dispatchRefusal } from './dispatch-guards';
import type { MediaLookups } from './post-readiness';
import { PINTEREST_BOARD_REQUIRED, pinterestBoardBlocker } from './pinterest-board-gate';
import { capTierFromUser } from './daily-cap-limits';
import { threadHasLink, threadPartsFor } from '@/lib/platforms/common/thread-chain';
import { checkXAllowance, creditsPassCeiling, xCeilingWarning, type XUsageWarning } from './x-allowance';
import { youtubeExtrasSkipped, type YouTubeExtra } from '@/lib/platforms/youtube/extras-notice';

/**
 * "If this draft were sent now, what would stop it?" The publish-phase half of
 * the composer's answers (`composer-verdict.ts`: the draft save, and the
 * read-only `/api/posts/check` for the state on screen), next to `assessPost`'s
 * draft phase. Nothing here refuses the save: the draft is already written,
 * and an empty, boardless or over-cap draft is still a draft.
 *
 * Each part is the function a send runs:
 *
 * - `dispatchRefusal` (`dispatch-guards.ts`), the guard publish, schedule and
 *   retry refuse with: no text where the platform needs it, over the limit,
 *   media missing or wrong, a video over the platform's length, no TikTok
 *   audience. Its first refusal, by code.
 * - `pinterestBoardBlocker`, which `publishPostById` and `createPosts` run
 *   before committing a pin: only an account with no boards is refused.
 * - `tiktokConfigProblems` against the creator's info, which the TikTok
 *   publisher runs before the upload: paid partnership posted as "Only me",
 *   an audience TikTok no longer offers, a video over this creator's cap.
 * - `dailyCapOutlook`, the reading the commit check enforces and the web's
 *   limits route reports.
 * - For X, the plan rules `assertPostingAllowed` enforces at commit: a link on
 *   Free (`x_link_requires_paid`), the fair-use ceiling and the included link
 *   posts (`checkXAllowance`).
 *
 * Only codes and numbers go back: the bar words them itself, in the user's
 * language. Every part fails open, as the send's own checks do: an unanswered
 * lookup is "nothing known", never a block.
 */

type Json = Record<string, unknown>;

/** One reason the send would be refused, by code, with the figures behind it. */
export interface PublishBlocker {
  code: string;
  [figure: string]: string | number;
}

export interface PublishVerdict {
  /** In the order the send checks them. Empty: nothing known stops it. */
  blockers: PublishBlocker[];
  /** The account's daily cap and what is left; null with no cap or no account. */
  dailyCap: DailyCapOutlook | null;
  /**
   * The TikTok video was measured against this creator's cap: its length is
   * in the library and TikTok answered with the creator's info. False when
   * either is unknown, so a client that can measure the file still may.
   */
  tiktokVideoChecked: boolean;
  /**
   * The owner is at 80% of the X fair-use ceiling or past it (#2725): a
   * notice, not a blocker. Present only for an X post that can still go out.
   */
  xWarning?: XUsageWarning;
  /**
   * A YouTube post's playlist or captions the upload will go out without:
   * the owner is not asked for `youtube.force-ssl` yet (#3460). A notice, not
   * a blocker. Present only when something will be skipped.
   */
  youtubeExtrasSkipped?: YouTubeExtra[];
}

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The refusal's code and its numbers; its words are written for the model. */
function codeAndFigures(refusal: Json): PublishBlocker {
  const blocker: PublishBlocker = { code: String(refusal.error) };
  for (const [key, value] of Object.entries(refusal)) {
    if (typeof value === 'number' && Number.isFinite(value)) blocker[key] = value;
  }
  return blocker;
}

/**
 * Creator info per account for a few minutes. A draft is saved after every
 * media change and AI edit, and TikTok allows 20 creator_info calls a minute;
 * the cap it reports moves rarely, and the publisher asks again before the
 * upload.
 */
const CREATOR_TTL_MS = 5 * 60 * 1000;
const creatorCache = new Map<string, { at: number; info: TikTokCreatorInfo }>();

async function creatorInfoFor(accountId: string): Promise<TikTokCreatorInfo | null> {
  const hit = creatorCache.get(accountId);
  if (hit && Date.now() - hit.at < CREATOR_TTL_MS) return hit.info;
  const snap = await getAdminDb().collection('social_accounts').doc(accountId).get();
  if (!snap.exists) return null;
  const info = await loadTikTokCreatorInfo(accountId, snap.data());
  creatorCache.set(accountId, { at: Date.now(), info });
  return info;
}

/** Test hook: forget cached creator info. */
export function clearCreatorInfoCache(): void {
  creatorCache.clear();
}

/** A part that could not be answered says nothing, like the send's own lookups. */
async function orNull<T>(part: string, run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch (error) {
    // error-reporting: log-only — advice on a draft that is already saved;
    // the send runs the same check and answers for itself.
    console.warn(`[publish-verdict] ${part} failed:`, error instanceof Error ? error.message : error);
    return null;
  }
}

async function tiktokPart(
  accountId: string,
  post: Json,
  workspaceId: string,
): Promise<{ blockers: PublishBlocker[]; videoChecked: boolean }> {
  const metadata = isObject(post.platformMetadata) ? post.platformMetadata : {};
  const config = (isObject(metadata[accountId]) ? metadata[accountId] : {}) as TikTokPostConfig;
  const content = isObject(post.content) ? post.content : {};
  const mediaUrls = (Array.isArray(content.mediaUrls) ? content.mediaUrls : []).filter(
    (u): u is string => typeof u === 'string' && u.length > 0,
  );
  const videoSec = mediaUrls.length ? await orNull('tiktok video length', () => longestVideo(workspaceId, mediaUrls)) : null;
  // TikTok is asked only when there is a video of known length to hold
  // against the cap; paid partnership as "Only me" needs no creator info.
  const creator = videoSec ? await orNull('tiktok creator info', () => creatorInfoFor(accountId)) : null;
  const problems = tiktokConfigProblems(config, creator, { videoDurationSec: videoSec });
  const blockers = problems
    // No audience is the dispatch guard's `tiktok_privacy_required`.
    .filter((p) => p.code !== 'privacy_required')
    .map((p): PublishBlocker =>
      p.code === 'video_too_long'
        ? {
            code: 'tiktok_video_too_long',
            durationSeconds: videoSec as number,
            maxDurationSeconds: creator?.maxVideoPostDurationSec as number,
          }
        : { code: `tiktok_${p.code}` },
    );
  return { blockers, videoChecked: Boolean(videoSec && creator?.maxVideoPostDurationSec) };
}

/** The X plan rules this post would meet at commit (`assertPostingAllowed`). */
async function xPart(postId: string | null, ownerId: string, post: Json): Promise<{ blockers: PublishBlocker[]; warning?: XUsageWarning }> {
  const content = isObject(post.content) ? post.content : {};
  // A thread chain is that many X posts, and its link may be in any part.
  const parts = threadPartsFor(post.platformMetadata, typeof post.accountId === 'string' ? post.accountId : null);
  const link = threadHasLink(typeof content.text === 'string' ? content.text : '', parts);
  const ownerDoc = await getAdminDb().collection('users').doc(ownerId).get();
  const owner = ownerDoc.data();
  if (link && capTierFromUser(owner) === 'free') return { blockers: [{ code: 'x_link_requires_paid' }] };
  const x = await checkXAllowance({
    owner,
    ownerCreatedAtMs: ownerDoc.createTime ? ownerDoc.createTime.toMillis() : null,
    ownerId,
    postId: postId ?? undefined,
    link,
    units: 1 + parts.length,
    deliverAt: new Date(),
  });
  if (x?.refusal === 'x_fair_use_reached') {
    return { blockers: [{ code: x.refusal, limit: x.limits.fairUsePostsPerMonth ?? 0, used: x.posts }] };
  }
  if (x?.refusal === 'x_link_credits_needed') {
    return { blockers: [{ code: x.refusal, limit: x.limits.linkPostsPerMonth ?? 0, used: x.linkPosts ?? 0 }] };
  }
  // It goes out: say so from 80% of the ceiling, counting this post (#2725).
  const warning = x
    ? xCeilingWarning({
        posts: x.posts + 1,
        ceiling: x.limits.fairUsePostsPerMonth,
        postCredits: x.postCredits,
        resetsAt: x.cycle.end,
        creditsOnSale: creditsPassCeiling(),
      })
    : undefined;
  return warning ? { blockers: [], warning } : { blockers: [] };
}

/**
 * The verdict for a saved draft (`post` as stored: `content.*`, `accountId`,
 * `platform`, `platformMetadata`), or null for one bound to no account, which
 * nothing can send.
 */
export async function publishVerdict(input: {
  /** Null for a post never saved (`/api/posts/check`); it only names links. */
  postId: string | null;
  workspaceId: string;
  ownerId: string;
  post: Json;
  /** Library reads shared with the draft phase of the same request. */
  lookups?: MediaLookups;
}): Promise<PublishVerdict | null> {
  const { postId, workspaceId, ownerId, post, lookups } = input;
  const accountId = typeof post.accountId === 'string' ? post.accountId : '';
  const platform = typeof post.platform === 'string' ? post.platform.toLowerCase() : '';
  if (!accountId || !platform) return null;

  const [refusal, boardMessage, tiktok, dailyCap, x] = await Promise.all([
    orNull('dispatch guards', () => dispatchRefusal(postId, post, workspaceId, lookups)),
    platform === 'pinterest'
      ? orNull('pinterest board', () => pinterestBoardBlocker(accountId, post.platformMetadata))
      : Promise.resolve(null),
    platform === 'tiktok' ? orNull('tiktok settings', () => tiktokPart(accountId, post, workspaceId)) : Promise.resolve(null),
    orNull('daily cap', () => dailyCapOutlook({ id: accountId, platform, workspaceId }, ownerId)),
    platform === 'x' && ownerId ? orNull('x plan rules', () => xPart(postId, ownerId, post)) : Promise.resolve(null),
  ]);

  const blockers: PublishBlocker[] = [];
  if (refusal) blockers.push(codeAndFigures(refusal));
  if (boardMessage) blockers.push({ code: PINTEREST_BOARD_REQUIRED });
  if (tiktok) blockers.push(...tiktok.blockers);
  if (x) blockers.push(...x.blockers);
  // The billing owner is the workspace owner, whose grant the publisher checks.
  const youtubeExtras = ownerId ? youtubeExtrasSkipped(platform, post.platformMetadata, accountId, ownerId) : [];
  return {
    blockers,
    dailyCap,
    tiktokVideoChecked: Boolean(tiktok?.videoChecked),
    ...(x?.warning && !blockers.length ? { xWarning: x.warning } : {}),
    ...(youtubeExtras.length ? { youtubeExtrasSkipped: youtubeExtras } : {}),
  };
}
