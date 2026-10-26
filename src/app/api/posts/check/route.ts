import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { rateLimit } from '@/lib/rate-limit';
import { isWorkspaceMember, workspaceBillingOwner } from '@/lib/workspace-access';
import { composerAnswers, parseComposerDraft, type ComposerDraft } from '@/lib/posts/composer-verdict';
import { createCachedLookups } from '@/lib/posts/post-readiness';

/**
 * The composer's live verdict: "what does the engine say about the post on
 * screen?", for each account it targets, without saving anything.
 *
 * Typing does not save a draft, so between saves (and on a post never saved)
 * the validation bar had no server answer. The composer sends its current
 * state here about 600 ms after the last change (`compose/post-checker.ts`),
 * one draft per target account, built by the same `buildTargetDraftPayload`
 * the draft save uses. Each answer is the pair `/api/posts/draft` returns
 * (`composerAnswers`): `assessPost`'s draft phase and `publishVerdict`.
 *
 * Read-only: no post, media or quota document is written, and nothing needs a
 * post id. An account that is not this workspace's gets no answer.
 *
 * Cost per check, per account: its `social_accounts` doc, the billing owner's
 * `users` doc and two counts for the daily cap, plus library reads only for
 * media whose type or length the URL does not say. TikTok creator info is
 * asked only for a video of known length, cached for five minutes per account
 * (`publish-verdict.ts`). The composer does not send a state it already sent.
 *
 * Rate-limited per user in this instance's memory (`rate-limit.ts`): the
 * composer sends at most a few a minute, and an over-limit answer is a 429 the
 * bar treats as "no verdict" (the send still refuses for itself).
 */

type Json = Record<string, unknown>;

/** Accounts one check judges; the composer's selection is far below this. */
const MAX_TARGETS = 25;
const LIMIT_PER_MINUTE = 60;

export async function POST(request: NextRequest) {
  let userId: string | undefined;
  try {
    const auth = await verifyAuthOrRespond(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;

    const limited = rateLimit(`posts-check:${userId}`, LIMIT_PER_MINUTE, 60_000);
    if (!limited.allowed) {
      // error-reporting: log-only — the composer debounces; this only blunts a
      // runaway client, and the bar shows no verdict until the next check.
      return NextResponse.json(
        { error: 'Too many checks', code: 'rate_limited' },
        { status: 429, headers: { 'Retry-After': String(limited.retryAfterSeconds) } },
      );
    }

    // error-reporting: log-only — an unparseable body is answered as a 400 below
    const body = (await request.json().catch(() => null)) as Json | null;
    const workspaceId = body?.workspaceId;
    if (typeof workspaceId !== 'string' || !workspaceId) {
      return NextResponse.json({ error: 'workspaceId is required', code: 'invalid_arguments' }, { status: 400 });
    }
    const rawDrafts = body?.drafts;
    if (!Array.isArray(rawDrafts) || rawDrafts.length === 0 || rawDrafts.length > MAX_TARGETS) {
      return NextResponse.json(
        { error: `drafts must be a list of 1 to ${MAX_TARGETS} drafts`, code: 'invalid_arguments' },
        { status: 400 },
      );
    }
    const drafts: Array<ComposerDraft & { accountId: string }> = [];
    for (const [index, raw] of rawDrafts.entries()) {
      const draft = parseComposerDraft(raw, `drafts[${index}]`);
      if (typeof draft === 'string') {
        return NextResponse.json({ error: draft, code: 'invalid_arguments' }, { status: 400 });
      }
      if (!draft.accountId) {
        return NextResponse.json({ error: `drafts[${index}].accountId is required`, code: 'invalid_arguments' }, { status: 400 });
      }
      drafts.push(draft as ComposerDraft & { accountId: string });
    }
    if (!(await isWorkspaceMember(userId, workspaceId))) {
      return NextResponse.json({ error: 'Forbidden - not a member of this workspace', code: 'forbidden' }, { status: 403 });
    }

    // The platform comes from the account, never from the browser.
    const db = getAdminDb();
    const ids = Array.from(new Set(drafts.map((d) => d.accountId)));
    const snaps = await db.getAll(...ids.map((id) => db.collection('social_accounts').doc(id)));
    const platformOf = new Map<string, string>();
    snaps.forEach((snap, i) => {
      const data = snap.exists ? snap.data() : undefined;
      if (data?.platform && data.workspaceId === workspaceId) {
        platformOf.set(ids[i], String(data.platform).toLowerCase());
      }
    });

    // The daily cap is the billing owner's, as a new post's `ownerId` is. One
    // read for every account in the check.
    const actorId = userId;
    let owner: Promise<string> | null = null;
    const ownerOf = () => (owner ??= workspaceBillingOwner(workspaceId, actorId));
    // Accounts in a check usually share their files; read each once.
    const lookups = createCachedLookups();

    const results = await Promise.all(
      drafts
        .filter((draft) => platformOf.has(draft.accountId))
        .map(async (draft) => {
          const post: Json = {
            content: draft.content,
            accountId: draft.accountId,
            platform: platformOf.get(draft.accountId),
            ...(draft.platformMetadata !== undefined ? { platformMetadata: draft.platformMetadata } : {}),
          };
          const answers = await composerAnswers({ postId: null, workspaceId, ownerOf, post, lookups });
          return { accountId: draft.accountId, ...answers };
        }),
    );
    return NextResponse.json({ results });
  } catch (error) {
    return serverErrorResponse(error, 'api.posts.check', {
      distinctId: userId,
      body: { error: 'Failed to check the post' },
    });
  }
}
