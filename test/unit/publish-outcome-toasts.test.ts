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
const options = () => ({ t, workspaceId: 'ws', navigate: jest.fn(), retry: jest.fn(async () => true) });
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
