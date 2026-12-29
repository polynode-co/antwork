import { NextRequest, NextResponse } from 'next/server';
import { withWorkspaceOffer } from '@/lib/billing/refusal-offer';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { findRecentIngest, ingestUrl, serverTiming, type IngestTimings } from '@/lib/media/ingest-url';
import { storageRefusalForAgent } from '@/lib/media/storage-limit';
import { listPublicDriveFolder } from '@/lib/media/drive-folder';
import { driveFolderId } from '@/lib/media/share-links';

// error-reporting: log-only — a malformed request from the agent, refused with
// a code; nothing was fetched.
const invalid = (message: string) => NextResponse.json({ error: 'invalid_arguments', message }, { status: 400 });

/**
 * POST /api/internal/workspace/[workspaceId]/media-ingest
 *
 * Called by the agent service (OIDC auth) for `add_media(url=…)` once
 *: fetch the URL (SSRF-safe), store the file and
 * add it to the library, through `ingestUrl` (`src/lib/media/ingest-url.ts`),
 * the same function `POST /api/v1/media` uses. Attaching to posts stays with
 * the agent's `_attach_to_posts`, as before; the per-user URL rate limit
 * stays in the agent too.
 *
 * Body: { actorId, url, reuseOnly? }
 * 200:  { mediaId, url, type, mimeType, size, durationSeconds, reused }
 *     | { reuseMiss: true } — `reuseOnly` (the agent's URL limit is used up)
 *       and this workspace stored nothing from that link in the last 24 hours
 *     | { failure: { code, status?, size?, maxSize? } } — the agent's
 *       `UrlUploadFailure`, which it words for the model as it always has.
 *     | { folder: { links, names, total } } — a public Google Drive folder
 *       (`listPublicDriveFolder`): its media files' links, in name order, which
 *       the agent then adds as `urls`. Nothing is fetched or stored here.
 *       Folder failures are `private_link` (not shared publicly) and
 *       `empty_folder`; without `GOOGLE_DRIVE_API_KEY` a folder is `folder_link`.
 * 402:  { error: 'storage_limit_reached', userMessage, upgradeUrl, ... } — the
 *       fetched file would overfill the owner's media storage; nothing stored.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as { actorId?: unknown; url?: unknown; reuseOnly?: unknown };
    if (typeof body.actorId !== 'string' || !body.actorId) return invalid('actorId is required.');
    if (typeof body.url !== 'string' || !body.url.trim()) return invalid('url is required.');

    if (!(await isWorkspaceMember(body.actorId, workspaceId))) {
      return NextResponse.json({ error: 'Actor is not a member of this workspace' }, { status: 403 });
    }

    if (body.reuseOnly === true) {
      const recent = await findRecentIngest(workspaceId, body.url.trim());
      return NextResponse.json(recent ? { ...recent, reused: true } : { reuseMiss: true });
    }
    const folderId = driveFolderId(body.url);
    if (folderId) {
      const listing = await listPublicDriveFolder(folderId);
      if (listing.kind === 'listed') {
        return NextResponse.json({ folder: { links: listing.links, names: listing.names, total: listing.total } });
      }
      if (listing.kind === 'failure') {
        return NextResponse.json({ failure: { code: listing.code, provider: 'google_drive', folder: true } });
      }
      // `disabled`: refused as `folder_link` by `ingestUrl`, as before.
    }
    const timings: IngestTimings = {};
    const outcome = await ingestUrl({ workspaceId, userId: body.actorId, sourceUrl: body.url.trim(), savedVia: 'ai', timings });
    // Where the time went (reuse lookup, download, plan check, store, library
    // record), for whoever reads the response; the same phases are logged.
    const timing = serverTiming(timings);
    const headers = timing ? { 'Server-Timing': timing } : undefined;
    if (!outcome.ok && outcome.failure.code === 'storage_limit_reached' && outcome.failure.refusal) {
      return NextResponse.json(await withWorkspaceOffer(storageRefusalForAgent(outcome.failure.refusal), workspaceId, outcome.failure.refusal.nextPlan), { status: 402, headers });
    }
    if (!outcome.ok) return NextResponse.json({ failure: outcome.failure }, { headers });
    return NextResponse.json({ ...outcome.media, reused: outcome.reused }, { headers });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.media_ingest', {
      body: { error: 'Failed to upload media.' },
      workspaceId,
    });
  }
}
