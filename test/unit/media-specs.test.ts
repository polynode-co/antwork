import {
  isFileSizeValid,
  isMediaCountValid,
  validateMediaForPlatform,
  detectMediaTypeFromPath,
  type MediaType,
} from '@/lib/platforms/common/media-specs';

// Build a minimal File-like object. validateMediaForPlatform only reads
// `.type`, `.name` and `.size`, so we avoid depending on a DOM File global.
function fakeFile(name: string, type: string, size: number): File {
  return { name, type, size } as unknown as File;
}

const MB = 1024 * 1024;

describe('isFileSizeValid', () => {
  it('accepts a file exactly at the platform limit', () => {
    // X images cap at 5 MB
    expect(isFileSizeValid('x', 'image', 5 * MB)).toBe(true);
  });

  it('rejects a file one byte over the limit', () => {
    expect(isFileSizeValid('x', 'image', 5 * MB + 1)).toBe(false);
  });

  it('accepts a small file well under the limit', () => {
    expect(isFileSizeValid('linkedin', 'image', 100)).toBe(true);
  });

  it('is case-insensitive on the platform name', () => {
    expect(isFileSizeValid('X', 'image', 5 * MB)).toBe(true);
  });

  it('returns false for an unknown platform or an unsupported media type', () => {
    expect(isFileSizeValid('myspace', 'image', 10)).toBe(false);
    expect(isFileSizeValid('x', 'document', 10)).toBe(true); // x supports pdf
    expect(isFileSizeValid('youtube', 'image', 10)).toBe(false); // youtube has no image spec
  });
});

describe('isMediaCountValid', () => {
  it('accepts a count exactly at the per-post max', () => {
    expect(isMediaCountValid('x', 'image', 4)).toBe(true); // x allows 4 images
    expect(isMediaCountValid('linkedin', 'image', 9)).toBe(true);
  });

  it('rejects a count over the per-post max', () => {
    expect(isMediaCountValid('x', 'image', 5)).toBe(false);
    expect(isMediaCountValid('x', 'video', 2)).toBe(false); // 1 video max
  });

  it('accepts a single item and returns false for unknown platform/type', () => {
    expect(isMediaCountValid('instagram', 'image', 1)).toBe(true);
    expect(isMediaCountValid('nope', 'image', 1)).toBe(false);
    expect(isMediaCountValid('youtube', 'image', 1)).toBe(false);
  });

  it('takes 1 to 35 photos on TikTok', () => {
    expect(isMediaCountValid('tiktok', 'image', 1)).toBe(true);
    expect(isMediaCountValid('tiktok', 'image', 35)).toBe(true);
    expect(isMediaCountValid('tiktok', 'image', 36)).toBe(false);
  });
});

describe('detectMediaTypeFromPath', () => {
  const cases: Array<[string, MediaType | null]> = [
    ['photo.jpg', 'image'],
    ['PHOTO.JPEG', 'image'],
    ['image.png', 'image'],
    ['banner.webp', 'image'],
    ['pic.bmp', 'image'],
    ['clip.mp4', 'video'],
    ['movie.MOV', 'video'],
    ['video.webm', 'video'],
    ['deck.pdf', 'document'],
    ['loop.gif', 'gif'],
    ['archive.zip', null],
    ['no-extension', null],
    ['', null],
  ];

  it.each(cases)('detects %s as %s', (path, expected) => {
    expect(detectMediaTypeFromPath(path)).toBe(expected);
  });

  it('classifies .gif as gif rather than image', () => {
    expect(detectMediaTypeFromPath('anim.gif')).toBe('gif');
  });

  it('detects type from a full storage path', () => {
    expect(detectMediaTypeFromPath('/uploads/2026/report.pdf')).toBe('document');
  });
});

describe('validateMediaForPlatform', () => {
  it('returns valid for an in-spec image', () => {
    const result = validateMediaForPlatform('x', fakeFile('a.png', 'image/png', 1 * MB));
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it('flags an oversized file', () => {
    const result = validateMediaForPlatform('x', fakeFile('a.png', 'image/png', 6 * MB));
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('exceeds'))).toBe(true);
  });

  it('flags an unsupported platform', () => {
    const result = validateMediaForPlatform('myspace', fakeFile('a.png', 'image/png', 1 * MB));
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toContain('not supported');
  });

  it('takes a PNG on TikTok, which is sent as a JPEG', () => {
    expect(validateMediaForPlatform('tiktok', fakeFile('a.png', 'image/png', 1 * MB)).valid).toBe(true);
  });

  it('flags an unsupported media type for the platform (e.g. image on YouTube)', () => {
    const result = validateMediaForPlatform('youtube',fakeFile('a.png', 'image/png', 1 * MB));
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.toLowerCase().includes('does not support'))).toBe(true);
  });

  it('flags exceeding the max item count when adding to existing media', () => {
    const existing = Array.from({ length: 4 }, () => ({ type: 'image' as MediaType }));
    const result = validateMediaForPlatform('x', fakeFile('a.png', 'image/png', 1 * MB), existing);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('Maximum'))).toBe(true);
  });

  it('flags mixing image and video where the platform disallows it', () => {
    const result = validateMediaForPlatform(
      'x',
      fakeFile('a.mp4', 'video/mp4', 1 * MB),
      [{ type: 'image' }]
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.toLowerCase().includes('mixing'))).toBe(true);
  });
});
