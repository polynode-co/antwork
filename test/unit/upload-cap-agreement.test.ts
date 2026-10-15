import fs from 'fs';
import path from 'path';
import { maxBytesFor, MAX_LOGO_BYTES } from '@/lib/media/upload-contract';
import {
  MAX_IMAGE_UPLOAD_BYTES,
  MAX_VIDEO_PDF_UPLOAD_BYTES,
  uploadCapForFile,
} from '@/lib/media/upload-limits';

/**
 * One upload ceiling, enforced in three places that cannot import each other.
 *
 * The browser checks `uploadCapForFile` before it asks for a URL, the Next
 * routes check `maxBytesFor` before they mint one, and the Python refuses in
 * `upload_size_cap_for_mime` when the agent-service takes the bytes. There is
 * no generator between the TypeScript and the Python, and `upload-limits.ts`
 * asks the next editor by comment to keep them in step — which is the weakest
 * kind of guarantee there is.
 *
 * It had already failed twice. The docs advertised 25 MB, a number nothing
 * enforced. The media page refused any video over 10 MB client-side while
 * agent-service accepted 100 MB, and a user hit it on 2026-08-30 with a 24 MB
 * MP4 that was inside every documented limit. And until this test, the
 * signed-URL route allowed a flat 1 GB for anything that was not a logo, so a
 * 300 MB file was refused everywhere except the one path where nothing
 * re-checks the bytes.
 */

const PYTHON = fs.readFileSync(
  path.join(process.cwd(), 'agent-service/app/storage/firebase_storage.py'),
  'utf8'
);

/**
 * Both sides now read `uploadLimits` from the platform rules: the TypeScript
 * from the canonical JSON, the Python from the generated mirror
 * (`test_platform_rules_sync.py` holds the mirror to the canonical file).
 */
const MIRROR = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), 'agent-service/app/mcp/platform_rules.json'), 'utf8')
) as { uploadLimits: Record<string, number> };

/** `_MAX_BYTES_IMAGE = _UPLOAD_LIMITS["imageBytes"]` → the mirror's value. */
function pythonCap(name: string): number {
  const m = PYTHON.match(new RegExp(`^${name}\\s*=\\s*_UPLOAD_LIMITS\\["(\\w+)"\\]`, 'm'));
  if (!m) throw new Error(`${name} not found in firebase_storage.py, or its shape changed`);
  return MIRROR.uploadLimits[m[1]];
}

describe('the upload ceiling is one number', () => {
  it('the Next routes hold images to the same cap as the browser', () => {
    expect(maxBytesFor('media', 'image/png')).toBe(MAX_IMAGE_UPLOAD_BYTES);
    expect(maxBytesFor('media', 'image/jpeg')).toBe(
      uploadCapForFile({ type: 'image/jpeg', name: 'a.jpg' })
    );
  });

  it('the Next routes hold video and PDF to the same cap as the browser', () => {
    expect(maxBytesFor('media', 'video/mp4')).toBe(MAX_VIDEO_PDF_UPLOAD_BYTES);
    expect(maxBytesFor('media', 'application/pdf')).toBe(MAX_VIDEO_PDF_UPLOAD_BYTES);
    expect(maxBytesFor('media', 'video/quicktime')).toBe(
      uploadCapForFile({ type: 'video/quicktime', name: 'a.mov' })
    );
  });

  it('a logo keeps its own ceiling', () => {
    // Deliberately separate: it is a workspace mark, not a post attachment,
    // and it shares a value with the image cap by coincidence rather than by
    // definition.
    expect(maxBytesFor('logo', 'image/png')).toBe(MAX_LOGO_BYTES);
  });

  it('agrees with the Python that actually refuses the bytes', () => {
    expect(MAX_IMAGE_UPLOAD_BYTES).toBe(pythonCap('_MAX_BYTES_IMAGE'));
    expect(MAX_VIDEO_PDF_UPLOAD_BYTES).toBe(pythonCap('_MAX_BYTES_VIDEO_PDF'));
  });

  it('is the number the docs publish', () => {
    // `/docs/limits` renders these two constants directly, so this only has to
    // catch the page being rewired to something else.
    const page = fs.readFileSync(
      path.join(process.cwd(), 'src/app/[locale]/(public)/docs/limits/page.tsx'),
      'utf8'
    );
    expect(page).toContain('MAX_IMAGE_UPLOAD_BYTES');
    expect(page).toContain('MAX_VIDEO_PDF_UPLOAD_BYTES');
  });
});
