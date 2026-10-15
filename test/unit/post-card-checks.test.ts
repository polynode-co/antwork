/**
 * The checks behind the MCP post card's status line, and its suggested
 * times. The checks must
 * never call a post ready that `publishBlocker` refuses, and never invent a
 * fact the payload does not carry (a connection check without a status).
 */
import { postChecks } from '../../agent-service/app/mcp/apps/_shared/post-checks';
import { publishBlocker } from '../../agent-service/app/mcp/apps/_shared/publish-blocker';
import { suggestedTimes, upcomingSlots } from '../../agent-service/app/mcp/apps/_shared/suggested-times';

const IMAGE = 'https://storage.example/u/photo.png';
const VIDEO = 'https://storage.example/u/clip.mp4';

const state = (checks: ReturnType<typeof postChecks>, key: string) => checks.find((c) => c.key === key)?.state;

describe('postChecks', () => {
  it('passes a healthy LinkedIn post with an image', () => {
    const checks = postChecks({ platform: 'linkedin', text: 'Hello', mediaUrls: [IMAGE], settings: {}, tokenHealthStatus: 'healthy' });
    expect(checks.map((c) => c.state)).toEqual(['ok', 'ok', 'ok']);
    expect(checks[0].title).toBe('5 / 3,000 characters');
    expect(checks[1].title).toBe('1 image attached');
  });

  it('omits the connection check when the payload has no status', () => {
    const checks = postChecks({ platform: 'linkedin', text: 'Hello', mediaUrls: [], settings: {} });
    expect(checks.some((c) => c.key === 'account')).toBe(false);
  });

  it('marks broken connections bad and expiring ones as a warning', () => {
    const base = { platform: 'x', text: 'Hi', mediaUrls: [], settings: {} };
    expect(state(postChecks({ ...base, tokenHealthStatus: 'needs_reconnection' }), 'account')).toBe('bad');
    expect(state(postChecks({ ...base, tokenHealthStatus: 'expired' }), 'account')).toBe('bad');
    expect(state(postChecks({ ...base, tokenHealthStatus: 'expiring_soon' }), 'account')).toBe('warn');
  });

  it('is bad wherever publishBlocker refuses', () => {
    const cases = [
      { platform: 'instagram', text: 'Caption', mediaUrls: [], settings: {} },
      { platform: 'youtube', text: 'Title', mediaUrls: [IMAGE], settings: {} },
      { platform: 'threads', text: 'x'.repeat(501), mediaUrls: [], settings: {} },
      { platform: 'linkedin', text: '  ', mediaUrls: [], settings: {} },
      { platform: 'tiktok', text: 'Caption', mediaUrls: [VIDEO], settings: {} },
    ];
    for (const c of cases) {
      expect(publishBlocker(c.platform, c.text, c.mediaUrls, c.settings)).not.toBeNull();
      expect(postChecks(c).some((check) => check.state === 'bad')).toBe(true);
    }
  });

  it('reports every problem, not just the first one publishBlocker stops at', () => {
    const checks = postChecks({ platform: 'instagram', text: 'x'.repeat(2300), mediaUrls: [], settings: {} });
    expect(state(checks, 'chars')).toBe('bad');
    expect(state(checks, 'media')).toBe('bad');
  });

  it('only warns on X over 280, which the server weighs', () => {
    expect(state(postChecks({ platform: 'x', text: 'a'.repeat(300), mediaUrls: [], settings: {} }), 'chars')).toBe('warn');
  });
});

describe('suggestedTimes', () => {
  it('falls back to common times, marked as such, without history', () => {
    expect(suggestedTimes([]).map((s) => [s.time, s.basis])).toEqual([
      ['09:30', 'common'],
      ['12:00', 'common'],
      ['18:00', 'common'],
    ]);
  });

  it('puts the hour that clearly does better first', () => {
    const at = (h: number, d: number) => new Date(2026, 9, d, h);
    const points = [
      { at: at(8, 1), rate: 12 }, { at: at(8, 2), rate: 12 },
      { at: at(15, 1), rate: 3 }, { at: at(15, 2), rate: 3 },
      { at: at(20, 1), rate: 4 }, { at: at(20, 2), rate: 4 },
    ];
    const [first] = suggestedTimes(points);
    expect(first).toMatchObject({ time: '08:00', basis: 'yours' });
  });
});

describe('upcomingSlots', () => {
  it('rolls a time that has passed (or is too close) to tomorrow, in time order', () => {
    const now = new Date(2026, 9, 10, 11, 45);
    const slots = upcomingSlots(suggestedTimes([]), now);
    expect(slots.map((s) => [s.at.getDate(), s.at.getHours(), s.at.getMinutes()])).toEqual([
      [10, 18, 0],
      [11, 9, 30],
      [11, 12, 0],
    ]);
  });
});
