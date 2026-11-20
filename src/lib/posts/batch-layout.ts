import { getAdminDb } from '@/lib/firebase-admin';
import {
  DAILY_POST_CAPS,
  DailyCapRefusal,
  SPAN_MS,
  WINDOW_MS,
  capRefusal,
  capRuleBroken,
  capTierFromUser,
  committedTimes,
  dailyCapRefusalPayload,
  isDailyCapRefusal,
  readPostingSettings,
  type CapRules,
} from '@/lib/posts/daily-cap';
import {
  GUARDED_PLATFORMS,
  MIN_GAP_MS,
  PostingGuardRefusal,
  nextFreeSlot as nextGapFreeSlot,
  postingGuardRefusalPayload,
} from '@/lib/posts/posting-guards';

/**
 * The final layout of a batch of moves, checked before any of them is made.
 *
 * `schedule_post(schedules)` and `update_post(updates)` apply their moves one
 * after another, each told which batch posts move after it (`movingPostIds`)
 * so it is held to where those end up, not to where they are leaving. That
 * holds only if every move goes through: one refused in the middle stays at
 * its old time, and a move applied before it may already sit within 30
 * minutes of it (or past a daily cap).
 *
 * So the agent service asks first. Each move is checked against the account's
 * other committed posts and the batch's other moves, for the same rules as
 * the commit (the X / Threads 10-minute gap, the platform's rolling 24-hour
 * cap, the owner's `maxPostsPerDay` and `minGapMinutes`), with the pure rule
 * functions the commit uses. A move refused on its own carries the commit's
 * own refusal; a move that only fails because a refused one stays put is
 * `batch_conflict`, naming that post in `dependsOn`. Neither is applied.
 * Rules that do not depend on the layout (quota, approvals, links,
 * duplicates, the account's connection) stay with the commit.
 */

/**
 * One scheduled post moving to `at`, from its stored time `from`. `stays`: a
 * batch post whose own change was already refused, so it counts at `from`
 * and is not judged.
 */
export interface LayoutMove {
  postId: string;
  at: number;
  from: number | null;
  stays?: boolean;
}

/** One account's rules and its committed posts outside the batch. */
export interface AccountLayout {
  platform: string;
  rules: CapRules;
  /** Committed post times on the account that are not moves of this batch. */
  fixed: number[];
}

export type LayoutVerdict =
  | { ok: true }
  | { ok: false; refusal: PostingGuardRefusal | DailyCapRefusal }
  | { ok: false; dependsOn: string[] };

/** The refusal the commit would give a post at `at` among `times`, or null. Pure. */
function ruleAt(times: number[], at: number, account: AccountLayout): PostingGuardRefusal | DailyCapRefusal | null {
  const { platform } = account;
  if (GUARDED_PLATFORMS.has(platform) && times.some((t) => Math.abs(t - at) < MIN_GAP_MS)) {
    return new PostingGuardRefusal({
      code: 'posting_too_close',
      platform,
      nextAvailableAt: nextGapFreeSlot(new Date(at), times.map((t) => new Date(t))),
    });
  }
  if (platform in DAILY_POST_CAPS.free) {
    const broken = capRuleBroken(times, at, account.rules);
    if (broken) return capRefusal(broken, times, at, account.rules);
  }
  return null;
}

/**
 * Which of one account's moves can be made, given in the order they would be
 * applied. Pure.
 *
 * First pass, in order: each move against the account's other posts, the
 * moves accepted before it at their new times and the refused ones at their
 * old times (the ones still to decide count nowhere, as `movingPostIds` does).
 * Then, until nothing changes, every accepted move is checked again against
 * the whole final layout: refused moves stay where they were, so a move that
 * now collides with one is refused too, as `batch_conflict` when that is the
 * only reason. What is left accepted holds together wherever the rest end up.
 */
export function judgeAccountMoves(moves: LayoutMove[], account: AccountLayout): Map<string, LayoutVerdict> {
  const state = new Map<string, 'accepted' | 'refused'>();
  const verdicts = new Map<string, LayoutVerdict>();

  const timesFor = (self: string, withRefused: boolean) => {
    const out = [...account.fixed];
    for (const m of moves) {
      if (m.postId === self) continue;
      const s = state.get(m.postId);
      if (s === 'accepted') out.push(m.at);
      else if (s === 'refused' && withRefused && m.from !== null) out.push(m.from);
    }
    return out;
  };

  /** Refused: on its own, or (`dependsOn`) only next to batch posts that stay put. */
  const refuse = (m: LayoutMove, refusal: PostingGuardRefusal | DailyCapRefusal) => {
    state.set(m.postId, 'refused');
    if (ruleAt(timesFor(m.postId, false), m.at, account)) {
      verdicts.set(m.postId, { ok: false, refusal });
      return;
    }
    const near = moves
      .filter((o) => o.postId !== m.postId && state.get(o.postId) === 'refused' && o.from !== null)
      .map((o) => ({ id: o.postId, d: Math.abs((o.from as number) - m.at) }))
      .filter((o) => o.d <= SPAN_MS)
      .sort((a, b) => a.d - b.d);
    const closest = near.filter((o) => o.d < MIN_GAP_MS);
    verdicts.set(m.postId, { ok: false, dependsOn: (closest.length ? closest : near).map((o) => o.id) });
  };

  for (const m of moves) if (m.stays) state.set(m.postId, 'refused');
  for (const m of moves) {
    if (m.stays) continue;
    const refusal = ruleAt(timesFor(m.postId, true), m.at, account);
    if (refusal) refuse(m, refusal);
    else {
      state.set(m.postId, 'accepted');
      verdicts.set(m.postId, { ok: true });
    }
  }

  for (let changed = true; changed; ) {
    changed = false;
    for (const m of moves) {
      if (state.get(m.postId) !== 'accepted') continue;
      const refusal = ruleAt(timesFor(m.postId, true), m.at, account);
      if (!refusal) continue;
      refuse(m, refusal);
      changed = true;
    }
  }
  return verdicts;
}

/** The internal route's answer for one refused move. */
export function layoutRefusalPayload(
  postId: string,
  verdict: Exclude<LayoutVerdict, { ok: true }>,
  workspaceId?: string | null
) {
  if ('refusal' in verdict) {
    const { refusal } = verdict;
    const body = isDailyCapRefusal(refusal)
      ? dailyCapRefusalPayload(refusal, workspaceId)
      : postingGuardRefusalPayload(refusal, workspaceId);
    return { postId, ...body };
  }
  const named = verdict.dependsOn.join(', ');
  return {
    postId,
    error: 'batch_conflict',
    message:
      `Not moved: at its new time this post would break the account's spacing or daily limit next to post ${named}, ` +
      'which stays at its old time because its own change in this call was refused. Nothing changed for this post. ' +
      'Fix that post first, then move this one again, or give this one another time.',
    dependsOn: verdict.dependsOn,
    retryable: false,
  };
}

const MAX_MOVES = 50;

/**
 * Check a batch's moves (`{postId, scheduledFor}`, in the order they would be
 * applied) and return the refusal for each one that must not be made.
 * `staying`: batch posts whose own change was refused; they count at their
 * stored times and are named in `dependsOn`.
 *
 * Only scheduled posts of this workspace count as moves; anything else is
 * left to its own route. Reads: the moved posts, then per account its posting
 * settings, its owner and its committed posts from a span before the earliest
 * move to two days and a span past the latest.
 */
export async function checkBatchLayout(
  workspaceId: string,
  input: Array<{ postId: string; scheduledFor: string }>,
  staying: readonly string[] = [],
): Promise<Array<ReturnType<typeof layoutRefusalPayload>>> {
  const refused = await judgeBatchLayout(workspaceId, input, staying);
  return refused.map(({ postId, verdict }) => layoutRefusalPayload(postId, verdict, workspaceId));
}

/** A move `judgeBatchLayout` refuses, with the verdict a surface words its own way. */
export interface RefusedMove {
  postId: string;
  verdict: Exclude<LayoutVerdict, { ok: true }>;
}

/**
 * `checkBatchLayout`'s reads and judgement, answering the verdicts themselves:
 * the internal route words them for the agent (`layoutRefusalPayload`), and
 * the REST batches word them as the API does (`POST /api/v1/posts/schedule`).
 */
export async function judgeBatchLayout(
  workspaceId: string,
  input: Array<{ postId: string; scheduledFor: string }>,
  staying: readonly string[] = [],
): Promise<RefusedMove[]> {
  const seen = new Set<string>();
  const wanted: Array<{ postId: string; at: number; stays?: boolean }> = [];
  for (const { postId, scheduledFor } of input.slice(0, MAX_MOVES)) {
    const at = new Date(scheduledFor).getTime();
    if (seen.has(postId) || Number.isNaN(at)) continue;
    seen.add(postId);
    wanted.push({ postId, at });
  }
  if (wanted.length === 0) return [];
  for (const postId of staying.slice(0, MAX_MOVES)) {
    if (seen.has(postId)) continue;
    seen.add(postId);
    wanted.push({ postId, at: 0, stays: true });
  }

  const db = getAdminDb();
  const docs = await db.getAll(...wanted.map((w) => db.collection('posts').doc(w.postId)));
  const byAccount = new Map<string, { platform: string; ownerId?: string; moves: LayoutMove[] }>();
  wanted.forEach((w, i) => {
    const data = docs[i]?.data();
    if (!data || data.workspaceId !== workspaceId || data.status !== 'scheduled' || data.deletedAt) return;
    if (typeof data.accountId !== 'string' || typeof data.platform !== 'string') return;
    const stored = data.scheduledFor?.toDate?.() ?? data.scheduledFor;
    const from = stored instanceof Date ? stored.getTime() : null;
    const group = byAccount.get(data.accountId) ?? { platform: data.platform, ownerId: data.ownerId, moves: [] as LayoutMove[] };
    group.moves.push(w.stays ? { postId: w.postId, at: from ?? 0, from, stays: true } : { postId: w.postId, at: w.at, from });
    byAccount.set(data.accountId, group);
  });

  const refused: RefusedMove[] = [];
  for (const [accountId, group] of byAccount) {
    const { platform, moves } = group;
    if (!GUARDED_PLATFORMS.has(platform) && !(platform in DAILY_POST_CAPS.free)) continue;
    const ats = moves.filter((m) => !m.stays).map((m) => m.at);
    if (ats.length === 0) continue;
    const [posting, owner, fixed] = await Promise.all([
      readPostingSettings(accountId),
      group.ownerId ? db.collection('users').doc(group.ownerId).get().then((d) => d.data()) : Promise.resolve(undefined),
      committedTimes(
        accountId,
        workspaceId,
        Math.min(...ats) - SPAN_MS,
        Math.max(...ats) + 2 * WINDOW_MS + SPAN_MS,
        new Set(moves.map((m) => m.postId)),
      ),
    ]);
    const verdicts = judgeAccountMoves(moves, {
      platform,
      rules: { platform, tier: capTierFromUser(owner), posting },
      fixed,
    });
    for (const [postId, verdict] of verdicts) {
      if (!verdict.ok) refused.push({ postId, verdict });
    }
  }
  return refused;
}
