/**
 * The MCP post card's pre-flight: the reasons its Schedule / Publish buttons
 * are disabled, matching the composer's validation bar so the two surfaces
 * refuse the same posts. Wrong in the strict direction is the costly one — a
 * disabled button on a post that would publish — so the lenient cases are
 * pinned as hard as the refusals.
 */
import { publishBlocker } from '../../agent-service/app/mcp/apps/_shared/publish-blocker';

const VIDEO = 'https://storage.example/u/clip.mp4?alt=media';
const IMAGE = 'https://storage.example/u/photo.png';
const NO_EXT = 'https://storage.example/o/abc123?alt=media';

describe('publishBlocker', () => {
  it('passes a LinkedIn text post', () => {
    expect(publishBlocker('linkedin', 'Hello', [], {})).toBeNull();
  });

  it('refuses empty text, except where the caption is optional', () => {
    expect(publishBlocker('linkedin', '  ', [], {})).toMatch(/needs some text/);
    expect(publishBlocker('tiktok', '', [VIDEO], { privacyLevel: 'SELF_ONLY' })).toBeNull();
  });

  it('refuses text over the platform limit, counting code points', () => {
    expect(publishBlocker('threads', 'x'.repeat(501), [], {})).toMatch(/500-character/);
    // 500 emoji are 1000 UTF-16 units but 500 characters.
    expect(publishBlocker('threads', '😀'.repeat(500), [], {})).toBeNull();
  });

  it('leaves X to the server, which counts weighted characters', () => {
    expect(publishBlocker('x', `${'a'.repeat(250)} https://example.com/${'p'.repeat(80)}`, [], {})).toBeNull();
  });

  it('needs a video on video-only platforms, but trusts an extensionless URL', () => {
    expect(publishBlocker('youtube', 'Title', [], {})).toMatch(/needs a video/);
    expect(publishBlocker('youtube', 'Title', [IMAGE], {})).toMatch(/needs a video/);
    expect(publishBlocker('youtube', 'Title', [VIDEO], {})).toBeNull();
    expect(publishBlocker('youtube', 'Title', [NO_EXT], {})).toBeNull();
  });

  it('needs any media on Instagram and Pinterest', () => {
    expect(publishBlocker('instagram', 'Caption', [], {})).toMatch(/image or a video/);
    expect(publishBlocker('instagram', 'Caption', [IMAGE], {})).toBeNull();
  });

  it('needs a chosen TikTok audience', () => {
    expect(publishBlocker('tiktok', 'Caption', [VIDEO], {})).toMatch(/TikTok settings/);
    expect(publishBlocker('tiktok', 'Caption', [VIDEO], { privacyLevel: 'PUBLIC_TO_EVERYONE' })).toBeNull();
  });
});
