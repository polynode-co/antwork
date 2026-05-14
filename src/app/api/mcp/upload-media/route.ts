// HMAC-authenticated media upload endpoint for MCP-initiated flows.
//
// The MCP server mints a `media-upload` token bound to (uid, wid) and
// hands the user a URL on /upload-media/[token]. That page POSTs the file
// here as multipart. We re-verify the token, stream the file into Firebase
// Storage with the admin SDK, and create a `media` Firestore doc the rest
// of the app already understands. No Firebase session is required because
// the HMAC signature is the proof of authorization for this single shot.

import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { initializeAdmin, admin, adminDb } from '@/lib/firebase-admin';
import { verifyMcpConnectToken } from '@/lib/mcp-connect-token';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Per-type ceilings — match the bytes that Firebase Storage / publishers
// can actually push downstream. Anything bigger gets rejected up-front so
// the user sees an error instead of a stuck upload.
const MAX_BYTES_BY_KIND: Record<MediaKind, number> = {
  image: 25 * 1024 * 1024,
  video: 100 * 1024 * 1024,
  document: 25 * 1024 * 1024,
  other: 25 * 1024 * 1024,
};

type MediaKind = 'image' | 'video' | 'document' | 'other';

function classify(mime: string, name: string): MediaKind {
  const m = (mime || '').toLowerCase();
  const n = (name || '').toLowerCase();
  if (m.startsWith('image/') || /\.(png|jpe?g|gif|webp|heic|bmp)$/i.test(n)) return 'image';
  if (m.startsWith('video/') || /\.(mp4|mov|webm|m4v|avi)$/i.test(n)) return 'video';
  if (m === 'application/pdf' || n.endsWith('.pdf')) return 'document';
  return 'other';
}

function safeFilename(input: string): string {
  // Strip path bits + collapse anything that isn't safe in a Firebase
  // Storage object name. Keep the extension intact.
  const base = input.split(/[\\/]/).pop() || 'upload';
  return base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100) || 'upload';
}

export async function POST(request: NextRequest) {
  const claims = verifyMcpConnectToken(
    request.headers.get('x-mcp-token') || request.nextUrl.searchParams.get('token'),
    'media-upload',
  );
  if (!claims) {
    return NextResponse.json(
      { error: 'Invalid or expired upload link. Ask the assistant for a new one.' },
      { status: 401 },
    );
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: 'Expected multipart/form-data with a `file` field.' }, { status: 400 });
  }

  const fileEntry = form.get('file');
  if (!(fileEntry instanceof File)) {
    return NextResponse.json({ error: 'No file received.' }, { status: 400 });
  }
  const file = fileEntry as File;

  if (!file.size) {
    return NextResponse.json({ error: 'File is empty.' }, { status: 400 });
  }

  const kind = classify(file.type, file.name);
  const cap = MAX_BYTES_BY_KIND[kind];
  if (file.size > cap) {
    return NextResponse.json(
      { error: `File too large for a ${kind}. Limit: ${Math.floor(cap / (1024 * 1024))} MB.` },
      { status: 413 },
    );
  }

  const filename = safeFilename(file.name || 'upload');

  initializeAdmin();
  const bucket = admin.storage().bucket();
  // Match the existing path scheme used by the frontend uploader so the
  // Firestore-driven media gallery can find it the same way it finds files
  // uploaded from the compose page.
  const objectName = `workspace-media/${claims.wid}/${crypto.randomUUID()}-${filename}`;
  const downloadToken = crypto.randomUUID();

  // Optional client-captured thumbnail for videos — saves a server-side
  // ffmpeg decode the next time list_media renders a preview. Skipped for
  // non-video uploads. The cap matches the per-tile preview the picker
  // expects: anything larger is almost certainly a misuse of the field.
  let previewDataUrl: string | null = null;
  if (kind === 'video') {
    const thumbEntry = form.get('thumbnail');
    if (thumbEntry instanceof File && thumbEntry.size > 0 && thumbEntry.size <= 512 * 1024) {
      const mime = thumbEntry.type || 'image/jpeg';
      const buf = Buffer.from(await thumbEntry.arrayBuffer());
      previewDataUrl = `data:${mime};base64,${buf.toString('base64')}`;
    }
  }

  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const blob = bucket.file(objectName);
    await blob.save(buffer, {
      metadata: {
        contentType: file.type || 'application/octet-stream',
        cacheControl: 'public, max-age=31536000',
        metadata: {
          firebaseStorageDownloadTokens: downloadToken,
          uploadedVia: 'mcp',
          mcpUploaderUid: claims.uid,
        },
      },
    });

    const url = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(
      objectName,
    )}?alt=media&token=${downloadToken}`;

    const mediaDoc: Record<string, unknown> = {
      workspaceId: claims.wid,
      url,
      name: filename,
      type: kind === 'other' ? 'image' : kind,
      size: file.size,
      uploadedAt: new Date(),
      uploadedBy: claims.uid,
      usedInPosts: 0,
      tags: ['mcp-upload'],
    };
    if (previewDataUrl) mediaDoc.previewDataUrl = previewDataUrl;
    const mediaRef = await adminDb.collection('media').add(mediaDoc);

    return NextResponse.json({
      success: true,
      mediaId: mediaRef.id,
      url,
      type: kind,
      name: filename,
      size: file.size,
    });
  } catch (err) {
    console.error('[mcp upload-media] failed:', err);
    return NextResponse.json(
      { error: 'Upload failed. Please try again.' },
      { status: 500 },
    );
  }
}
