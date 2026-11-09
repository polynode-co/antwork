import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { canInWorkspace } from '@/lib/workspace-access';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { FIT_MODES, type FitMode } from '@/lib/media/fit-image';
import { fitMediaList } from '@/lib/posts/fit-post-media';
import { imageRatioRange } from '@/lib/platforms/common/media-file-rules';
import { publishTypeFor } from '@/lib/platforms/common/media-specs';

/** A post carries at most a carousel's worth of files; far above any platform's cap. */
const MAX_MEDIA = 20;

const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((v) => typeof v === 'string' && v.length > 0);

// error-reporting: log-only — a malformed request from the composer, refused
// with a code; nothing was written.
const invalid = (message: string) =>
  NextResponse.json({ error: message, code: 'invalid_arguments' }, { status: 400 });

/**
 * POST /api/workspace/[workspaceId]/media/fit
 *
 * The composer's "Crop to fit" / "Fit with background", the web twin of MCP
 * `add_media(fit=…)`. Each image in `mediaUrls` that the account's platform
 * refuses for its aspect ratio is replaced by a fitted copy stored in the
 * library (`fitMediaList`, the engine `fitPostMedia` runs); the original stays
 * in the library.
 *
 * No post is written: the composer's media list is the state its draft saves
 * write, so a server write here would be overwritten by the next save. The
 * composer swaps `mediaUrls` in and saves as for any media edit.
 *
 * Body: { accountId, mediaUrls: string[], mode: 'crop' | 'pad', platformMetadata? }
 * 200:  { mediaUrls, fitted: [{from, url, mediaId, width, height}], fitNotes: [{url?, reason, message}] }
 * 400:  `invalid_arguments`, `no_ratio_rule` (the account's platform takes any ratio).
 * 403:  not allowed to edit posts in this workspace. 404: account not in this workspace.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  let userId: string | undefined;
  try {
    const auth = await verifyAuthOrRespond(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;

    // error-reporting: log-only — an unparseable body is answered as a 400 below
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const accountId = body?.accountId;
    const mediaUrls = body?.mediaUrls;
    const mode = body?.mode;
    if (typeof accountId !== 'string' || !accountId) return invalid('accountId is required.');
    if (!isStringList(mediaUrls) || mediaUrls.length === 0) return invalid('mediaUrls must be a non-empty list of URLs.');
    if (mediaUrls.length > MAX_MEDIA) return invalid(`At most ${MAX_MEDIA} files can be fitted at once.`);
    if (!FIT_MODES.includes(mode as FitMode)) return invalid("mode must be 'crop' or 'pad'.");

    if (!(await canInWorkspace(userId, workspaceId, 'edit_post'))) {
      return NextResponse.json({ error: 'Forbidden', code: 'forbidden' }, { status: 403 });
    }

    // The platform comes from the account, never from the browser.
    const account = await getAdminDb().collection('social_accounts').doc(accountId).get();
    const accountData = account.exists ? account.data() : undefined;
    if (!accountData || accountData.workspaceId !== workspaceId) {
      // error-reporting: log-only — an account outside this workspace, refused.
      return NextResponse.json({ error: 'Account not found', code: 'account_not_found' }, { status: 404 });
    }
    const platform = String(accountData.platform ?? '').toLowerCase();
    const range = imageRatioRange(platform, {
      instagramStory: publishTypeFor(body?.platformMetadata, accountId) === 'story',
    });
    if (!range) {
      // error-reporting: log-only — the composer only offers fit on a ratio
      // refusal; a stale click after switching to a story lands here.
      return NextResponse.json(
        { error: 'This platform takes images of any aspect ratio here.', code: 'no_ratio_rule' },
        { status: 400 },
      );
    }

    const result = await fitMediaList({ workspaceId, actorId: userId, mode: mode as FitMode }, mediaUrls, range);

    await captureServer(userId, EVENTS.MEDIA_FIT_APPLIED, {
      workspace_id: workspaceId,
      platform,
      mode,
      fitted_count: result.fitted.length,
      note_reasons: Array.from(new Set(result.fitNotes.map((n) => n.reason))),
    });

    return NextResponse.json({ mediaUrls: result.list, fitted: result.fitted, fitNotes: result.fitNotes });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.media_fit', {
      distinctId: userId,
      workspaceId,
      body: { error: 'Failed to fit media' },
    });
  }
}
