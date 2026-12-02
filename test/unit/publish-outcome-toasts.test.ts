/**
 * The composer's publish toast follows the queued post until the worker
 * reports, instead of announcing "published" at the moment of queueing.
 */
import { readPublishOutcome, shortPlatformName } from '@/lib/posts/publish-outcome';

type Listener = (snap: { data: () => Record<string, unknown> | undefined }) => void;
const listeners = new Map<string, Listener>();
const unsubscribed: string[] = [];

jest.mock('@/lib/firebase', () => ({ db: {} }));
jest.mock('@/lib/error-reporting', () => ({ reportHandledError: jest.fn() }));
jest.mock('firebase/firestore', () => ({
  doc: (_db: unknown, _col: string, id: string) => id,
  onSnapshot: (id: string, next: Listener) => {
    listeners.set(id, next);
    return () => unsubscribed.push(id);
  },
}));
const toast = { loading: jest.fn(), success: jest.fn(), error: jest.fn(), warning: jest.fn(), info: jest.fn(), dismiss: jest.fn() };
jest.mock('sonner', () => ({ toast }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { watchPublishOutcomes } = require('@/components/posts/publish-outcome-toasts') as typeof import('@/components/posts/publish-outcome-toasts');

const t = (key: string, values?: Record<string, string | number>) =>
  values ? `${key}(${Object.values(values).join('|')})` : key;
const options = () => ({
  t,
  workspaceId: 'ws',
  navigate: jest.fn(),
  retry: jest.fn(async () => true),
  schedule: jest.fn(async (_postId: string, _at: Date) => true),
  locale: 'en',
});
const emit = (id: string, data: Record<string, unknown>) => listeners.get(id)!({ data: () => data });

beforeEach(() => {
  listeners.clear();
  unsubscribed.length = 0;
  Object.values(toast).forEach((fn) => fn.mockClear());
});

describe('readPublishOutcome', () => {
  it('is pending while the post is still queued', () => {
    expect(readPublishOutcome({ status: 'scheduled', platform: 'linkedin' })).toEqual({ state: 'pending' });
  });

  it('reads the published URL from the platform entry', () => {
    expect(
      readPublishOutcome({
        status: 'published',
        platform: 'linkedin',
        platformStatus: { linkedin: { status: 'success', publishedUrl: 'https://lnkd.in/p' } },
      })
    ).toEqual({ state: 'live', url: 'https://lnkd.in/p' });
  });

  it('classifies a refusal with the same rules as the post details banner', () => {
    const out = readPublishOutcome({
      status: 'failed',
      platform: 'linkedin',
      platformStatus: {
        linkedin: { status: 'failed', statusCode: 401, errorMessage: 'expired', actionableAdvice: 'Please reconnect your LinkedIn account.' },
      },
    });
    expect(out).toMatchObject({ state: 'failed', kind: 'reconnect' });
  });

  it('names platforms the way a sentence needs them', () => {
    expect(shortPlatformName('x')).toBe('X');
    expect(shortPlatformName('youtube')).toBe('YouTube');
    expect(shortPlatformName('linkedin')).toBe('LinkedIn');
  });
});

describe('watchPublishOutcomes', () => {
  it('replaces the sending toast with the live one, in place, and stops listening', () => {
    watchPublishOutcomes([{ postId: 'p1', platform: 'linkedin', account: '@iker' }], options());
    expect(toast.loading).toHaveBeenCalledWith('sending(LinkedIn)', expect.objectContaining({ id: 'publish-p1' }));

    emit('p1', { status: 'scheduled', platform: 'linkedin' });
    expect(toast.success).not.toHaveBeenCalled();

    emit('p1', { status: 'published', platform: 'linkedin', platformStatus: { linkedin: { status: 'success', publishedUrl: 'https://x' } } });
    expect(toast.success).toHaveBeenCalledWith('live(LinkedIn)', expect.objectContaining({ id: 'publish-p1', description: '@iker' }));
    expect(unsubscribed).toEqual(['p1']);
  });

  it('offers Reconnect when the connection is the problem', () => {
    const opts = options();
    watchPublishOutcomes([{ postId: 'p1', platform: 'linkedin', account: '' }], opts);
    emit('p1', { status: 'failed', platform: 'linkedin', platformStatus: { linkedin: { status: 'failed', statusCode: 401, errorMessage: 'x', actionableAdvice: '' } } });
    const [title, toastOptions] = toast.error.mock.calls[0];
    expect(title).toBe('failed(LinkedIn)');
    expect(toastOptions.action.label).toBe('reconnect');
    toastOptions.action.onClick();
    expect(opts.navigate).toHaveBeenCalledWith('/workspace/ws/connections');
  });

  it('summarises a campaign once every account has reported, failures separately', () => {
    watchPublishOutcomes(
      [
        { postId: 'a', platform: 'linkedin', account: '' },
        { postId: 'b', platform: 'x', account: '' },
      ],
      options()
    );
    emit('a', { status: 'published', platform: 'linkedin' });
    expect(toast.warning).not.toHaveBeenCalled();
    emit('b', { status: 'failed', platform: 'x', errorMessage: 'boom' });
    expect(toast.error).toHaveBeenCalledWith('failed(X)', expect.objectContaining({ id: 'publish-b' }));
    expect(toast.warning).toHaveBeenCalledWith('liveSome(1|2)', expect.objectContaining({ id: 'publish-a' }));
  });

  it('gives up after a few minutes and points at Posts', () => {
    jest.useFakeTimers();
    watchPublishOutcomes([{ postId: 'p1', platform: 'linkedin', account: '' }], options());
    jest.advanceTimersByTime(3 * 60 * 1000);
    expect(toast.info).toHaveBeenCalledWith('stillSending(LinkedIn)', expect.objectContaining({ id: 'publish-p1' }));
    expect(unsubscribed).toEqual(['p1']);
    jest.useRealTimers();
  });

  /**
   * The page read its posts right after the send, while they were still
   * `scheduled`; without a second read it kept offering Publish now on a
   * post that was out, and the press was refused (#3613).
   */
  describe('onSettled: the page reads its posts again when the outcome lands', () => {
    const settled = () => {
      const onSettled = jest.fn();
      return { onSettled, opts: { ...options(), onSettled } };
    };

    it('once, when the post goes live, and not while it is still queued', () => {
      const { onSettled, opts } = settled();
      watchPublishOutcomes([{ postId: 'p1', platform: 'linkedin', account: '' }], opts);
      emit('p1', { status: 'scheduled', platform: 'linkedin' });
      expect(onSettled).not.toHaveBeenCalled();
      emit('p1', { status: 'published', platform: 'linkedin' });
      emit('p1', { status: 'published', platform: 'linkedin' });
      expect(onSettled).toHaveBeenCalledTimes(1);
    });

    it('when it fails', () => {
      const { onSettled, opts } = settled();
      watchPublishOutcomes([{ postId: 'p1', platform: 'x', account: '' }], opts);
      emit('p1', { status: 'failed', platform: 'x', errorMessage: 'boom' });
      expect(onSettled).toHaveBeenCalledTimes(1);
    });

    it('for several posts, once every one has reported', () => {
      const { onSettled, opts } = settled();
      watchPublishOutcomes(
        [
          { postId: 'a', platform: 'linkedin', account: '' },
          { postId: 'b', platform: 'x', account: '' },
        ],
        opts
      );
      emit('a', { status: 'published', platform: 'linkedin' });
      expect(onSettled).not.toHaveBeenCalled();
      emit('b', { status: 'published', platform: 'x' });
      expect(onSettled).toHaveBeenCalledTimes(1);
    });

    it('when following gives up', () => {
      jest.useFakeTimers();
      const { onSettled, opts } = settled();
      watchPublishOutcomes([{ postId: 'p1', platform: 'linkedin', account: '' }], opts);
      jest.advanceTimersByTime(3 * 60 * 1000);
      expect(onSettled).toHaveBeenCalledTimes(1);
      jest.useRealTimers();
    });
  });
});

/**
 * The failed toast's one action follows `failureKind`. A `wait` (rate or quota
 * limit) never offers Retry: sending again now fails the same way, and for the
 * YouTube channel's upload limit the server refuses the retry (#3385, #3393).
 */
describe('failed toast action per kind', () => {
  const CHANNEL_LIMIT =
    'YouTube API error (400): {"error":{"code":400,"message":"The user has exceeded the number of videos they may upload.","errors":[{"domain":"youtube.video","reason":"uploadLimitExceeded"}]}}';
  const LIMIT_ADVICE = 'YouTube limits how many videos a channel can upload in a day.';

  const failWith = (platform: string, entry: Record<string, unknown>, extra: Record<string, unknown> = {}) => {
    const opts = options();
    watchPublishOutcomes([{ postId: 'p1', platform, account: '' }], opts);
    emit('p1', { status: 'failed', platform, platformStatus: { [platform]: { status: 'failed', ...entry } }, ...extra });
    const [, toastOptions] = toast.error.mock.calls[0];
    return { opts, toastOptions };
  };

  it('fix: Edit post opens the composer on it', () => {
    const { opts, toastOptions } = failWith('linkedin', { statusCode: 422, errorMessage: 'too long', actionableAdvice: '' });
    expect(toastOptions.action.label).toBe('editPost');
    toastOptions.action.onClick();
    expect(opts.navigate).toHaveBeenCalledWith('/workspace/ws/compose?postId=p1');
  });

  it('ours: Open posts', () => {
    const { toastOptions } = failWith('x', { statusCode: 402, errorMessage: 'payment required', actionableAdvice: '' });
    expect(toastOptions.action.label).toBe('openPosts');
  });

  it('access: Open posts, never Retry, with the access line when there is no advice (#3707)', () => {
    const { toastOptions } = failWith('pinterest', {
      statusCode: 403,
      errorMessage: "Pinterest refused Antwork's app access to this account (403): Your application must be approved for pinner data access.",
      actionableAdvice: '',
    });
    expect(toastOptions.action.label).toBe('openPosts');
    expect(toastOptions.description).toBe('failed_access(Pinterest)');
  });

  it('retry: Retry re-queues the post', async () => {
    const { opts, toastOptions } = failWith('linkedin', { statusCode: 500, errorMessage: 'boom', actionableAdvice: '' });
    expect(toastOptions.action.label).toBe('retry');
    // Refused, so no second watch (and its give-up timer) starts.
    opts.retry.mockResolvedValueOnce(false);
    toastOptions.action.onClick();
    await new Promise((r) => setTimeout(r, 0));
    expect(opts.retry).toHaveBeenCalledWith('p1');
    expect(toast.error).toHaveBeenLastCalledWith('retryFailed', expect.objectContaining({ id: 'publish-p1' }));
  });

  it('wait without a known time: Schedule opens the date picker, never Retry', () => {
    const { opts, toastOptions } = failWith('linkedin', { statusCode: 429, errorMessage: 'rate limit', actionableAdvice: '' });
    expect(toastOptions.action.label).toBe('schedule');
    expect(toastOptions.description).toBe('failed_wait(LinkedIn)');
    toastOptions.action.onClick();
    expect(opts.navigate).toHaveBeenCalledWith('/workspace/ws/compose?postId=p1&focus=schedule');
    expect(opts.retry).not.toHaveBeenCalled();
  });

  it("wait on YouTube's channel upload limit: the advice, and Schedule for the hold's end in one click", async () => {
    const failedAt = new Date(Date.now() - 60 * 60 * 1000);
    const earliest = new Date(failedAt.getTime() + 24 * 60 * 60 * 1000);
    const { opts, toastOptions } = failWith(
      'youtube',
      { statusCode: 400, errorMessage: CHANNEL_LIMIT, actionableAdvice: LIMIT_ADVICE, failedAt },
      { updatedAt: failedAt }
    );
    expect(toastOptions.description).toBe(LIMIT_ADVICE);
    expect(toastOptions.action.label).toMatch(/^scheduleFor\(/);

    toastOptions.action.onClick();
    await new Promise((r) => setTimeout(r, 0));
    expect(opts.retry).not.toHaveBeenCalled();
    expect(opts.schedule).toHaveBeenCalledWith('p1', new Date(earliest.getTime() + 60_000));
    expect(toast.success).toHaveBeenCalledWith(expect.stringMatching(/^scheduledFor\(/), expect.objectContaining({ id: 'publish-p1' }));
  });

  it('says so in place when the schedule is refused', async () => {
    const failedAt = new Date(Date.now() - 60 * 1000);
    const opts = options();
    opts.schedule.mockResolvedValueOnce(false);
    watchPublishOutcomes([{ postId: 'p1', platform: 'youtube', account: '' }], opts);
    emit('p1', {
      status: 'failed',
      platform: 'youtube',
      platformStatus: { youtube: { status: 'failed', statusCode: 400, errorMessage: CHANNEL_LIMIT, actionableAdvice: LIMIT_ADVICE, failedAt } },
    });
    toast.error.mock.calls[0][1].action.onClick();
    await new Promise((r) => setTimeout(r, 0));
    expect(toast.error).toHaveBeenLastCalledWith('scheduleFailed', expect.objectContaining({ id: 'publish-p1' }));
  });
});

describe('readPublishOutcome: the earliest time for a held wait', () => {
  const CHANNEL_LIMIT = 'YouTube API error (400): {"errors":[{"reason":"uploadLimitExceeded"}]}';
  const now = new Date('2026-11-25T12:00:00Z');
  const doc = (failedAt: Date) => ({
    status: 'failed',
    platform: 'youtube',
    platformStatus: { youtube: { status: 'failed', statusCode: 400, errorMessage: CHANNEL_LIMIT, actionableAdvice: 'x', failedAt } },
  });

  it('is 24 hours after the failure while the hold lasts', () => {
    const out = readPublishOutcome(doc(new Date('2026-11-25T10:00:00Z')), now);
    expect(out).toMatchObject({ state: 'failed', kind: 'wait', earliestAt: new Date('2026-11-26T10:00:00Z') });
  });

  it('is null once the hold has passed, and for a wait with no hold', () => {
    expect(readPublishOutcome(doc(new Date('2026-11-24T10:00:00Z')), now)).toMatchObject({ kind: 'wait', earliestAt: null });
    expect(
      readPublishOutcome({ status: 'failed', platform: 'linkedin', platformStatus: { linkedin: { status: 'failed', statusCode: 429, errorMessage: 'rate limit' } } }, now)
    ).toMatchObject({ kind: 'wait', earliestAt: null });
  });
});

describe('live toast action without a permalink', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { liveAction } = require('@/components/posts/publish-outcome-toasts') as typeof import('@/components/posts/publish-outcome-toasts');

  it('opens the post when there is a URL', () => {
    expect(liveAction('https://x.com/a/status/1', null, t)?.label).toBe('viewPost');
  });

  it('opens the TikTok profile instead of the posts list when TikTok gave no video id', () => {
    const open = jest.fn();
    (globalThis as { window?: unknown }).window = { open };
    const action = liveAction(null, 'https://www.tiktok.com/@someone', t);
    expect(action?.label).toBe('viewProfile');
    action!.onClick();
    expect(open).toHaveBeenCalledWith('https://www.tiktok.com/@someone', '_blank', 'noopener,noreferrer');
    delete (globalThis as { window?: unknown }).window;
  });

  it('offers no action at all rather than a "View post" that is not one', () => {
    expect(liveAction(null, null, t)).toBeUndefined();
  });
});
