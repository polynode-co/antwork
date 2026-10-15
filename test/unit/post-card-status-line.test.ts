/**
 * The MCP post card's status line: one sentence under the header that says
 * whether the post can go out. It must never call a post ready that
 * `publishBlocker` refuses, and when it is red it names the one thing in the
 * way with the button that fixes it.
 */
import { postStatusLine, goesOutIn, timeAgo } from '../../agent-service/app/mcp/apps/_shared/post-status';
import { publishBlocker } from '../../agent-service/app/mcp/apps/_shared/publish-blocker';

const IMAGE = 'https://storage.example/u/photo.png';
const NOW = new Date('2026-10-15T10:00:00Z');
const base = { platform: 'linkedin', text: 'Hello', mediaUrls: [] as string[], settings: {}, now: NOW };

describe('postStatusLine', () => {
  it('is green for a ready LinkedIn draft and says why in one line', () => {
    const line = postStatusLine({ ...base, tokenHealthStatus: 'healthy' });
    expect(line.tone).toBe('ok');
    expect(line.main).toBe('Ready to post');
    expect(line.detail).toBe('5 / 3,000 characters · text only · account connected');
    expect(line.short).toBe('5 / 3,000');
    expect(line.fix).toBeNull();
  });

  it('is red for an Instagram draft with no media, and offers Add media', () => {
    const line = postStatusLine({ ...base, platform: 'instagram' });
    expect(line.tone).toBe('bad');
    expect(line.main).toBe('1 thing before it can publish');
    expect(line.detail).toBe('Instagram needs an image or a video');
    expect(line.fix).toBe('media');
    expect(line.fixLabel).toBe('Add media');
  });

  it('counts every blocker but names only the first', () => {
    const line = postStatusLine({ ...base, platform: 'tiktok', text: 'x' });
    expect(line.main).toBe('2 things before it can publish');
    expect(line.detail).toBe('TikTok needs a video');
  });

  it('sends a TikTok audience problem to the settings panel', () => {
    const line = postStatusLine({ ...base, platform: 'tiktok', mediaUrls: ['https://s/clip.mp4'] });
    expect(line.fix).toBe('settings');
  });

  it('sends an over-limit text to the editor, not to a card that cannot edit it', () => {
    const line = postStatusLine({ ...base, platform: 'threads', text: 'a'.repeat(501) });
    expect(line.tone).toBe('bad');
    expect(line.fix).toBe('text');
  });

  it('is never green where publishBlocker refuses', () => {
    const cases = [
      { platform: 'instagram', text: 'Hi', mediaUrls: [] },
      { platform: 'youtube', text: 'Hi', mediaUrls: [IMAGE] },
      { platform: 'linkedin', text: '', mediaUrls: [] },
      { platform: 'tiktok', text: 'Hi', mediaUrls: ['https://s/clip.mp4'] },
    ];
    for (const c of cases) {
      expect(publishBlocker(c.platform, c.text, c.mediaUrls, {})).not.toBeNull();
      expect(postStatusLine({ ...c, settings: {}, now: NOW }).tone).toBe('bad');
    }
  });

  it('states a scheduled time, its zone and how long until it goes out', () => {
    const line = postStatusLine({
      ...base,
      status: 'scheduled',
      scheduledFor: '2026-10-16T00:00:00Z',
      timeZone: 'Europe/Madrid',
    });
    expect(line.tone).toBe('scheduled');
    expect(line.main).toMatch(/^Scheduled · .*2:00/);
    expect(line.detail).toBe('Europe/Madrid · goes out in 14 h');
    expect(line.fix).toBe('reschedule');
  });

  it('puts a scheduled post that can no longer publish in red', () => {
    const line = postStatusLine({ ...base, platform: 'instagram', status: 'scheduled', scheduledFor: '2026-10-16T00:00:00Z' });
    expect(line.tone).toBe('bad');
  });

  it('links a published post to the live one', () => {
    const line = postStatusLine({
      ...base,
      status: 'published',
      publishedAt: '2026-10-15T08:00:00Z',
      publishedUrl: 'https://linkedin.com/feed/update/1',
    });
    expect(line).toMatchObject({ tone: 'published', main: 'Published · 2 h ago', fix: 'view', fixLabel: 'View on LinkedIn' });
  });

  it('says why a failed post did not go out', () => {
    const line = postStatusLine({ ...base, status: 'failed', errorMessage: 'Token expired.' });
    expect(line).toMatchObject({ tone: 'failed', main: "Didn't publish", detail: 'Token expired' });
  });
});

describe('relative times', () => {
  it('reads like a person would say it', () => {
    expect(goesOutIn(35 * 60_000)).toBe('in 35 min');
    expect(goesOutIn(14 * 3_600_000)).toBe('in 14 h');
    expect(goesOutIn(72 * 3_600_000)).toBe('in 3 days');
    expect(timeAgo(new Date(NOW.getTime() - 20_000), NOW)).toBe('just now');
    expect(timeAgo(new Date(NOW.getTime() - 3 * 86_400_000), NOW)).toBe('3 days ago');
  });
});
